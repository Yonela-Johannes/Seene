+// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  resolveInFrame,
  scrollContainerFor,
} from "../../src/preview/walkthroughRuntime";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("resolveInFrame", () => {
  it("prefers an exact selector", () => {
    document.body.innerHTML = `<main><section id="hero">Hero</section></main>`;
    expect(resolveInFrame(document, "#hero")?.textContent).toBe("Hero");
  });

  it("retries a hash-scoped selector against its own fragment", () => {
    // Discovery may run on a hash route, embedding the route in the ancestor path.
    document.body.innerHTML = `<div id="root"><main><section><h2>Features</h2></section></main></div>`;
    expect(
      resolveInFrame(document, "#1440 > div > main > section")?.tagName,
    ).toBe("SECTION");
  });

  it("falls back to a unique heading label when the selector no longer matches", () => {
    document.body.innerHTML = `<main><section><h2>Features</h2></section><section><h2>Pricing</h2></section></main>`;
    expect(
      resolveInFrame(document, "[data-gone]", "Features")?.querySelector("h2")
        ?.textContent,
    ).toBe("Features");
  });

  it("does not guess when the label is ambiguous", () => {
    document.body.innerHTML = `<main><section><h2>Plans</h2></section><section><h2>Plans</h2></section></main>`;
    expect(resolveInFrame(document, "[data-gone]", "Plans")).toBeNull();
  });
});

describe("scrollContainerFor", () => {
  it("prefers the nearest overflowing scroll viewport over the document", () => {
    document.body.innerHTML = `<div class="app"><div class="viewport"><section id="s"><h2>Section</h2></section></div></div>`;
    const viewport = document.querySelector<HTMLElement>(".viewport")!;
    Object.defineProperty(viewport, "clientHeight", {
      configurable: true,
      get: () => 600,
    });
    Object.defineProperty(viewport, "scrollHeight", {
      configurable: true,
      get: () => 2400,
    });
    viewport.style.overflowY = "auto";
    expect(
      scrollContainerFor(document, document.querySelector<HTMLElement>("#s")!),
    ).toBe(viewport);
  });

  it("falls back to the document when nothing between the step and the body scrolls", () => {
    document.body.innerHTML = `<main><section id="s"><h2>Section</h2></section></main>`;
    const element = document.querySelector<HTMLElement>("#s")!;
    expect(scrollContainerFor(document, element)).toBe(
      document.scrollingElement || document.documentElement,
    );
  });
});
