import { createServer as createTcpServer } from "node:net";
import { createServer, type Server } from "node:http";
import { test, expect } from "@playwright/test";

/**
 * Cross-origin previews go through the local script-free proxy, so the Studio can still scroll and
 * highlight real third-party DOM. Pages that only render with JavaScript are served as a static
 * shell by the proxy; the Studio detects the empty preview and falls back to the full-page snapshot.
 */

const fixtureOriginHost = "127.0.0.2";
let server: Server;
let origin = "";
const createdProjects: string[] = [];

async function freePort(): Promise<number> {
  const probe = createTcpServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, fixtureOriginHost, resolve);
  });
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("No local port.");
  await new Promise<void>(resolve => probe.close(() => resolve()));
  return address.port;
}

const STATIC_PAGE = `<!doctype html>
<html>
  <head>
    <title>Cross-origin fixture</title>
    <style>
      body { margin: 0; font: 16px/1.5 sans-serif; }
      .hero { height: 900px; padding: 80px; background: #eef2ff; }
      .features { height: 1400px; padding: 80px; background: #fef3c7; }
      #cta { padding: 12px 20px; font: inherit; }
    </style>
  </head>
  <body>
    <script>document.documentElement.setAttribute("data-script-ran", "yes");</script>
    <section class="hero" id="hero">
      <h1>Cross-origin hero</h1>
      <button id="cta" type="button">Try the demo</button>
      <p>${"Static content for the proxied preview. ".repeat(6)}</p>
    </section>
    <section class="features" id="features">
      <h2>Cross-origin features</h2>
      <p>${"Features below the fold stay reachable through the local proxy. ".repeat(20)}</p>
    </section>
  </body>
</html>`;

const SCRIPTED_PAGE = `<!doctype html>
<html>
  <head>
    <title>Scripted fixture</title>
    <style>
      body { margin: 0; font: 16px/1.5 sans-serif; }
      .hero { height: 900px; padding: 80px; background: #ecfeff; }
      .features { height: 1400px; padding: 80px; background: #ffe4e6; }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script>
      document.getElementById("root").innerHTML =
        '<section class="hero" id="hero"><h1>Scripted hero</h1><p>${"Rendered in the browser only. ".repeat(6)}</p></section>' +
        '<section class="features" id="features"><h2>Scripted features</h2><p>${"Loaded by JavaScript below the fold. ".repeat(20)}</p></section>';
    </script>
  </body>
</html>`;

test.beforeAll(async () => {
  const port = await freePort();
  server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", `http://${fixtureOriginHost}:${port}`).pathname;
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(pathname === "/spa" ? SCRIPTED_PAGE : STATIC_PAGE);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, fixtureOriginHost, resolve);
  });
  origin = `http://${fixtureOriginHost}:${port}`;
});

test.afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

test.afterEach(async ({ request }) => {
  while (createdProjects.length > 0) {
    const url = createdProjects.pop()!;
    await request.delete(`/__seene/platform/websites/project?url=${encodeURIComponent(url)}`).catch(() => undefined);
  }
});

async function importFixture(page: import("@playwright/test").Page, pathname: string): Promise<string> {
  const target = `${origin}${pathname}`;
  createdProjects.push(target);
  await page.goto(`/#/import?url=${encodeURIComponent(target)}`);
  await expect(page.getByRole("button", { name: "Create walkthrough" })).toBeVisible({ timeout: 45_000 });
  await page.getByRole("button", { name: "Create walkthrough" }).click();
  await expect(page).toHaveURL(/#\/websites\//, { timeout: 30_000 });
  await expect(page.locator(".seene-studio-node").first()).toBeVisible();
  return target;
}

test("cross-origin pages preview through the script-free local proxy and stay scrollable", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await importFixture(page, "/");

  const iframe = page.locator('iframe[title="Imported website preview"]');
  await expect(iframe).toHaveAttribute("data-preview-mode", "proxy");
  await expect(iframe).toHaveAttribute("sandbox", "allow-same-origin");
  await expect(iframe).toHaveAttribute("src", /\/__seene\/platform\/websites\/proxy\?url=/);

  const frame = page.frameLocator('iframe[title="Imported website preview"]');
  await expect(frame.locator("h1")).toHaveText("Cross-origin hero");
  // Third-party scripts are stripped and blocked by sandbox + CSP.
  await expect(frame.locator("html")).not.toHaveAttribute("data-script-ran", /.*/);
  await expect(page.locator('[data-preview-mode="snapshot"]')).toHaveCount(0);

  await page.locator(".seene-studio-node", { hasText: "Features" }).click();
  const proxyFrame = page.frame({ url: /\/__seene\/platform\/websites\/proxy/ });
  await expect.poll(async () => proxyFrame
    ? await proxyFrame.evaluate(() => (document.scrollingElement ?? document.documentElement).scrollTop)
    : 0).toBeGreaterThan(0);

  // Adding a highlight step outlines the real element inside the proxied document.
  await page.getByRole("button", { name: "+ Add" }).click();
  await page.getByRole("button", { name: "Interactions" }).click();
  await page.getByRole("button", { name: /Highlight Try the demo/ }).click();
  await page.locator(".seene-studio-node", { hasText: "Try the demo" }).click();
  await expect.poll(async () => proxyFrame
    ? await proxyFrame.evaluate(() => (document.querySelector("#cta") as HTMLElement | null)?.style.outline ?? "")
    : "").toContain("solid 3px");

  expect(errors).toEqual([]);
});

test("script-rendered cross-origin pages fall back to the captured snapshot and scroll inside it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await importFixture(page, "/spa");

  const snapshot = page.locator(".seene-snapshot-scroll");
  await expect(snapshot).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".seene-studio-viewport img")).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await expect(page.getByText(/switched to the captured full-page snapshot/i)).toBeVisible();
  await expect(page.locator('[data-preview-mode="snapshot"]')).toBeVisible();

  await page.locator(".seene-studio-node", { hasText: "Features" }).click();
  await expect.poll(() => snapshot.evaluate(element => element.scrollTop)).toBeGreaterThan(0);

  expect(errors).toEqual([]);
});
