// @vitest-environment node
/**
 * Live-DOM discovery tests.
 *
 * The fixture reproduces the shape of a real portfolio site that broke discovery: navigation and
 * footer chrome around the page, a section made mostly of repeated cards, duplicate visible labels
 * and implicit wrappers.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright";

const PORT = 4127;

// Each card carries its own id and heading, and the grid around it is an unlabelled <div>. That is the
// shape of a real project grid, and it must not turn 131 cards into 131 walkthrough steps.
const CARD = '<article id="proj-%N%"><div><h3>Project %N%</h3></div><a href="/visit">Visit</a></article>';
const CARDS = Array.from({ length: 60 }, (_, index) => CARD.replace("%N%", String(index + 1))).join("");

const FIXTURE = `<!doctype html>
<html>
  <head><title>Portfolio Fixture</title><meta name="description" content="A portfolio." /></head>
  <body>
    <nav><a href="/about">About</a><button>Menu</button></nav>
    <div id="app">
      <main>
        <section id="home"><h1>I build products that ship.</h1>
          <a href="#work">See my work</a>
          <a href="#contact">Get in touch</a>
          <a href="https://example.com/full">Full portfolio</a>
        </section>
        <section id="skills"><h2>Tech Stack</h2></section>
        <section id="client-work">
          <h2>Client Work</h2>
          <div class="grid">${CARDS}</div>
        </section>
        <section id="contact"><h2>Let's build something.</h2></section>
      </main>
    </div>
    <footer><a href="/privacy">Privacy</a></footer>
  </body>
</html>`;

type Inspector = typeof import("../../src/browser/website-inspection")["inspectWithBrowser"];

let browser: Browser | undefined;
let server: import("node:http").Server | undefined;
let inspectWithBrowser: Inspector | undefined;

async function launch(): Promise<Browser | undefined> {
  try {
    const { chromium } = await import("playwright");
    try {
      return await chromium.launch({ headless: true, channel: "chromium" });
    } catch {
      return await chromium.launch({ headless: true, channel: "chrome" });
    }
  } catch {
    return undefined;
  }
}

beforeAll(async () => {
  browser = await launch();
  if (!browser) return;
  // A real origin rather than request interception: the same path a live site takes.
  const { createServer } = await import("node:http");
  server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(FIXTURE);
  });
  await new Promise<void>(resolve => server!.listen(PORT, "127.0.0.1", resolve));
  ({ inspectWithBrowser } = await import("../../src/browser/website-inspection"));
}, 60_000);

afterAll(async () => {
  await browser?.close().catch(() => undefined);
  await new Promise<void>(resolve => server ? server.close(() => resolve()) : resolve());
});

const url = `http://127.0.0.1:${PORT}/`;
// Register the suite unconditionally and skip at run time: skipIf is evaluated while collecting
// tests, before beforeAll has launched the browser, and would skip forever.
describe("live DOM discovery", () => {
  let unavailable = "";

  beforeAll(() => {
    if (!browser) unavailable = "Playwright Chromium is not installed on this machine.";
  });
  it("keeps real sections first, caps repeated cards and drops navigation and footer chrome", async ({ skip }) => {
    if (unavailable) skip(unavailable);
    const inspection = await inspectWithBrowser!(url);

    expect(inspection.inspectedWith).toBe("browser");
    expect(inspection.sections.length).toBeLessThanOrEqual(40);

    const ids = inspection.sections.map(section => section.id);
    expect(ids.slice(0, 4)).toEqual(["home", "skills", "client-work", "contact"]);
    // Repeated cards stay as a bounded fallback, not as the bulk of the walkthrough.
    expect(ids.filter(id => id.startsWith("project-")).length).toBeLessThanOrEqual(8);
    expect(new Set(ids).size).toBe(ids.length);

    const labels = inspection.sections.map(section => section.label);
    const elementLabels = inspection.interactiveElements.map(element => element.label);
    expect(labels).not.toContain("About");
    expect(labels).not.toContain("Privacy");
    expect(elementLabels).not.toContain("Menu");
    // A <main> that merely wraps a footer must still contribute its own content.
    expect(elementLabels).toContain("See my work");
  }, 60_000);

  it("gives repeated visible labels distinct ids so every step can be addressed", async ({ skip }) => {
    if (unavailable) skip(unavailable);
    const inspection = await inspectWithBrowser!(url);
    const visits = inspection.interactiveElements.filter(element => element.label === "Visit");

    expect(visits.length).toBeGreaterThan(1);
    expect(new Set(visits.map(element => element.id)).size).toBe(visits.length);
    expect(new Set(visits.map(element => element.selector)).size).toBe(visits.length);
  }, 60_000);
});
