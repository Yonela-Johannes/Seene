import { describe, expect, it } from "vitest";
import {
  importHref,
  readRoute,
  websiteStudioHref,
  createHref,
} from "../../src/platform/api";

describe("website import route", () => {
  it("defaults to the import flow with no URL", () => {
    expect(readRoute("#/import")).toEqual({ view: "import" });
    expect(importHref()).toBe("#/import");
  });

  it("round-trips a URL with a port, path and query through the hash", () => {
    const href = importHref("http://localhost:3000/app?tab=features");
    expect(href.startsWith("#/import?url=")).toBe(true);
    expect(readRoute(href)).toEqual({
      view: "import",
      url: "http://localhost:3000/app?tab=features",
    });
  });

  it("keeps a normalized URL through the Studio route", () => {
    const href = websiteStudioHref("https://example.com/features");
    expect(readRoute(href)).toEqual({
      view: "website",
      url: "https://example.com/features",
    });
  });

  it("still reads the legacy create route so existing links keep working", () => {
    expect(
      readRoute(createHref("walkthrough", undefined, "https://example.com")),
    ).toMatchObject({
      view: "create",
      kind: "walkthrough",
      url: "https://example.com",
    });
  });

  it("treats unknown and malformed imports as the plain import entry point", () => {
    expect(readRoute("#/import?url=")).toEqual({ view: "import" });
    expect(readRoute("#/nothing-here")).toEqual({ view: "home" });
  });
});
