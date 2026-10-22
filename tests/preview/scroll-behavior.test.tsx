// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyScrollTop,
  readMaxScrollTop,
  WebsiteWalkthrough,
} from "../../src/preview/WebsiteWalkthrough";

/**
 * jsdom does not lay out, so this stands in for the browser's scroll box: a fixed content height,
 * a fixed viewport height, and the same clamping behaviour a real element has.
 */
function giveScrollBox(element: HTMLElement, contentHeight: number, viewportHeight: number) {
  let scrollTop = 0;
  Object.defineProperty(element, "scrollHeight", { configurable: true, get: () => contentHeight });
  Object.defineProperty(element, "clientHeight", { configurable: true, get: () => viewportHeight });
  const max = Math.max(0, contentHeight - viewportHeight);
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      const next = Math.max(0, Math.min(max, value));
      if (next === scrollTop) return;
      scrollTop = next;
      element.dispatchEvent(new Event("scroll"));
    },
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", function () {
    return { observe() {}, unobserve() {}, disconnect() {} };
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("shared scroll primitive", () => {
  it("measures the real maximum by asking the element where its end is", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    giveScrollBox(element, 3000, 1000);
    expect(readMaxScrollTop(element)).toBe(2000);
    // Measuring must not move the reader.
    expect(element.scrollTop).toBe(0);
    element.remove();
  });

  it("reports a page that cannot scroll instead of pretending it scrolled", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    giveScrollBox(element, 3000, 1000);
    expect(applyScrollTop(element, 500)).toMatchObject({ ok: true, reached: 500 });
    element.style.overflowY = "visible";
    const blocked = applyScrollTop(element, 500);
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toContain("cannot scroll");
    element.remove();
  });

  it("leaves smooth scrolling on the element so captured frames are never mid-animation", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    giveScrollBox(element, 3000, 1000);
    element.style.scrollBehavior = "smooth";
    applyScrollTop(element, 750);
    expect(element.style.scrollBehavior).toBe("auto");
    expect(element.scrollTop).toBe(750);
    element.remove();
  });
});

describe("scroll mode timing", () => {
  // A plain element with real props, so every rerender is a prop change rather than a remount.
  const page = (seekTime: number, onSeek?: (ms: number) => void) => (
    <WebsiteWalkthrough duration={10_000} seekTime={seekTime} isPlaying={false} enableTimeline={false} {...(onSeek ? { onSeek } : {})}>
      <div style={{ height: 2000 }} />
    </WebsiteWalkthrough>
  );

  it("maps each seek to its own position and does not drift when the parent re-renders", () => {
    const { container, rerender } = render(page(0));
    const viewport = container.querySelector<HTMLElement>(".website-walkthrough-viewport")!;
    giveScrollBox(viewport, 5000, 1000);

    rerender(page(0));
    expect(viewport.scrollTop).toBe(0);

    rerender(page(2500));
    expect(viewport.scrollTop).toBe(1000);

    rerender(page(5000));
    expect(viewport.scrollTop).toBe(2000);

    rerender(page(10_000));
    expect(viewport.scrollTop).toBe(4000);

    // The same frame value must always produce the same position, including after re-render.
    rerender(page(5000));
    expect(viewport.scrollTop).toBe(2000);
    rerender(page(10_000));
    expect(viewport.scrollTop).toBe(4000);
  });

  it("does not read its own scroll event back as a user scrub", async () => {
    vi.useFakeTimers();
    try {
      const onSeek = vi.fn();
      const { container, rerender } = render(page(0, onSeek));
      const viewport = container.querySelector<HTMLElement>(".website-walkthrough-viewport")!;
      giveScrollBox(viewport, 5000, 1000);
      rerender(page(0, onSeek));
      onSeek.mockClear();

      // The timeline drives the scroll; the echo events it emits are not reader gestures.
      rerender(page(5000, onSeek));
      expect(viewport.scrollTop).toBe(2000);
      act(() => {
        viewport.dispatchEvent(new Event("scroll"));
      });
      rerender(page(5000, onSeek));
      expect(onSeek).not.toHaveBeenCalled();

      // A real pan afterwards is still reported, mapped to the position the reader chose.
      await vi.waitFor(() => {
        act(() => {
          vi.advanceTimersByTime(50);
        });
        expect(viewport.dataset.syncing).toBeUndefined();
      });
      act(() => {
        viewport.scrollTop = 3000;
      });
      expect(onSeek).toHaveBeenCalledTimes(1);
      // 3000px of 4000px is 75% of the clock, but the seek was clamped to the target clock, so the
      // reader's gesture is reported against the position they actually reached.
      expect(onSeek.mock.calls[0]![0]).toBeGreaterThan(5000);
    } finally {
      vi.useRealTimers();
    }
  });
});
