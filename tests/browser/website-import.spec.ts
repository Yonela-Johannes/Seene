import { test, expect } from "@playwright/test";

/**
 * The platform's own import flow. Nothing is installed into the target site: the local Seene
 * server inspects the URL with a headless browser and the Studio opens the saved project.
 */
test("homepage CTA imports a website URL into the shared walkthrough Studio", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/websites"))
      requests.push(request.url());
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  const site = new URL("/tests/preview/walkthrough-fixture.html", page.url()).href;
  await page.getByLabel("Website URL").first().fill(site);
  await page.getByRole("button", { name: /Create walkthrough/i }).click();

  await expect(page).toHaveURL(/#\/import\?url=/);
  const importHeading = page.getByRole("heading", {
    name: "Start with a website URL",
  });
  await expect(importHeading).toBeVisible();
  await expect.poll(() => importHeading.evaluate(element => getComputedStyle(element).textAlign)).toBe("left");
  await expect(
    page.getByRole("button", { name: "Create walkthrough" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: /Walkthrough browser fixture/ }),
  ).toBeVisible();
  await expect(page.getByText(/sections?$/).first()).toBeVisible();

  await page.getByRole("button", { name: "Create walkthrough" }).click();
  await expect(page).toHaveURL(/#\/websites\//, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await expect(page.locator(".seene-studio-node").first()).toBeVisible();
  expect(requests.some((url) => url.endsWith("/websites"))).toBe(true);

  // Saved to disk: a reload restores the same project and step count.
  const steps = await page.locator(".seene-studio-node").count();
  await page.reload();
  await expect(page.locator(".seene-studio-node")).toHaveCount(steps);
  expect(errors).toEqual([]);
});

test("the import flow reports a URL that cannot be inspected instead of inventing content", async ({
  page,
}) => {
  await page.goto("/#/import");
  await page.getByLabel("Website URL").fill("http://127.0.0.1:1/");
  await page.getByRole("button", { name: "Inspect website" }).click();
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("alert")).toContainText(
    /Could not|answered|could not|inspect/i,
  );
  await expect(
    page.getByRole("button", { name: "Create walkthrough" }),
  ).toHaveCount(0);
});

test("client-side protocols are refused before any request is made", async ({
  page,
}) => {
  await page.goto("/#/import");
  await page.getByLabel("Website URL").fill("javascript:alert(1)");
  await page.getByRole("button", { name: "Inspect website" }).click();
  await expect(page.getByRole("alert")).toContainText(/Protocol/i);
});

test("the live URL entry page stays usable at mobile and tablet widths", async ({
  page,
}) => {
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/import");
    await expect(
      page.getByRole("heading", { name: "Start with a website URL" }),
    ).toBeVisible();
    await expect(page.getByLabel("Website URL")).toBeVisible();
    await expect(page.getByRole("button", { name: "Inspect website" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
