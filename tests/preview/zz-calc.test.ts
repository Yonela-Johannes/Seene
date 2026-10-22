import { it } from "vitest";
import {
  calculateSectionBoundaries,
  evaluateTimelineState,
  getTimestampForSection,
} from "../../src/preview/websiteTimeline";
it("calc", () => {
  const d = [
    {
      id: "section-1",
      label: "One",
      element: null as any,
      startPosition: 0,
      endPosition: 600,
      height: 600,
    },
    {
      id: "section-2",
      label: "Two",
      element: null as any,
      startPosition: 600,
      endPosition: 1200,
      height: 600,
    },
  ];
  const b = calculateSectionBoundaries(d as any, {
    duration: 4000,
    useHeightWeightedTiming: true,
    clamp: true,
  });
  console.log(
    "BOUNDARIES",
    JSON.stringify(
      b.map((x) => [x.id, x.startTime, x.endTime, x.startPosition]),
    ),
  );
  const t = getTimestampForSection("section-2", 0, b);
  console.log(
    "T",
    t,
    JSON.stringify(
      evaluateTimelineState(t, { duration: 4000, clamp: true }, b),
    ),
  );
});
