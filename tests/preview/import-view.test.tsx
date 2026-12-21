// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebsiteInspectionSchema, createWebsiteProject, type WebsiteInspection } from "../../src/core";
import { ImportView } from "../../src/platform/ImportView";
import { platformApi } from "../../src/platform/api";

function inspection(url: string, title: string): WebsiteInspection {
  return WebsiteInspectionSchema.parse({
    url,
    title,
    sections: [{ id: "hero", label: `${title} home`, selector: "#hero" }],
    pages: [{ url, title, path: "/" }],
    interactiveElements: [],
    status: "ok",
    canIframe: true,
    inspectedWith: "browser",
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("website import view", () => {
  beforeEach(() => {
    window.location.hash = "";
  });

  it("requires a fresh inspection after the URL changes before creating a walkthrough", async () => {
    const first = inspection("https://first.example/", "First site");
    const second = inspection("https://second.example/", "Second site");
    const inspect = vi.spyOn(platformApi, "inspectWebsiteUrl").mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const create = vi.spyOn(platformApi, "importWebsite").mockResolvedValue({
      project: createWebsiteProject({ inspection: second }),
    });
    render(<ImportView />);

    const url = screen.getByLabelText("Website URL");
    fireEvent.change(url, { target: { value: first.url } });
    fireEvent.click(screen.getByRole("button", { name: "Inspect website" }));
    expect(await screen.findByRole("heading", { name: "First site" })).toBeTruthy();

    fireEvent.change(url, { target: { value: second.url } });
    expect(screen.queryByRole("button", { name: "Create walkthrough" })).toBeNull();
    expect(screen.getByRole("button", { name: "Inspect website" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Inspect website" }));
    expect(await screen.findByRole("heading", { name: "Second site" })).toBeTruthy();
    expect((screen.getByLabelText("Project title") as HTMLInputElement).value).toBe("Second site");
    fireEvent.click(screen.getByRole("button", { name: "Create walkthrough" }));

    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ url: second.url })));
    expect(inspect).toHaveBeenCalledTimes(2);
  });

  it("explains that website inspection needs the local server on the static Pages build", async () => {
    vi.stubEnv("MODE", "pages");
    const inspect = vi.spyOn(platformApi, "inspectWebsiteUrl");
    render(<ImportView initialUrl="https://example.com/" />);

    expect(screen.getByRole("status").textContent).toMatch(/local Seene platform server/i);
    const url = screen.getByLabelText("Website URL") as HTMLInputElement;
    expect(url.value).toBe("https://example.com/");
    expect(screen.getByRole("button", { name: "Inspect website" })).toBeTruthy();
    expect(screen.queryByText("Inspecting…")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Inspect website" }));
    expect(screen.getByRole("alert").textContent).toMatch(/local Seene platform server/i);
    expect(screen.queryByRole("button", { name: "Create walkthrough" })).toBeNull();
    expect(inspect).not.toHaveBeenCalled();
  });

  it("does not attempt inspection on a static host when the URL form is submitted", async () => {
    vi.stubEnv("MODE", "pages");
    const inspect = vi.spyOn(platformApi, "inspectWebsiteUrl");
    render(<ImportView />);

    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "https://example.com/" } });
    fireEvent.click(screen.getByRole("button", { name: "Inspect website" }));

    expect(screen.getByRole("alert").textContent).toMatch(/local Seene platform server/i);
    expect(inspect).not.toHaveBeenCalled();
  });

  it("ignores an earlier inspection response after the starting URL changes", async () => {
    const first = inspection("https://first.example/", "First site");
    const second = inspection("https://second.example/", "Second site");
    let resolveFirst!: (result: WebsiteInspection) => void;
    const firstPending = new Promise<WebsiteInspection>(resolve => { resolveFirst = resolve; });
    const inspect = vi.spyOn(platformApi, "inspectWebsiteUrl").mockImplementation(url =>
      url === first.url ? firstPending : Promise.resolve(second),
    );
    const view = render(<ImportView initialUrl={first.url} />);

    await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1));
    view.rerender(<ImportView initialUrl={second.url} />);
    expect(await screen.findByRole("heading", { name: "Second site" })).toBeTruthy();

    await act(async () => {
      resolveFirst(first);
      await firstPending;
    });
    expect(screen.getByRole("heading", { name: "Second site" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "First site" })).toBeNull();
  });
});
