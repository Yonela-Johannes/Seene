// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingView } from "../../src/platform/LandingView";
import { importHref } from "../../src/platform/api";
import { installLayoutStubs } from "../helpers/layout";

beforeEach(() => {
  window.location.hash = "";
  installLayoutStubs();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("landing website URL entry", () => {
  it("offers a prominent website URL call to action and explains both entry paths", () => {
    render(<LandingView />);

    expect(screen.getAllByText(/Start with a website URL/).length).toBeGreaterThan(0);
    // Both entry paths are named, and the package-free one links into the real import flow.
    expect(screen.getByText(/Integrate with a React application/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Start with a website URL/ }).getAttribute("href")).toBe(importHref());
    expect(screen.getByText(/No npm package installation required/)).toBeTruthy();
  });

  it("normalizes the URL and carries it into the import flow", () => {
    render(<LandingView />);

    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Start with a website URL/ }));

    // The native import flow, not the generic create wizard: the URL is the whole input.
    expect(window.location.hash).toBe(importHref("https://example.com/"));
  });

  it("explains invalid URLs instead of navigating", () => {
    render(<LandingView />);

    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: /Start with a website URL/ }));

    expect(screen.getByRole("alert").textContent).toMatch(/not supported/i);
    expect(window.location.hash).toBe("");
  });
});
