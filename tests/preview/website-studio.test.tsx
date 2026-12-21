// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WebsiteInspectionSchema,
  createWalkthroughFromWebsite,
  createWalkthroughNode,
  insertWalkthroughNode,
  walkthroughSchedule,
  type WebsiteInspection,
  type WebsiteProject,
} from "../../src/core";
import { WebsiteStudioView } from "../../src/platform/WebsiteStudioView";
import { websiteStudioHref } from "../../src/platform/api";
import { installLayoutStubs } from "../helpers/layout";

const INSPECTION = WebsiteInspectionSchema.parse({
  url: "https://example.com/",
  title: "Example Studio",
  sections: [
    { id: "hero", label: "Hero", selector: "#hero" },
    { id: "features", label: "Features", selector: "#features" },
  ],
  pages: [{ url: "https://example.com/pricing", title: "Pricing", path: "/pricing" }],
  interactiveElements: [{ id: "signup", label: "Sign up", kind: "link", selector: "a.signup" }],
  status: "ok",
  canIframe: true,
  inspectedWith: "browser",
});

function project(): WebsiteProject {
  return {
    version: 1,
    id: "example-com",
    url: "https://example.com/",
    title: "Example Studio",
    inspection: INSPECTION,
    walkthrough: createWalkthroughFromWebsite({
      url: "https://example.com/",
      title: "Example Studio",
      sections: [
        { id: "hero", label: "Hero", selector: "#hero" },
        { id: "features", label: "Features", selector: "#features" },
      ],
    }),
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const BOUNDED_INSPECTION: WebsiteInspection = WebsiteInspectionSchema.parse({
  ...INSPECTION,
  sections: [
    { id: "hero", label: "Hero", selector: "#hero", bounds: { x: 0, y: 600, width: 1200, height: 700 } },
    { id: "features", label: "Features", selector: "#features", bounds: { x: 0, y: 1800, width: 1200, height: 600 } },
  ],
  interactiveElements: [
    { id: "signup", label: "Sign up", kind: "link", selector: "a.signup", bounds: { x: 120, y: 700, width: 160, height: 40 } },
  ],
  previewImage: "data:image/jpeg;base64,AAAA",
  previewSize: { width: 1200, height: 3200 },
});

function boundedProject(overrides: Partial<WebsiteProject> = {}): WebsiteProject {
  const base = project();
  const walkthrough = createWalkthroughFromWebsite({
    url: "https://example.com/",
    title: "Example Studio",
    sections: [
      { id: "hero", label: "Hero", selector: "#hero" },
      { id: "features", label: "Features", selector: "#features" },
    ],
  });
  const withHighlight = insertWalkthroughNode(
    walkthrough,
    createWalkthroughNode("highlight", {
      id: "highlight-signup",
      title: "Highlight Sign up",
      target: { kind: "element", selector: "a.signup", label: "Sign up" },
      highlight: { color: "#ff0000", paddingPx: 4 },
    }),
    "start",
  ).document;
  return { ...base, inspection: BOUNDED_INSPECTION, walkthrough: withHighlight, ...overrides };
}

function seekToStep(projectValue: WebsiteProject, nodeId: string) {
  const step = walkthroughSchedule(projectValue.walkthrough).steps.find(item => item.nodeId === nodeId);
  if (!step) throw new Error(`No timeline step for ${nodeId}`);
  const value = step.startTime + Math.max(1, Math.min(50, Math.floor((step.endTime - step.startTime) / 2)));
  fireEvent.change(screen.getByLabelText("Walkthrough time"), { target: { value: String(value) } });
}

const calls: Array<{ url: string; method: string; body?: unknown }> = [];

function installFetch(projectValue: WebsiteProject = project()) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (method === "GET" && url.includes("/websites/project")) {
      return { ok: true, status: 200, json: async () => ({ project: projectValue }) } as unknown as Response;
    }
    if (method === "PUT" && url.includes("/websites/project")) {
      return { ok: true, status: 200, json: async () => ({ project: projectValue }) } as unknown as Response;
    }
    return { ok: false, status: 404, json: async () => ({ error: "not found" }) } as unknown as Response;
  }));
}

beforeEach(() => {
  calls.length = 0;
  installLayoutStubs();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("website studio", () => {
  it("loads a saved website walkthrough into the shared sequence, preview and inspector", async () => {
    installFetch();
    const { container } = render(<WebsiteStudioView url="https://example.com/" />);

    expect(await screen.findByLabelText("Walkthrough sequence")).toBeTruthy();
    const labels = [...container.querySelectorAll(".seene-studio-node-title")].map(node => node.textContent);
    expect(labels).toEqual(["Open website", "Hero", "Features", "Product demonstration complete"]);
    expect(screen.getByLabelText("Website preview")).toBeTruthy();
    expect(screen.getByLabelText("Walkthrough inspector")).toBeTruthy();
    expect((screen.getByLabelText("Walkthrough title") as HTMLInputElement).value).toBe("Example Studio");
  });

  it("adds a discovered page as a navigation step and autosaves the shared document", async () => {
    installFetch();
    const { container } = render(<WebsiteStudioView url="https://example.com/" />);
    await screen.findByLabelText("Walkthrough sequence");

    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    const dialog = await screen.findByRole("dialog", { name: "Add website step" });
    fireEvent.click(screen.getByRole("button", { name: "Pages" }));
    fireEvent.click(await screen.findByRole("button", { name: /Pricing/ }));

    await waitFor(() => expect(container.querySelectorAll(".seene-studio-node")).toHaveLength(5));
    await waitFor(() => {
      const saved = calls.find(call => call.method === "PUT");
      expect(saved).toBeTruthy();
      const walkthrough = (saved?.body as { walkthrough: { nodes: Array<{ type: string; target?: { url?: string } }> } }).walkthrough;
      expect(walkthrough.nodes.some(node => node.type === "navigate" && node.target?.url === "https://example.com/pricing")).toBe(true);
    }, { timeout: 3000 });
  }, 15000);

  it("renders the add-step dialog above the live preview instead of inside its stacking context", async () => {
    installFetch();
    render(<WebsiteStudioView url="https://example.com/" />);
    await screen.findByLabelText("Walkthrough sequence");

    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    const dialog = await screen.findByRole("dialog", { name: "Add website step" });
    // An iframe always paints over an absolutely positioned sibling, so the host must be fixed and
    // capped to the viewport; otherwise the close action can be both covered and off-screen.
    expect(dialog.style.position).toBe("fixed");
    expect(Number(dialog.style.zIndex)).toBeGreaterThan(20);
    expect(dialog.style.getPropertyValue("--seene-modal-max-height")).toContain("vh");
  });

  it("shows the inspection snapshot when a site blocks iframes and says why", async () => {
    const blocked: WebsiteProject = {
      ...project(),
      inspection: WebsiteInspectionSchema.parse({
        ...INSPECTION,
        canIframe: false,
        status: "iframe-blocked",
        fallbackReason: "The site sends X-Frame-Options: DENY.",
        previewImage: "data:image/jpeg;base64,AAAA",
      }),
    };
    installFetch(blocked);
    render(<WebsiteStudioView url="https://example.com/" />);

    const image = await screen.findByRole("img", { name: /Inspected snapshot of Example Studio/ });
    expect(image.getAttribute("src")).toBe("data:image/jpeg;base64,AAAA");
    expect(screen.getByText("The site sends X-Frame-Options: DENY.")).toBeTruthy();
  });

  it("keeps direct live iframes for local development pages", async () => {
    const local = boundedProject({ url: "http://localhost:3000/", inspection: WebsiteInspectionSchema.parse({ ...BOUNDED_INSPECTION, url: "http://localhost:3000/" }) });
    installFetch(local);
    render(<WebsiteStudioView url="http://localhost:3000/" />);
    await screen.findByLabelText("Walkthrough sequence");

    const iframe = screen.getByTitle("Imported website preview") as HTMLIFrameElement;
    expect(iframe.getAttribute("src")).toBe("http://localhost:3000/");
    expect(iframe.getAttribute("sandbox")).toContain("allow-scripts");
    expect(iframe.getAttribute("data-preview-mode")).toBe("live");
  });

  it("loads cross-origin pages through the script-free proxy and scrolls and highlights inside it", async () => {
    const value = boundedProject();
    installFetch(value);
    const { container } = render(<WebsiteStudioView url="https://example.com/" />);
    await screen.findByLabelText("Walkthrough sequence");

    const iframe = screen.getByTitle("Imported website preview") as HTMLIFrameElement;
    expect(iframe.getAttribute("src")).toBe("/__seene/platform/websites/proxy?url=https%3A%2F%2Fexample.com%2F");
    expect(iframe.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(container.querySelector('[data-preview-mode="proxy"]')).toBeTruthy();

    const frameDocument = iframe.contentDocument!;
    frameDocument.open();
    frameDocument.write(`<!doctype html><html><head><meta name="seene-proxy" content="ok"></head><body>
      <section id="hero"><h1>Hero</h1></section>
      <section id="features"><h1>Features</h1></section>
      <a class="signup" href="/signup">Sign up</a>
    </body></html>`);
    frameDocument.close();
    const hero = frameDocument.querySelector("#hero") as HTMLElement;
    hero.getBoundingClientRect = () => ({
      top: 500, bottom: 600, left: 0, right: 800, width: 800, height: 100, x: 0, y: 500, toJSON: () => ({}),
    }) as DOMRect;
    fireEvent.load(iframe);

    expect(screen.queryByRole("img", { name: /Inspected snapshot of Example Studio/ })).toBeNull();

    seekToStep(value, "section-1");
    const scroller = frameDocument.scrollingElement ?? frameDocument.documentElement;
    expect(scroller.scrollTop).toBe(500);

    seekToStep(value, "highlight-signup");
    const link = frameDocument.querySelector("a.signup") as HTMLElement;
    expect(link.style.outline).toContain("3px solid");
    expect(link.style.outlineOffset).toBe("4px");
  });

  it("falls back to the full-page snapshot when the proxy cannot render, then scrolls and overlays the highlight", async () => {
    const value = boundedProject();
    installFetch(value);
    const { container } = render(<WebsiteStudioView url="https://example.com/" />);
    await screen.findByLabelText("Walkthrough sequence");

    const iframe = screen.getByTitle("Imported website preview") as HTMLIFrameElement;
    const frameDocument = iframe.contentDocument!;
    frameDocument.open();
    frameDocument.write('<!doctype html><html><head><meta name="seene-proxy" content="error"></head><body><p>Proxy failed</p></body></html>');
    frameDocument.close();
    fireEvent.load(iframe);

    const image = await screen.findByRole("img", { name: /Inspected snapshot of Example Studio/ });
    expect(image.getAttribute("src")).toBe("data:image/jpeg;base64,AAAA");
    expect(screen.getByText(/switched to the captured full-page snapshot/i)).toBeTruthy();
    expect([...container.querySelectorAll(".seene-studio-badge")].some(node => node.textContent === "Snapshot preview")).toBe(true);
    const scroller = container.querySelector(".seene-snapshot-scroll") as HTMLElement;
    expect(scroller).toBeTruthy();

    seekToStep(value, "section-1");
    expect(scroller.scrollTop).toBe(600);

    seekToStep(value, "highlight-signup");
    const highlight = container.querySelector(".seene-snapshot-highlight") as HTMLElement;
    expect(highlight).toBeTruthy();
    expect(parseFloat(highlight.style.left)).toBeCloseTo((120 / 1200) * 100, 2);
    expect(parseFloat(highlight.style.top)).toBeCloseTo((700 / 3200) * 100, 2);
    expect(parseFloat(highlight.style.width)).toBeCloseTo((160 / 1200) * 100, 2);
    expect(parseFloat(highlight.style.height)).toBeCloseTo((40 / 3200) * 100, 2);
  });

  it("uses the snapshot directly for blocked iframes and keeps the site's reason visible", async () => {
    const blocked = boundedProject({
      inspection: WebsiteInspectionSchema.parse({
        ...BOUNDED_INSPECTION,
        canIframe: false,
        status: "iframe-blocked",
        fallbackReason: "The site sends X-Frame-Options: DENY.",
      }),
    });
    installFetch(blocked);
    render(<WebsiteStudioView url="https://example.com/" />);
    await screen.findByLabelText("Walkthrough sequence");

    expect(screen.getByRole("img", { name: /Inspected snapshot of Example Studio/ })).toBeTruthy();
    expect(screen.getByText("The site sends X-Frame-Options: DENY.")).toBeTruthy();
  });

  it("opens the same route helper the import flow redirects to", () => {
    expect(websiteStudioHref("https://example.com/")).toBe("#/websites/https%3A%2F%2Fexample.com%2F");
  });
});
