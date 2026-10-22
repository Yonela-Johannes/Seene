"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WebsiteSection } from "./WebsiteSection";
import {
  DiscoveredSection,
  discoverExplicitSections,
  discoverSemanticSections
} from "./sectionDiscovery";
import {
  SectionBoundary,
  TimelineOptions,
  evaluateTimeline,
  getActiveSection,
  getTimestampForSection,
  evaluateTimelineState,
  calculateSectionBoundaries
} from "./websiteTimeline";

export type WebsiteSectionDefinition = {
  id: string;
  label: string;
  duration?: number;
  pause?: number;

  scrollOffset?: number;
  children: ReactNode;
};

export type WebsiteWalkthroughProps = {
  children?: ReactNode;

  sections?: WebsiteSectionDefinition[];

  className?: string;
  enableTimeline?: boolean;
  onDurationChange?: (duration: number) => void;

  onPlayPause?: (playing: boolean) => void;
  onSeek?: (time: number) => void;
  formatTime?: (ms: number) => string;
  seekTime?: number;
  isPlaying?: boolean;
  duration?: number;
  easing?: "linear" | "ease-in-out";
  holdAtTopMs?: number;
  holdAtBottomMs?: number;
  startOffset?: number | string;
  endOffset?: number | string;
};

export function readMaxScrollTop(viewport: HTMLElement): number {
  const layoutMax = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
  const previous = viewport.scrollTop;
  try {
    viewport.scrollTop = layoutMax + 1000;
    const accepted = viewport.scrollTop;
    if (accepted >= layoutMax) return layoutMax;
    return Math.max(0, accepted);
  } finally {
    if (viewport.scrollTop !== previous) viewport.scrollTop = previous;
  }
}

export function applyScrollTop(viewport: HTMLElement, top: number): { ok: boolean; reached: number; message?: string } {
  const declared = [viewport.style.overflowY, viewport.style.overflow].find(value => value === "visible" || value === "clip");
  if (declared && viewport.scrollHeight > viewport.clientHeight) {
    return { ok: false, reached: viewport.scrollTop, message: `The scroll container is ${declared}, so it cannot scroll.` };
  }
  if (typeof getComputedStyle === "function" && getComputedStyle(viewport).scrollBehavior === "smooth") {
    viewport.style.scrollBehavior = "auto";
  }
  viewport.scrollTop = Math.max(0, top);
  const reached = viewport.scrollTop;
  return { ok: Math.abs(reached - top) <= 2, reached };
}

function easeProgress(progress: number, easing: "linear" | "ease-in-out"): number {
  if (easing === "linear") return progress;
  return progress < 0.5
    ? 2 * progress * progress
    : 1 - Math.pow(-2 * progress + 2, 2) / 2;
}

function sameMeasurements(a: DiscoveredSection[], b: DiscoveredSection[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((section, index) => {
    const next = b[index];
    return (
      next !== undefined &&
      section.id === next.id &&
      section.element === next.element &&
      section.label === next.label &&
      section.startPosition === next.startPosition &&
      section.endPosition === next.endPosition &&
      section.height === next.height &&
      section.duration === next.duration &&
      section.pause === next.pause &&
      section.scrollOffset === next.scrollOffset
    );
  });
}

function sameBoundaries(a: SectionBoundary[], b: SectionBoundary[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((boundary, index) => {
    const next = b[index];
    return (
      next !== undefined &&
      boundary.id === next.id &&
      boundary.label === next.label &&
      boundary.startTime === next.startTime &&
      boundary.endTime === next.endTime &&
      boundary.duration === next.duration &&
      boundary.pause === next.pause &&
      boundary.scrollOffset === next.scrollOffset &&
      boundary.startPosition === next.startPosition &&
      boundary.endPosition === next.endPosition
    );
  });
}

export function measureElementTop(element: HTMLElement, container: HTMLElement): number {
  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const measured = elementRect.top - containerRect.top + (container.scrollTop || 0);
  if (measured !== 0 || elementRect.height !== 0 || elementRect.width !== 0) {
    return Math.max(0, measured);
  }

  let top = 0;
  let current: HTMLElement | null = element;
  while (current && current !== container) {
    top += current.offsetTop;
    const parent = current.offsetParent as HTMLElement | null;
    if (!parent) break;
    current = parent;
  }
  return Math.max(0, top);
}

export function WebsiteWalkthrough(props: WebsiteWalkthroughProps): ReactNode {
  const {
    children,
    sections: explicitSections,
    className,
    enableTimeline = false,
    onDurationChange,
    onPlayPause,
    onSeek,
    formatTime,
    seekTime,
    isPlaying,
    duration,
    easing = "linear",
    holdAtTopMs = 0,
    holdAtBottomMs = 0,
    startOffset,
    endOffset,
  } = props;

  // Internal state for timeline control
  const [internalSeekTime, setInternalSeekTime] = useState(0);
  const [internalIsPlaying, setInternalIsPlaying] = useState(false);
  const [internalDuration, setInternalDuration] = useState(0);
  const [maxScrollDistance, setMaxScrollDistance] = useState(0);
  const maxScrollDistanceRef = useRef(0);
  const lastReportedAutoDuration = useRef(0);
  const appliedScrollTop = useRef<number | null>(null);
  const syncingFrame = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sectionsRevision, setSectionsRevision] = useState(0);
  const pendingScroll = useRef<number | null>(null);
  const settledScrollTop = useRef<number | null>(null);
  const syncScroll = useCallback((next: number): boolean => {
    const viewport = viewportRef.current;
    if (!viewport) return false;
    if (settledScrollTop.current !== null && Math.abs(settledScrollTop.current - next) <= 2 && Math.abs(viewport.scrollTop - next) <= 2) return true;
    const result = applyScrollTop(viewport, next);
    settledScrollTop.current = result.reached;
    return result.ok;
  }, []);

  // Use external state if provided, otherwise internal
  const seekTimeValue = seekTime !== undefined ? seekTime : internalSeekTime;
  const isPlayingValue = isPlaying !== undefined ? isPlaying : internalIsPlaying;
  const durationValue = duration !== undefined ? duration : internalDuration;

  const viewportRef = useRef<HTMLDivElement>(null);
  const containerHasOverflow = (viewport: HTMLElement | null): boolean => {
    if (!viewport) return false;
    return viewport.scrollHeight > viewport.clientHeight;
  };
  const presentScroll = useCallback((top: number, fallback: number, options?: { force?: boolean; fromSections?: boolean }) => {
    const viewport = viewportRef.current;
    if (!viewport) return false;
    const max = readMaxScrollTop(viewport);
    const target = options?.fromSections ? Math.max(0, top) : Math.max(0, Math.min(top, max || fallback));
    if (!options?.force && pendingScroll.current !== null && Math.abs(pendingScroll.current - target) <= 2 && Math.abs((viewport.scrollTop || 0) - target) <= 2) return true;
    pendingScroll.current = target;
    return applyScrollTop(viewport, target).ok;
  }, []);
  const resolveOffset = useCallback((offset: number | string | undefined, fallback: number) => {
    const viewport = viewportRef.current;
    if (offset === undefined || offset === "") return fallback;
    if (typeof offset === "number") return offset;
    const parsed = Number(offset);
    if (Number.isFinite(parsed)) return parsed;
    if (!viewport) return fallback;
    const section = Array.from(viewport.querySelectorAll<HTMLElement>("[data-section-id]"))
      .find(element => element.dataset.sectionId === offset);
    return section ? measureElementTop(section, viewport) : fallback;
  }, []);

  // Discovered sections state
  const [discoveredSections, setDiscoveredSections] = useState<DiscoveredSection[]>([]);
  const [sectionBoundaries, setSectionBoundaries] = useState<SectionBoundary[]>([]);

  // Create combined sections for backward compatibility
  const combinedSections = useMemo(() => {
    if (explicitSections) {
      return explicitSections;
    }
    // If sections are not provided, WebsiteSection will use its own discovery
    return undefined;
  }, [explicitSections]);

  const hasChildren = children !== undefined && children !== null && children !== false;
  useEffect(() => {
    if (!viewportRef.current) return;

    const container = viewportRef.current;
    let discovered: DiscoveredSection[] = [];

    const discoverSections = () => {
      if (explicitSections) {
        const elements = Array.from(container.querySelectorAll<HTMLElement>('[data-section-id]'));
        discovered = explicitSections.flatMap((section) => {
          const element = elements.find(candidate => candidate.dataset.sectionId === section.id);
          if (!element) return [];
          return [{
            id: section.id,
            label: section.label,
            element,
            startPosition: 0,
            endPosition: 0,
            height: 0,
            duration: section.duration,
            pause: section.pause,
            scrollOffset: section.scrollOffset,
          }];
        });
      } else if (hasChildren) {
        // Discover sections from DOM when children are provided
        const explicit = discoverExplicitSections(container);
        const semantic = discoverSemanticSections(container);
        discovered = [...explicit.sections, ...semantic.sections];
      }
    };

    const measureSections = () => {
      const measured: DiscoveredSection[] = [];

      discovered.forEach((section) => {
        const element = section.element;
        const startPosition = measureElementTop(element, container);
        const height = element.offsetHeight;
        const endPosition = startPosition + height;

        measured.push({
          ...section,
          startPosition,
          endPosition,
          height,
        });
      });

      setDiscoveredSections(previous => sameMeasurements(previous, measured) ? previous : measured);
    };

    let observer: ResizeObserver | null = null;
    const observeSections = () => {
      const current = observer;
      if (!current) return;
      current.disconnect();
      current.observe(container);
      discovered.forEach(section => current.observe(section.element));
    };

    setSectionsRevision(value => value + 1);
    observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureSections) : null;

    // Setup mutation observer for content changes. Re-discovering here (rather than relying on a
    // changed `children` identity) keeps new sections and removed sections in sync.
    const mutationObserver = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => {
      discoverSections();
      observeSections();
      measureSections();
    }) : null;
    if (mutationObserver) {
      mutationObserver.observe(container, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-seene-section', 'data-section-id', 'data-section-label']
      });
    }

    // Initial measurement
    discoverSections();
    observeSections();
    measureSections();

    return () => {
      observer?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [explicitSections, hasChildren]);

  // Calculate section boundaries when discovered sections change
  useEffect(() => {
    if (discoveredSections.length === 0) {
      setSectionBoundaries(previous => previous.length === 0 ? previous : []);
      return;
    }

    const options: TimelineOptions = {
      duration: durationValue || 0,
      useHeightWeightedTiming: true,
      clamp: true,
    };

    const boundaries = calculateSectionBoundaries(discoveredSections, options);
    setSectionBoundaries(previous => sameBoundaries(previous, boundaries) ? previous : boundaries);

    if (!durationValue && boundaries.length > 0) {
      const totalDuration = boundaries.reduce((sum, boundary) => sum + (boundary.pause || 0) + (boundary.duration || 0), 0);
      setInternalDuration(totalDuration);
      onDurationChange?.(totalDuration);
    }
  }, [discoveredSections, durationValue, onDurationChange]);

  // Timeline synchronization effect
  useEffect(() => {
    if (!enableTimeline || sectionBoundaries.length === 0) return;

    // Handle external seekTime changes
    if (seekTime !== undefined && seekTime !== seekTimeValue) {
      setInternalSeekTime(seekTime);
      onSeek?.(seekTime);
    }

    // Handle external isPlaying changes
    if (isPlaying !== undefined && isPlaying !== isPlayingValue) {
      setInternalIsPlaying(isPlaying);
      onPlayPause?.(isPlaying);
    }

    return () => {
      // Cleanup
    };
  }, [enableTimeline, sectionBoundaries, seekTime, seekTimeValue, isPlaying, isPlayingValue, onSeek, onPlayPause]);

  const seekTimeRef = useRef(seekTimeValue);
  seekTimeRef.current = seekTimeValue;

  useEffect(() => {
    if (!enableTimeline || !isPlayingValue || sectionBoundaries.length === 0 || durationValue <= 0) return;

    const startTime = performance.now() - seekTimeRef.current;
    let frame = 0;
    const animate = (now: number) => {
      const elapsed = now - startTime;
      const next = Math.min(durationValue, elapsed);

      if (next !== seekTimeRef.current) {
        seekTimeRef.current = next;
        setInternalSeekTime(next);
        onSeek?.(next);
      }

      if (next < durationValue) {
        frame = requestAnimationFrame(animate);
      } else {
        setInternalIsPlaying(false);
        onPlayPause?.(false);
      }
    };

    frame = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [enableTimeline, isPlayingValue, sectionBoundaries, durationValue, onSeek, onPlayPause]);

  const syncScrollMetrics = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const max = readMaxScrollTop(viewport);
    maxScrollDistanceRef.current = max;
    setMaxScrollDistance(previous => previous === max ? previous : max);
    if (!combinedSections && max > 0) {
      const autoDuration = Math.max(10000, Math.round(max / 400 * 1000));
      if (autoDuration !== lastReportedAutoDuration.current) {
        lastReportedAutoDuration.current = autoDuration;
        onDurationChange?.(autoDuration);
      }
    }
    if (max <= 0 && viewport.scrollTop !== 0) {
      viewport.scrollTop = 0;
    }
  }, [combinedSections, onDurationChange]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let active = true;
    const scheduleSync = () => {
      requestAnimationFrame(() => {
        if (active) syncScrollMetrics();
      });
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleSync) : null;
    const observeChildren = () => Array.from(viewport.children).forEach(child => observer?.observe(child));
    observer?.observe(viewport);
    observeChildren();
    const mutationObserver = typeof MutationObserver !== "undefined" ? new MutationObserver(() => {
      observeChildren();
      scheduleSync();
    }) : null;
    mutationObserver?.observe(viewport, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "height", "src", "style", "width"],
    });
    viewport.addEventListener("load", scheduleSync, true);
    viewport.addEventListener("loadedmetadata", scheduleSync, true);
    syncScrollMetrics();
    const imageSettled = Promise.all(Array.from(viewport.querySelectorAll("img"), image => image.decode().catch(() => undefined)));
    void imageSettled.then(() => typeof document === "undefined" ? undefined : document.fonts?.ready).then(scheduleSync);
    return () => {
      active = false;
      observer?.disconnect();
      mutationObserver?.disconnect();
      viewport.removeEventListener("load", scheduleSync, true);
      viewport.removeEventListener("loadedmetadata", scheduleSync, true);
    };
  }, [syncScrollMetrics]);

  // Synchronize timeline time to viewport scroll position
  useLayoutEffect(() => {
    if (!viewportRef.current) return;
    const options: TimelineOptions = { duration: durationValue || 5000, clamp: true };
    const max = maxScrollDistanceRef.current;
    if (syncingFrame.current) clearTimeout(syncingFrame.current);
    syncingFrame.current = setTimeout(() => { syncingFrame.current = null; }, 16);

    if (combinedSections && sectionBoundaries.length > 0) {
      const state = evaluateTimelineState(seekTimeValue, options, sectionBoundaries);
      const nextScroll = state.scrollPosition;
      presentScroll(nextScroll, max, { fromSections: true });
      return;
    }

    const liveMax = viewportRef.current ? readMaxScrollTop(viewportRef.current) : max;
    if (durationValue > 0 && liveMax > 0) {
      const topHold = Math.max(0, Math.min(holdAtTopMs, durationValue));
      const bottomHold = Math.max(0, Math.min(holdAtBottomMs, durationValue - topHold));
      const activeDuration = Math.max(1, durationValue - topHold - bottomHold);
      const rawProgress = seekTimeValue <= topHold
        ? 0
        : seekTimeValue >= durationValue - bottomHold
          ? 1
          : (seekTimeValue - topHold) / activeDuration;
      const start = Math.max(0, Math.min(liveMax, resolveOffset(startOffset, 0)));
      const end = Math.max(0, Math.min(liveMax, resolveOffset(endOffset, liveMax)));
      const progress = easeProgress(Math.min(Math.max(rawProgress, 0), 1), easing);
      const nextScroll = start + progress * (end - start);
      presentScroll(nextScroll, liveMax);
    } else if (durationValue > 0 && (viewportRef.current?.scrollTop ?? 0) !== 0 && containerHasOverflow(viewportRef.current)) {
      presentScroll(0, 0, { force: true });
    }
  }, [seekTimeValue, durationValue, sectionBoundaries, sectionsRevision, maxScrollDistance, holdAtTopMs, holdAtBottomMs, startOffset, endOffset, easing, resolveOffset, presentScroll]);

  const handleViewportScroll = useCallback(() => {
    if ((!enableTimeline && seekTime === undefined) || !viewportRef.current || isPlayingValue) return;
    const currentScroll = viewportRef.current.scrollTop;
    if (syncingFrame.current) return;
    if (appliedScrollTop.current !== null && Math.abs(currentScroll - appliedScrollTop.current) <= 2) return;
    if (pendingScroll.current !== null && Math.abs(currentScroll - pendingScroll.current) <= 2) return;
    appliedScrollTop.current = null;
    settledScrollTop.current = null;
    const totalDuration = durationValue || 5000;
    const range = maxScrollDistanceRef.current || 1;
    const topHold = Math.max(0, Math.min(holdAtTopMs, totalDuration));
    const bottomHold = Math.max(0, Math.min(holdAtBottomMs, totalDuration - topHold));
    const activeDuration = Math.max(1, totalDuration - topHold - bottomHold);
    const start = Math.max(0, Math.min(range, resolveOffset(startOffset, 0)));
    const end = Math.max(0, Math.min(range, resolveOffset(endOffset, range)));
    const distance = end - start;
    const positionProgress = distance === 0 ? 0 : Math.min(Math.max((currentScroll - start) / distance, 0), 1);
    const progress = easing === "linear"
      ? positionProgress
      : positionProgress < 0.5
        ? Math.sqrt(positionProgress / 2)
        : 1 - Math.sqrt((1 - positionProgress) / 2);
    const bestTime = topHold + progress * activeDuration;

    if (Math.abs(seekTimeValue - bestTime) > 100) {
      if (seekTime !== undefined) {
        onSeek?.(bestTime);
      } else {
        setInternalSeekTime(bestTime);
        onSeek?.(bestTime);
      }
    }
  }, [enableTimeline, seekTime, durationValue, isPlayingValue, seekTimeValue, onSeek, holdAtTopMs, holdAtBottomMs, startOffset, endOffset, easing, resolveOffset]);

  useEffect(() => () => {
    if (syncingFrame.current) clearTimeout(syncingFrame.current);
    syncingFrame.current = null;
  }, []);

  const handlePlayPause = useCallback(() => {
    if (!enableTimeline) return;
    const newPlayingState = !isPlayingValue;
    if (isPlaying !== undefined) {
      onPlayPause?.(newPlayingState);
    } else {
      setInternalIsPlaying(newPlayingState);
      onPlayPause?.(newPlayingState);
    }
  }, [enableTimeline, isPlayingValue, isPlaying, onPlayPause]);

  const handleSeek = useCallback((time: number) => {
    if (!enableTimeline) return;
    
    if (seekTime !== undefined) {
      onSeek?.(time);
    } else {
      setInternalSeekTime(time);
      onSeek?.(time);
    }
  }, [enableTimeline, seekTime, onSeek]);

  const handleSeekToSection = useCallback((sectionId: string) => {
    if (!enableTimeline) return;
    
    const section = sectionBoundaries.find(b => b.id === sectionId);
    if (section) {
      handleSeek(section.startTime);
    }
  }, [enableTimeline, sectionBoundaries, handleSeek]);

  // Render timeline controls if enabled
  const timelineControls = enableTimeline && durationValue > 0 ? (
    <div className="website-walkthrough-timeline-controls" data-seene-chrome="walkthrough-timeline">
      <button 
        onClick={handlePlayPause}
        disabled={!durationValue}
        className="seene-control seene-primary seene-icon"
        aria-label={isPlayingValue ? "Pause" : "Play"}
        data-seene-chrome="walkthrough-timeline-button"
      >
        {isPlayingValue ? '⏸' : '▶'}
      </button>
      <input 
        type="range" 
        min="0" 
        max={durationValue} 
        value={seekTimeValue} 
        onChange={(e) => handleSeek(Number(e.target.value))}
        className="website-walkthrough-timeline-slider"
        data-seene-chrome="walkthrough-timeline-slider"
      />
      <span className="website-walkthrough-time-display" data-seene-chrome="walkthrough-timeline-time">
        {formatTime ? formatTime(seekTimeValue) : `${Math.floor(seekTimeValue / 60000)}:${String(Math.floor(seekTimeValue / 1000) % 60).padStart(2, '0')}`}
      </span>
    </div>
  ) : null;

  const scrollDiagnostic = enableTimeline && maxScrollDistance <= 0 && durationValue > 0
    ? "Walkthrough content isn't taller than the viewport"
    : "";

  return (
    <div
      className={`website-walkthrough ${combinedSections ? 'website-walkthrough-sections' : 'website-walkthrough-full-page'} ${className || ''}`.trim()}
      style={combinedSections ? undefined : { position: "absolute", inset: 0, width: "100%", height: "100%" }}
    >
      <div 
        ref={viewportRef}
        className="website-walkthrough-viewport"
        style={{ position: 'relative', overflowY: 'auto', height: '100%', minHeight: 0, width: '100%' }}
        onScroll={handleViewportScroll}
      >
        {/* Render sections from explicit definitions */}
        {combinedSections?.map((section) => (
          <div
            key={section.id}
            id={`website-section-${section.id}`}
            className="website-walkthrough-section"
            data-section-id={section.id}
            data-section-label={section.label}
            data-section-duration={section.duration}
            data-section-pause={section.pause}
            data-section-scroll-offset={section.scrollOffset}
          >
            {section.children}
          </div>
        ))}
        
        {/* Render WebsiteSection components for automatic discovery */}
        {combinedSections === undefined && children}
      </div>
      
      {scrollDiagnostic ? <div role="status" className="website-walkthrough-diagnostic" data-seene-chrome="walkthrough-diagnostic">{scrollDiagnostic}</div> : null}
      {timelineControls}
    </div>
  );
}
