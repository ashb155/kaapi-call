import { forgetDrafts, sendsEnded } from "./drafts";
import { forgetNotes } from "./note-box";
import { dropSampleRows, endSamples } from "./phone-store";
import { forgetRecaps } from "./recap-box";

const DAY_MS = 24 * 3600_000;

/**
 * Removes what samples' visitors left on this phone, typed or recorded, and never anything else: a real person is
 * never marked. `open` is whose link is open, and theirs stays too.
 * `all` only when the server said that the last sample ended, or that `open` is in a new one: a browser has one at
 * a time, and the last one can't be opened again. Otherwise only what was stored over a day ago goes.
 */
export async function forgetSamples(open: string | null, all: boolean): Promise<void> {
  const ended = all ? endSamples(open) : []; // from now on nothing of theirs is kept
  await sendsEnded();
  for (const meId of ended) {
    forgetDrafts(meId);
    forgetNotes(meId);
    forgetRecaps(meId);
  }
  await dropSampleRows((row) => row.meId !== open && (all || Date.now() - row.sampleAt > DAY_MS));
}
