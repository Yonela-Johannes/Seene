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
    // Both entry paths are named
    expect(screen.getAllByText(/Integrate with React/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Create walkthrough/i })).toBeTruthy();
    expect(screen.getByText(/No npm package installation required/)).toBeTruthy();
  });

  it("normalizes the URL and carries it into the import flow", () => {
    render(<LandingView />);

    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Create walkthrough/i }));

    // The native import flow, not the generic create wizard: the URL is the whole input.
    expect(window.location.hash).toBe(importHref("https://example.com/"));
  });

  it("explains invalid URLs instead of navigating", () => {
    render(<LandingView />);

    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: /Create walkthrough/i }));

    expect(screen.getByRole("alert").textContent).toMatch(/not supported/i);
    expect(window.location.hash).toBe("");
  });
});
