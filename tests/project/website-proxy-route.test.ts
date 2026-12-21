import { request as httpRequest } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import { seenePlatformPlugin } from "../../src/vite/platform-plugin";

const servers: ViteDevServer[] = [];
const roots: string[] = [];
const originalFetch = globalThis.fetch;

async function freePort(): Promise<number> {
  const probe = createTcpServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("No local port.");
  await new Promise<void>(resolve => probe.close(() => resolve()));
  return address.port;
}

async function start(): Promise<{ origin: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "seene-proxy-route-"));
  roots.push(root);
  const server = await createServer({
    configFile: false,
    root,
    plugins: [seenePlatformPlugin()],
    server: { host: "127.0.0.1", port: await freePort(), strictPort: true },
    logLevel: "silent",
  });
  servers.push(server);
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("Vite did not expose a local address.");
  return { origin: `http://127.0.0.1:${address.port}` };
}

function rawStatus(origin: string, pathname: string, host: string): Promise<number> {
  const url = new URL(pathname, origin);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      { hostname: url.hostname, port: url.port, path: url.pathname + url.search, method: "GET", headers: { Host: host } },
      response => { response.resume(); response.on("end", () => resolve(response.statusCode ?? 0)); },
    );
    request.on("error", reject);
    request.end();
  });
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(servers.splice(0).map(server => server.close()));
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe("website preview proxy route", () => {
  it("proxies a third-party page with sanitized markup and script-free headers", async () => {
    const { origin } = await start();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://example.com/") {
        return new Response(
          '<!doctype html><html><head><title>Example</title><script>stead()</script></head><body onload="x()"><h1>Example page</h1><button onclick="y()">Click</button></body></html>',
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      return originalFetch(input, init);
    }));

    const target = encodeURIComponent("https://example.com/");
    const response = await fetch(`${origin}/__seene/platform/websites/proxy?url=${target}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    const html = await response.text();
    expect(html).toContain("Example page");
    expect(html).toContain('<meta name="seene-proxy" content="ok">');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\son(?:load|click)\s*=/i);
  });

  it("returns a marked status document when the target fails and refuses non-loopback callers", async () => {
    const { origin } = await start();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://example.com/") throw new Error("offline");
      return originalFetch(input, init);
    }));

    const target = encodeURIComponent("https://example.com/");
    const response = await fetch(`${origin}/__seene/platform/websites/proxy?url=${target}`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('name="seene-proxy" content="error"');

    expect(await rawStatus(origin, `/__seene/platform/websites/proxy?url=${target}`, "192.168.1.5:4173")).toBe(400);
  });
});
