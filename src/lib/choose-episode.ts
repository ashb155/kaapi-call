import type { WeeklyEpisode } from "./types";

/** The show to have open: the one picked, by its id or as the newest in a language, or else the newest of all. */
export function chooseEpisode(newestFirst: WeeklyEpisode[], picked: string | null): WeeklyEpisode {
  return (
    newestFirst.find((ep) => ep.id === picked || ep.language === picked) ||
    newestFirst.find((ep) => ep.segments.length > 0) ||
    newestFirst[0]
  );
}
