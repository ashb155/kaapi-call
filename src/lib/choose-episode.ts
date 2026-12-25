import type { WeeklyEpisode } from "./types";

/** The show to have open: the one the person picked while it still exists, or else the newest. */
export function chooseEpisode(newestFirst: WeeklyEpisode[], pickedId: string | null): WeeklyEpisode {
  return (
    newestFirst.find((ep) => ep.id === pickedId) ||
    newestFirst.find((ep) => ep.segments.length > 0) ||
    newestFirst[0]
  );
}
