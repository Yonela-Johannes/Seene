import { afterEach, describe, expect, it, vi } from "vitest";
import {
  importHref,
  platformApi,
  readRoute,
  websiteStudioHref,
  createHref,
} from "../../src/platform/api";

afterEach(() => {
  vi.unstubAllGlobals();
});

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

describe("platform API error reporting", () => {
  it("explains that a static host has no platform server instead of surfacing a raw status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Method Not Allowed", { status: 405 })),
    );
    const failure = await platformApi
      .inspectWebsiteUrl("https://example.com/")
      .then(() => undefined, (error: unknown) => error as Error);
    expect(failure?.message).toMatch(/runs locally/i);
    expect(failure?.message).not.toMatch(/405/);
  });

  it("surfaces the platform server's own error message when it responds with JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Target refused the connection." }), {
            status: 422,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    await expect(platformApi.inspectWebsiteUrl("https://example.com/")).rejects.toThrow(
      "Target refused the connection.",
    );
  });
});
