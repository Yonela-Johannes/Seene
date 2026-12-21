import { useEffect, useRef, useState } from "react";
import { validateWebsiteUrl, type WebsiteInspection } from "../core";
import { sanitizeUrlForDisplay } from "../core/url";
import { platformApi, websiteStudioHref, PROJECTS_ROUTE } from "./api";
import { Notice, Panel, buttonPrimary, buttonQuiet, fieldClass } from "./ui";

type SelectionKind = "section" | "page" | "element";
type Selection = { key: string; kind: SelectionKind; id: string; label: string; selector?: string; url?: string; action?: "show" | "click" | "focus" };

type ImportTarget = NonNullable<Parameters<typeof platformApi.importWebsite>[0]["targets"]>[number];

// The GitHub Pages build is static: there is no platform server to inspect or save websites.
const staticDeploy = (): boolean => import.meta.env.MODE === "pages";
const STATIC_DEPLOY_MESSAGE = "Website inspection runs on the local Seene platform server. This public preview site is static, so start Seene with npm run dev and use the URL form from the local server.";

function targetFor(item: Selection): ImportTarget[] {
  if (item.kind === "page" && item.url) return [{ kind: "page", url: item.url, title: item.label }];
  if (item.kind === "element" && item.selector) {
    return [{ kind: "element", selector: item.selector, label: item.label, ...(item.action ? { action: item.action } : {}) }];
  }
  return [{ kind: "section", id: item.id, label: item.label, ...(item.selector ? { selector: item.selector } : {}) }];
}

function selectionsFrom(inspection: WebsiteInspection): Selection[] {
  return [
    ...inspection.pages.slice(0, 1).map(page => ({ key: `page:${page.url}`, kind: "page" as const, id: page.url, label: page.title || page.path, url: page.url })),
    ...inspection.pages.slice(1).map(page => ({ key: `page:${page.url}`, kind: "page" as const, id: page.url, label: page.title || page.path, url: page.url })),
    ...inspection.sections.map(section => ({ key: `section:${section.id}`, kind: "section" as const, id: section.id, label: section.label, ...(section.selector ? { selector: section.selector } : {}) })),
    ...inspection.interactiveElements.map(element => ({
      key: `element:${element.selector}`,
      kind: "element" as const,
      id: element.selector,
      label: element.label,
      selector: element.selector,
      action: element.kind === "link" || element.kind === "button" ? ("click" as const) : ("focus" as const),
    })),
  ];
}

export function ImportView({ initialUrl }: { initialUrl?: string }) {
  const [url, setUrl] = useState(initialUrl ?? "");
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState<"input" | "inspecting" | "review" | "importing">(initialUrl ? "inspecting" : "input");
  const [inspection, setInspection] = useState<WebsiteInspection | undefined>(undefined);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const startedFor = useRef<string | undefined>(undefined);
  const inspectionRequest = useRef(0);
  const titleCustomized = useRef(false);

  const inspect = async (raw: string) => {
    const requestId = ++inspectionRequest.current;
    if (staticDeploy()) {
      setError(STATIC_DEPLOY_MESSAGE);
      setPhase("input");
      return;
    }
    const validation = validateWebsiteUrl(raw);
    if (!validation.valid) {
      if (requestId === inspectionRequest.current) {
        setError(validation.error ?? "Enter a website URL.");
        setPhase("input");
      }
      return;
    }
    setError("");
    setInspection(undefined);
    setSelected(new Set());
    setPhase("inspecting");
    try {
      const result = await platformApi.inspectWebsiteUrl(validation.normalized!, { browser: true });
      if (requestId !== inspectionRequest.current) return;
      setUrl(result.url);
      setInspection(result);
      if (!titleCustomized.current) setTitle(result.title || sanitizeUrlForDisplay(result.url));
      // Preselect the entry page plus the first few sections: the common walkthrough is "open the
      // page, show the hero, scroll through the rest".
      setSelected(new Set(selectionsFrom(result).filter((item, index) => item.kind === "page" ? index === 0 : item.kind === "section").slice(0, 5).map(item => item.key)));
      setPhase("review");
    } catch (failure) {
      if (requestId === inspectionRequest.current) {
        setError(failure instanceof Error ? failure.message : "The website could not be inspected.");
        setPhase("input");
      }
    }
  };

  useEffect(() => {
    if (!initialUrl) {
      startedFor.current = undefined;
      inspectionRequest.current += 1;
      titleCustomized.current = false;
      setUrl("");
      setTitle("");
      setInspection(undefined);
      setSelected(new Set());
      setError("");
      setPhase("input");
      return;
    }
    if (startedFor.current === initialUrl) return;
    startedFor.current = initialUrl;
    setUrl(initialUrl);
    if (!staticDeploy()) void inspect(initialUrl);
    else setPhase("input");
    // `inspect` is intentionally not a dependency: it only needs the URL that started the pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => {
      inspectionRequest.current += 1;
      startedFor.current = undefined;
    };
  }, [initialUrl]);

  const start = async () => {
    if (!inspection) return;
    setPhase("importing");
    setError("");
    const ordered = selectionsFrom(inspection).filter(item => selected.has(item.key));
    try {
      const result = await platformApi.importWebsite({
        url: inspection.url,
        ...(title.trim() ? { title: title.trim() } : {}),
        targets: ordered.flatMap(targetFor),
        browser: true,
      });
      window.location.hash = websiteStudioHref(result.project.url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The walkthrough could not be created.");
      setPhase("review");
    }
  };

  const options = inspection ? selectionsFrom(inspection) : [];
  const groups: Array<{ kind: SelectionKind; title: string; hint: string }> = [
    { kind: "page", title: "Pages", hint: "Where the walkthrough navigates." },
    { kind: "section", title: "Sections", hint: "Regions the walkthrough can scroll to or show." },
    { kind: "element", title: "Interactions", hint: "Buttons, links and fields the walkthrough can highlight or click." },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-6 py-10">
      <header className="space-y-2 text-left">
        <nav className="flex flex-wrap gap-4 font-mono text-xs text-[var(--seene-text-muted)]">
          <a className="hover:text-[var(--seene-text)]" href={PROJECTS_ROUTE}>← Projects</a>
          <a className="hover:text-[var(--seene-text)]" href="#/">← Overview</a>
        </nav>
        <h1 className="seene-h2 text-3xl text-left">Start with a website URL</h1>
        <p className="max-w-2xl text-sm text-[var(--seene-text-muted)]">
          Seene inspects the served page in a local headless browser, discovers its sections, pages and interactions, and opens them in
          the same walkthrough Studio. Nothing is installed in the target site.
        </p>
      </header>

      {staticDeploy() ? (
        <Notice tone="info">{STATIC_DEPLOY_MESSAGE}</Notice>
      ) : null}

      <Panel title="Website" description="Public URLs, staging links and local development servers (for example http://localhost:3000) are supported.">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          aria-busy={phase === "inspecting" || phase === "importing"}
          onSubmit={event => {
            event.preventDefault();
            void inspect(url);
          }}
        >
          <label className="sr-only" htmlFor="import-url">Website URL</label>
          <input
            id="import-url"
            className={fieldClass}
            value={url}
            onChange={event => {
              const nextUrl = event.target.value;
              setUrl(nextUrl);
              if (inspection && nextUrl.trim() !== inspection.url) {
                inspectionRequest.current += 1;
                setInspection(undefined);
                setSelected(new Set());
                setError("");
                setPhase("input");
                if (!titleCustomized.current) setTitle("");
              }
            }}
            placeholder="https://example.com or http://localhost:3000"
            spellCheck={false}
            autoComplete="off"
            disabled={phase === "inspecting" || phase === "importing"}
          />
          <button type="submit" className={buttonPrimary} disabled={!url.trim() || phase === "inspecting" || phase === "importing"}>
            {phase === "inspecting" ? "Inspecting…" : inspection ? "Inspect again" : "Inspect website"}
          </button>
        </form>
        {phase === "inspecting" ? (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm text-[var(--seene-text-muted)]">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--seene-accent)]" aria-hidden="true" />
            Loading the page, rendering scripts and reading its DOM. This usually takes a few seconds.
          </p>
        ) : null}
        {error ? <div className="mt-3"><Notice>{error}</Notice></div> : null}
      </Panel>

      {inspection ? (
        <>
          <Panel
            title={inspection.title}
            description={inspection.url}
            actions={
              <a className={buttonQuiet} href={inspection.url} target="_blank" rel="noreferrer noopener">Open live site</a>
            }
          >
            <div className="grid gap-2 text-sm text-[var(--seene-text-muted)] sm:grid-cols-3">
              <p><strong className="text-[var(--seene-text)]">{inspection.sections.length}</strong> section{inspection.sections.length === 1 ? "" : "s"}</p>
              <p><strong className="text-[var(--seene-text)]">{Math.max(0, inspection.pages.length - 1)}</strong> linked page{inspection.pages.length === 2 ? "" : "s"}</p>
              <p><strong className="text-[var(--seene-text)]">{inspection.interactiveElements.length}</strong> interaction{inspection.interactiveElements.length === 1 ? "" : "s"}</p>
            </div>
            {!inspection.canIframe ? (
              <div className="mt-3">
                <Notice tone="info">
                  {inspection.fallbackReason ?? "This site cannot be embedded."} Seene inspected it in its own browser and keeps a snapshot for the preview;
                  scrubbing inside the live page needs a same-origin preview.
                </Notice>
              </div>
            ) : null}
            {inspection.fallbackReason && inspection.canIframe ? (
              <div className="mt-3"><Notice tone="info">{inspection.fallbackReason}</Notice></div>
            ) : null}
            {inspection.sections.length === 0 && inspection.interactiveElements.length === 0 ? (
              <div className="mt-3">
                <Notice tone="info">
                  No sections or interactions were discovered. The walkthrough will start with the page itself; you can add scroll, wait and
                  caption steps in the Studio.
                </Notice>
              </div>
            ) : null}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-4">
              {groups.map(group => {
                const items = options.filter(item => item.kind === group.kind);
                if (items.length === 0) return null;
                return (
                  <Panel key={group.kind} title={group.title} description={group.hint}>
                    <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
                      {items.map(item => {
                        const active = selected.has(item.key);
                        return (
                          <li key={item.key}>
                            <label className={`flex items-start gap-3 rounded-sm border px-3 py-2 ${phase === "importing" ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${active ? "border-[var(--seene-accent)] bg-[var(--seene-accent-soft)]" : "border-transparent hover:bg-[var(--seene-surface-2)]"}`}>
                              <input
                                type="checkbox"
                                className="mt-1"
                                disabled={phase === "importing"}
                                checked={active}
                                onChange={() => {
                                  setSelected(previous => {
                                    const next = new Set(previous);
                                    if (next.has(item.key)) next.delete(item.key);
                                    else next.add(item.key);
                                    return next;
                                  });
                                }}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm text-[var(--seene-text)]">{item.label}</span>
                                <span className="block truncate font-mono text-xs text-[var(--seene-text-muted)]">
                                  {item.kind === "page" ? item.url : item.selector ?? item.id}
                                </span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                );
              })}
            </div>

            <Panel title="Walkthrough" description="Saved with the source URL so you can reopen it later.">
              <label className="block space-y-1 text-sm">
                <span className="text-[var(--seene-text-muted)]">Project title</span>
                <input className={fieldClass} value={title} disabled={phase === "importing"} onChange={event => { titleCustomized.current = true; setTitle(event.target.value); }} placeholder={inspection.title} />
              </label>
              <p className="mt-3 font-mono text-xs text-[var(--seene-text-muted)]">{selected.size} target{selected.size === 1 ? "" : "s"} selected</p>
              <button type="button" className={`${buttonPrimary} mt-4 w-full`} onClick={() => void start()} disabled={phase === "importing"}>
                {phase === "importing" ? "Creating walkthrough…" : "Create walkthrough"}
              </button>
              <p className="mt-3 text-xs leading-relaxed text-[var(--seene-text-muted)]">
                Pages, sections and interactions become ordered steps you can reorder, extend and preview in the Studio.
              </p>
            </Panel>
          </div>
        </>
      ) : null}
    </div>
  );
}
