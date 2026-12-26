import type { Session } from "./session";
import { NOTE_SECONDS, whyItStopped } from "./use-recorder";

// Sarvam hears up to 30 seconds at once. Longer ones go through its batch job, which a sample never uses, so
// that its visitors can't run up a bill. The recorder stops a little earlier, to be sure.
const SAMPLE_SECONDS = 25;
export const TOO_LONG = "In a sample, a recording can be 30 seconds long at most.";

/** How long this family's recorders go on, in seconds. */
export const longest = (kind: Session["kind"]) => (kind === "sample" ? SAMPLE_SECONDS : NOTE_SECONDS);

/** Why a recording ended when nobody tapped Stop. */
export const whyStopped = (kind: Session["kind"], seconds: number) =>
  kind === "sample" && seconds >= SAMPLE_SECONDS
    ? "That's the 25 second limit in a sample. Your recording is kept."
    : whyItStopped(seconds);
