// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compileWalkthrough,
  createWalkthroughFromWebsite,
  createWalkthroughNode,
  insertWalkthroughNode,
  validateWalkthrough,
  validateWebsiteUrl,
  walkthroughSchedule,
  type WalkthroughDocument,
} from "../../src/core";
import { inspectWithBrowser } from "../../src/browser/website-inspection";

describe("live portfolio URL integration test (https://yonelajohannes.vercel.com)", () => {
  it("normalizes yonelajohannes.vercel.com to vercel.app and inspects the live portfolio", async () => {
    const inputUrl = "https://yonelajohannes.vercel.com";
    const val = validateWebsiteUrl(inputUrl);

    expect(val.valid).toBe(true);
    expect(val.normalized).toBe("https://yonelajohannes.vercel.app/");

    // Perform live browser inspection
    const inspection = await inspectWithBrowser(val.normalized!);

    expect(inspection.title).toContain("Yonela Johannes");
    expect(inspection.url).toBe("https://yonelajohannes.vercel.app/");
    expect(inspection.canIframe).toBe(true);

    // Verify discovered structure
    expect(inspection.sections.length).toBeGreaterThan(5);
    const sectionIds = inspection.sections.map((s) => s.id);
    expect(sectionIds).toContain("home");
    expect(sectionIds).toContain("skills");
    expect(sectionIds).toContain("work");

    expect(inspection.pages.length).toBeGreaterThan(1);
    const pagePaths = inspection.pages.map((p) => p.path);
    expect(pagePaths).toContain("/blog");

    expect(inspection.interactiveElements.length).toBeGreaterThan(2);

    // Create a website walkthrough document using canonical builder
    let doc: WalkthroughDocument = createWalkthroughFromWebsite({
      url: inspection.url,
      title: "Portfolio Walkthrough",
      pages: inspection.pages,
      sections: inspection.sections,
    });

    // Add highlight for an interactive element
    const button = inspection.interactiveElements[0];
    if (button) {
      const stepHighlight = createWalkthroughNode("highlight", {
        id: "step-btn",
        title: `Highlight ${button.label}`,
        target: { kind: "element", selector: button.selector, label: button.label },
        highlight: { color: "#3b82f6", paddingPx: 8 },
      });
      doc = insertWalkthroughNode(doc, stepHighlight, doc.nodes[1]?.id ?? "start").document;
    }

    // Verify schedule and timeline
    const compiled = compileWalkthrough(doc);
    expect(compiled).not.toBeNull();
    const schedule = walkthroughSchedule(doc);
    expect(schedule.steps.length).toBeGreaterThanOrEqual(4);

    // Export walkthrough to JSON
    const exportedJson = JSON.stringify(doc, null, 2);
    expect(exportedJson).toBeTypeOf("string");

    // Validate exported specification
    const review = validateWalkthrough(JSON.parse(exportedJson));
    expect(review.valid).toBe(true);
    expect(review.document?.nodes.length).toBe(doc.nodes.length);
  }, 30_000);
});
