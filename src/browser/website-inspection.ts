import {
  WebsiteInspectionSchema,
  WebsiteInspectError,
  inspectWebsiteHtml,
  isBlockedWebsiteHost,
  type WebsiteInspection,
} from "../core";

const ALLOWED_RESOURCE_PROTOCOLS = new Set(["http:", "https:", "data:", "blob:"]);
const ALLOWED_PAGE_PROTOCOLS = new Set(["http:", "https:"]);

async function launchBrowser(): Promise<import("playwright").Browser> {
  const { chromium } = await import("playwright");
  try {
    return await chromium.launch({ headless: true, channel: "chromium" });
  } catch {
    return await chromium.launch({ headless: true, channel: "chrome" });
  }
}

function splashVisible(): boolean {
  const viewportArea = window.innerWidth * window.innerHeight;
  if (viewportArea <= 0) return false;
  const markers = /(^|[-_\s])(preloader|splash|splash-screen|intro-loader|initial-loader|page-loader|loading-screen|loading-overlay|cookie|consent|gdpr)([-_\s]|$)/i;
  for (const element of Array.from(document.body?.querySelectorAll<HTMLElement>("div, section, [role='dialog'], [aria-busy='true']") ?? [])) {
    if (element.getClientRects().length === 0) continue;
    const seconds = Number.parseFloat(getComputedStyle(element).transitionDuration || "0") || 0;
    const hinted = markers.test(`${element.id} ${typeof element.className === "string" ? element.className : ""}`);
    if (!hinted && seconds === 0) continue;
    const rect = element.getBoundingClientRect();
    const pinned = getComputedStyle(element).position === "fixed" || getComputedStyle(element).position === "absolute";
    if (pinned && rect.width * rect.height >= viewportArea * 0.6) return true;
  }
  return false;
}

type DomBounds = { x: number; y: number; width: number; height: number };
type DomSection = { id: string; label: string; tagName?: string; selector?: string; heading?: string; bounds?: DomBounds };
type DomPage = { url: string; title: string; path: string };
type DomElement = {
  id: string;
  label: string;
  kind: "button" | "link" | "input" | "interactive";
  selector: string;
  href?: string;
  text?: string;
  bounds?: DomBounds;
};
type DomSnapshot = {
  title: string;
  description?: string;
  sections: DomSection[];
  pages: DomPage[];
  interactiveElements: DomElement[];
};
async function inspectDom(page: import("playwright").Page): Promise<DomSnapshot> {
  return page.evaluate((): DomSnapshot => {
    if (typeof (globalThis as any).__name === "undefined") {
      (globalThis as any).__name = (fn: unknown) => fn;
    }
    const slugify = (text: string): string =>
      text.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section";
    const escapeIdent = (value: string): string => {
      const css = typeof CSS !== "undefined" ? CSS : undefined;
      if (css && typeof css.escape === "function") return css.escape(value);
      return value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`);
    };
    const unique = (selector: string, element: HTMLElement): boolean => {
      try {
        const found = document.querySelectorAll(selector);
        return found.length === 1 && found[0] === element;
      } catch {
        return false;
      }
    };
    const isStableId = (id: string): boolean => id.length <= 40 && !/[0-9a-f]{8,}|\d{4,}/i.test(id);
    const selectorFor = (element: HTMLElement): string => {
      if (element.id && isStableId(element.id)) {
        const byId = `#${escapeIdent(element.id)}`;
        if (unique(byId, element)) return byId;
      }
      const path = (stops: number): string => {
        const parts: string[] = [];
        let current: HTMLElement | null = element;
        for (let depth = 0; current && current !== document.documentElement; depth += 1) {
          if (depth >= stops) break;
          if (current.id && isStableId(current.id)) {
            const byId = `#${escapeIdent(current.id)}`;
            if (unique(byId, current)) { parts.unshift(byId); break; }
          }
          let part = current.tagName.toLowerCase();
          const parent: HTMLElement | null = current.parentElement;
          if (parent) {
            const sameTag = Array.from(parent.children).filter(child => child.tagName === current!.tagName);
            if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(current) + 1})`;
          }
          parts.unshift(part);
          current = parent;
        }
        return parts.join(" > ");
      };
      for (const stops of [3, 6, 12, 40]) {
        const candidate = path(stops);
        if (candidate && unique(candidate, element)) return candidate;
        if (stops >= 40) return candidate;
      }
      return path(40);
    };

    // Document-relative coordinates let the Studio scroll and outline the same target in a
    // full-page snapshot when the live site cannot be scripted from its iframe.
    const boundsOf = (element: HTMLElement): DomBounds => {
      const rect = element.getBoundingClientRect();
      const x = rect.left + window.scrollX;
      const y = rect.top + window.scrollY;
      return {
        x: Math.max(0, Number.isFinite(x) ? x : 0),
        y: Math.max(0, Number.isFinite(y) ? y : 0),
        width: Math.max(0, Number.isFinite(rect.width) ? rect.width : 0),
        height: Math.max(0, Number.isFinite(rect.height) ? rect.height : 0),
      };
    };

    // `display:none` ancestors and zero-size boxes are not content. Ignore `visibility`/opacity so
    // reveal-on-scroll elements stay discoverable.
    const rendered = (element: HTMLElement): boolean => element.getClientRects().length > 0;
    // Navigation, footer, status, complementary and dialog chrome is not page content. Test the
    // element's own ancestors instead of `closest(...)`, which would also discard a whole `<main>` that
    // merely wraps a footer.
    const CHROME_ROLES = new Set(["navigation", "banner", "contentinfo", "complementary", "dialog", "alertdialog"]);
    const outsideChrome = (element: HTMLElement): boolean => {
      for (let current: HTMLElement | null = element; current && current !== document.body; current = current.parentElement) {
        const tag = current.tagName.toLowerCase();
        if (tag === "nav" || tag === "footer" || tag === "aside") return false;
        const role = current.getAttribute("role");
        if (role && CHROME_ROLES.has(role)) return false;
        if (current.getAttribute("aria-hidden") === "true") return false;
      }
      return true;
    };
    const visible = (element: HTMLElement): boolean => rendered(element) && outsideChrome(element);

    const title = document.title?.trim() || location.hostname;
    const description =
      document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content?.trim() ||
      document.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content?.trim() ||
      undefined;

    const headingOf = (element: HTMLElement): string | undefined => {
      const heading = element.matches("h1, h2, h3")
        ? element
        : element.querySelector<HTMLElement>("h1, h2, h3");
      return heading?.textContent?.trim() || undefined;
    };
    const MAX_SECTIONS = 40;
    const MAX_GROUP = 8;
    const SHORT_LABEL = 50;
    const LONG_LABEL = 90;
    const clip = (value: string, limit: number): string =>
      value.length > limit ? `${value.slice(0, limit).trimEnd()}…` : value;
    const explicitSection = (element: HTMLElement): boolean =>
      Boolean(element.dataset.sectionId || element.dataset.seeneSection || element.dataset.websiteSectionId);
    // Reading order (page top to bottom) makes the walkthrough follow the page instead of the DOM tree.
    const inReadingOrder = (a: HTMLElement, b: HTMLElement): number =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    // A section is "named" when it is a `<section>` landmark or carries a label of its own. An `article`
    // is only a section when it stands in the page flow *and* has its own h1-h3: a grid of repository
    // cards nested in a profile widget has neither, and must not become a step of its own.
    const named = (element: HTMLElement): boolean => {
      if (element.tagName === "ARTICLE") {
        const container = element.parentElement;
        const inPageFlow = !container || container === document.body || container.tagName === "MAIN"
          || container.parentElement === document.body;
        return inPageFlow && Boolean(element.querySelector("h1, h2, h3"));
      }
      return explicitSection(element) || element.tagName === "SECTION"
        || Boolean(element.dataset.sectionLabel || element.getAttribute("aria-label"))
        || Boolean(element.querySelector(":scope > h1, :scope > h2, :scope > h3"));
    };
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>("[data-section-id], [data-seene-section], [data-website-section-id], section, article, main, header"),
    ).filter(element => visible(element) && element !== document.body);
    const landmarks = candidates
      .filter(element => explicitSection(element)
        || !candidates.some(other => other !== element && element.contains(other) && named(other)))
      .sort(inReadingOrder);
    /** 0: a real section, 1: a named card, 2: an unlabelled fragment. */
    const rankOf = (element: HTMLElement): number => {
      if (element.tagName === "ARTICLE") return 2;
      if (named(element)) return 0;
      return !landmarks.includes(element.parentElement as HTMLElement) ? 1 : 2;
    };
    // A page made mostly of repeated cards (a grid of a hundred repositories, say) would otherwise push
    // its own sections past the budget: sections come first, and every group is capped so a grid
    // contributes at most MAX_GROUP steps. The group is the nearest enclosing landmark, because a card's
    // immediate wrapper is usually an unlabelled grid `<div>`.
    const owner = (element: HTMLElement): HTMLElement | null =>
      element.parentElement?.closest<HTMLElement>("section, article, main, header") ?? null;
    const byRank = (a: HTMLElement, b: HTMLElement): number => rankOf(a) - rankOf(b) || inReadingOrder(a, b);
    const perGroup = new Map<HTMLElement, number>();
    const selected = landmarks
      .filter(element => {
        // Only real sections are always kept; cards are capped per group.
        if (rankOf(element) === 0) return true;
        const parent = owner(element);
        if (!parent) return true;
        const count = (perGroup.get(parent) ?? 0) + 1;
        perGroup.set(parent, count);
        return count <= MAX_GROUP;
      })
      .sort(byRank)
      .slice(0, MAX_SECTIONS)
      .sort(byRank);

    const sections: DomSection[] = [];
    const seenIds = new Set<string>();
    const addSection = (element: HTMLElement, fragment = false) => {
      const heading = headingOf(element);
      const explicitId = element.dataset.sectionId || element.dataset.seeneSection || element.dataset.websiteSectionId || element.id;
      const label = clip(element.dataset.sectionLabel || heading || element.getAttribute("aria-label") || explicitId || element.tagName.toLowerCase(), SHORT_LABEL);
      const selector = selectorFor(element);
      // A fragment (a card in a grid) gets its heading as the base and a numeric suffix when headings
      // repeat. A selector-derived base keeps ids unique but is unreadable ("work-div-div-nth-of-type-2").
      const base = fragment ? slugify(heading || selector) : slugify(explicitId || heading || selector);
      let id = base;
      for (let suffix = 2; seenIds.has(id); suffix += 1) id = `${base}-${suffix}`;
      seenIds.add(id);
      sections.push({
        id,
        label,
        tagName: element.tagName.toLowerCase(),
        selector,
        ...(heading ? { heading: clip(heading, LONG_LABEL) } : {}),
        bounds: boundsOf(element),
      });
    };

    if (selected.length > 0) selected.forEach(element => addSection(element, rankOf(element) === 2));
    else {
      Array.from(document.querySelectorAll<HTMLElement>("h1, h2, h3"))
        .filter(visible)
        .slice(0, MAX_SECTIONS)
        .forEach(element => addSection(element));
    }

    const entryPage: DomPage = { url: location.href, title: "Home", path: location.pathname || "/" };
    if (location.pathname && location.pathname !== "/") {
      const heading = document.querySelector<HTMLElement>("h1")?.textContent?.trim();
      entryPage.title = heading ? (heading.length > 80 ? `${heading.slice(0, 80)}…` : heading) : location.pathname;
    }
    const pages: DomPage[] = [entryPage];
    const seenPages = new Set<string>([location.href]);
    for (const anchor of Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
      if (pages.length >= 10) break;
      if (!outsideChrome(anchor) || !rendered(anchor)) continue;
      try {
        const resolved = new URL(anchor.getAttribute("href") || "", location.href);
        resolved.hash = "";
        if (resolved.origin !== location.origin) continue;
        if (!["http:", "https:"].includes(resolved.protocol)) continue;
        const href = resolved.href;
        if (href === location.href || seenPages.has(href)) continue;
        seenPages.add(href);
        const label = anchor.textContent?.trim() || anchor.getAttribute("aria-label") || resolved.pathname;
        pages.push({ url: href, title: label.length > 80 ? `${label.slice(0, 80)}…` : label, path: resolved.pathname || "/" });
      } catch {
        // Ignore malformed links.
      }
    }

    const interactiveElements: DomElement[] = [];
    const seenElements = new Set<string>();
    const seenElementIds = new Set<string>();
    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [role='button']"),
    )) {
      if (interactiveElements.length >= 15) break;
      if (!visible(element)) continue;
      const text =
        element.getAttribute("aria-label")?.trim() ||
        element.textContent?.trim() ||
        (element as HTMLInputElement).value?.trim() ||
        element.getAttribute("placeholder")?.trim() ||
        element.getAttribute("title")?.trim() ||
        "";
      if (!text || text.length > 60) continue;
      const selector = selectorFor(element);
      if (seenElements.has(selector)) continue;
      seenElements.add(selector);
      const tag = element.tagName.toLowerCase();
      const kind: DomElement["kind"] =
        tag === "a"
          ? "link"
          : tag === "button" || element.getAttribute("role") === "button"
            ? "button"
            : tag === "input" || tag === "select" || tag === "textarea"
              ? "input"
              : "interactive";
      // The selector is unique by construction; repeated labels ("Visit" x4) must not share one id.
      const base = text.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      let id = base || `element-${interactiveElements.length + 1}`;
      for (let suffix = 2; seenElementIds.has(id); suffix += 1) id = `${base}-${suffix}`;
      seenElementIds.add(id);
      interactiveElements.push({
        id,
        label: text,
        kind,
        selector,
        ...(kind === "link" ? { href: (element as HTMLAnchorElement).href } : {}),
        text,
        bounds: boundsOf(element),
      });
    }

    return { title, description, sections, pages, interactiveElements };
  });
}

/** Inspect a URL with a headless browser. Never returns a fabricated inspection. */
export async function inspectWithBrowser(url: string): Promise<WebsiteInspection> {
  let browser: import("playwright").Browser | undefined;
  try {
    browser = await launchBrowser();
  } catch {
    throw new WebsiteInspectError(
      "Browser inspection is not available. Install Playwright Chromium (`npx playwright install chromium`) and retry.",
      "unreachable",
    );
  }
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);

    await page.route("**/*", route => {
      const request = route.request();
      try {
        const target = new URL(request.url());
        if (isBlockedWebsiteHost(target.hostname)) return route.abort();
        if (!ALLOWED_RESOURCE_PROTOCOLS.has(target.protocol)) return route.abort();
      } catch {
        return route.abort();
      }
      return route.continue();
    });
    let response: Awaited<ReturnType<typeof page.goto>>;
    try {
      response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    } catch (error) {
      throw new WebsiteInspectError(
        `The browser could not load ${url}. ${error instanceof Error ? error.message : "The navigation failed."}`,
        "unreachable",
      );
    }
    if (response && !response.ok()) throw new WebsiteInspectError(`The website answered with HTTP ${response.status()}.`, "http-error");
    const finalUrl = page.url();
    if (!finalUrl) throw new WebsiteInspectError("The browser did not finish navigating to the website.", "unreachable");
    const parsedFinal = new URL(finalUrl);
    if (isBlockedWebsiteHost(parsedFinal.hostname) || !ALLOWED_PAGE_PROTOCOLS.has(parsedFinal.protocol))
      throw new WebsiteInspectError("The website redirected to an address Seene cannot inspect.", "blocked");
    // Give client-rendered shells a short chance to paint real content, then read the live DOM.
    await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined);
    await page.waitForFunction(splashVisible, undefined, { timeout: 6_000, polling: 250 }).catch(() => undefined);
    await page.waitForTimeout(250);
    // Geometry is always measured from the top of the document, matching the full-page snapshot.
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
    const html = await page.content();
    const dom = await inspectDom(page);
    const layout = await page.evaluate(() => ({
      width: Math.max(1, window.innerWidth || document.documentElement.clientWidth || 0),
      height: Math.max(
        1,
        document.documentElement.scrollHeight || 0,
        document.body?.scrollHeight || 0,
        window.innerHeight || 0,
      ),
    })).catch(() => undefined);
    const scrollHeight = layout?.height;
    // Full-page snapshots back cross-origin previews when the local proxy cannot render the page.
    // Keep trying lower JPEG qualities until the data URL fits the project schema's size limit.
    const MAX_PREVIEW_URL_LENGTH = 3_950_000;
    let preview: Buffer | undefined;
    for (const quality of [62, 48, 34, 22]) {
      const shot = await page.screenshot({ type: "jpeg", quality, fullPage: true, animations: "disabled", timeout: 15_000 }).catch(() => undefined);
      if (!shot) break;
      if (Math.ceil(shot.length / 3) * 4 + 32 <= MAX_PREVIEW_URL_LENGTH) {
        preview = shot;
        break;
      }
    }
    const inspection = inspectWebsiteHtml(parsedFinal.href, html, response ? response.headers() : undefined);
    return WebsiteInspectionSchema.parse({
      ...inspection,
      title: dom.title || inspection.title,
      ...(dom.description ? { description: dom.description } : {}),
      // Live DOM selectors win; the static parse remains the fallback when the DOM is empty.
      sections: dom.sections.length > 0 ? dom.sections : inspection.sections,
      pages: dom.pages.length > 0 ? dom.pages : inspection.pages,
      interactiveElements: dom.interactiveElements.length > 0 ? dom.interactiveElements : inspection.interactiveElements,
      inspectedWith: "browser",
      ...(preview ? { previewImage: `data:image/jpeg;base64,${preview.toString("base64")}` } : {}),
      ...(preview && layout ? { previewSize: layout } : {}),
      ...(scrollHeight !== undefined ? { scrollHeight } : {}),
    });
  } finally {
    await browser.close().catch(() => undefined);
  }
}
