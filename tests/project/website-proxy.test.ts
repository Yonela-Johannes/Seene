import { afterEach, describe, expect, it, vi } from "vitest";
import { buildWebsiteProxyPreview, sanitizeProxyHtml, websiteProxyHeaders } from "../../src/vite/website-proxy";

afterEach(() => {
  vi.unstubAllGlobals();
});

const PAGE = `<!doctype html>
<html>
  <head>
    <title>Third party</title>
    <link rel="stylesheet" href="/_next/static/site.css">
    <link rel="preload" href="/font.woff2" as="font">
    <meta http-equiv="refresh" content="0;url=https://evil.example/">
    <meta http-equiv="Content-Security-Policy" content="default-src *">
    <base href="https://evil.example/">
    <style>.hero::after { content: "<"; }</style>
  </head>
  <body onload="steal()">
    <script>window.top.location = "https://evil.example";</script>
    <script src="/app.js"></script>
    <iframe src="https://evil.example/embed"></iframe>
    <object data="https://evil.example/flash"></object>
    <embed src="https://evil.example/embed">
    <main id="hero" onclick="steal()">
      <h1>Portfolio of a designer</h1>
      <a id="js" href=" javascript:alert(1)">Run</a>
      <img src="/photo.jpg" alt="Portrait" onerror="steal()">
    </main>
  </body>
</html>`;

describe("sanitizeProxyHtml", () => {
  it("removes scripts, active embeds, inline handlers and navigation tricks while keeping content", () => {
    const result = sanitizeProxyHtml(PAGE, "https://site.example/");

    expect(result.usable).toBe(true);
    expect(result.textLength).toBeGreaterThan(10);
    expect(result.html).toContain("Portfolio of a designer");
    expect(result.html).toContain('rel="stylesheet"');
    expect(result.html).toContain("/_next/static/site.css");
    expect(result.html).toContain('<style>.hero::after { content: "<"; }</style>');
    expect(result.html).toContain('<base href="https://site.example/">');
    expect(result.html).toContain('<meta name="seene-proxy" content="ok">');

    expect(result.html).not.toMatch(/<script/i);
    expect(result.html).not.toMatch(/<iframe/i);
    expect(result.html).not.toMatch(/<object/i);
    expect(result.html).not.toMatch(/<embed/i);
    expect(result.html).not.toMatch(/<base href="https:\/\/evil\.example\/">/);
    expect(result.html).not.toMatch(/http-equiv=["']?refresh/i);
    expect(result.html).not.toMatch(/http-equiv=["']?content-security-policy/i);
    expect(result.html).not.toMatch(/\son(?:load|click|error)\s*=/i);
    expect(result.html).not.toMatch(/javascript:/i);
    expect(result.html).not.toMatch(/rel="preload"/);
  });

  it("marks script-only shells as unusable so the Studio can use a snapshot", () => {
    const shell = '<!doctype html><html><head><script src="/app.js"></script></head><body><div id="root"></div><script>render()</script></body></html>';
    const result = sanitizeProxyHtml(shell, "https://spa.example/");
    expect(result.usable).toBe(false);
  });
});

describe("buildWebsiteProxyPreview", () => {
  it("serves a sanitized preview with script-free CSP headers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(PAGE, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    })));

    const preview = await buildWebsiteProxyPreview("https://site.example/");
    expect(preview.status).toBe("ok");
    expect(preview.finalUrl).toBe("https://site.example/");
    expect(preview.html).toContain('<meta name="seene-proxy" content="ok">');
    expect(preview.html).not.toMatch(/<script/i);

    const headers = websiteProxyHeaders(preview.finalUrl);
    const csp = headers["Content-Security-Policy"] ?? "";
    expect(headers["Content-Type"]).toContain("text/html");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("no-referrer");
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("base-uri 'self' https://site.example");
  });

  it("reports an empty preview for non-HTML responses and script-only shells", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<svg></svg>", {
      status: 200,
      headers: { "content-type": "image/svg+xml" },
    })));

    const nonHtml = await buildWebsiteProxyPreview("https://site.example/file.svg");
    expect(nonHtml.status).toBe("empty");
    expect(nonHtml.html).toContain('name="seene-proxy" content="empty"');

    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      '<html><head><script src="/app.js"></script></head><body><div id="root"></div></body></html>',
      { status: 200, headers: { "content-type": "text/html" } },
    )));
    const shell = await buildWebsiteProxyPreview("https://site.example/");
    expect(shell.status).toBe("empty");
    expect(shell.message).toMatch(/needs JavaScript/);
  });

  it("reports an error preview when the target cannot be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));

    const preview = await buildWebsiteProxyPreview("https://site.example/");
    expect(preview.status).toBe("error");
    expect(preview.html).toContain('name="seene-proxy" content="error"');
    expect(preview.message).toMatch(/Could not reach/);
  });

  it("refuses blocked target hosts before fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const preview = await buildWebsiteProxyPreview("http://169.254.169.254/latest/meta-data");
    expect(preview.status).toBe("error");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
