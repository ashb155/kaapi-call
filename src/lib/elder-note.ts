import { newId } from "./drafts";
import { keepNote, sendNote, waitingNotes } from "./note-box";
import { recordClip, type Recorder } from "./use-recorder";

/** `link`: this phone has someone else's link open now, or this one was reset. */
export type Sent = "sent" | "failed" | "link";

/** What this person recorded and the server hasn't confirmed. Not an old clip that somebody else may speak in. */
export const waitingFrom = (meId: string) => waitingNotes(meId).filter((n) => n.sourceLabel === "mic");

/** Sends all that waits. Null when nothing does, or when it is being sent already. */
export async function sendWaiting(meId: string): Promise<Sent | null> {
  let sent: Sent | null = null;
  try {
    // Asks again each time, so a note recorded meanwhile goes too
    for (let note; (note = waitingFrom(meId)[0]); sent = "sent") if (!(await sendNote(note))) return null;
    return sent;
  } catch (err) {
    return ["no_session", "other_person"].includes((err as { code?: string }).code ?? "") ? "link" : "failed";
  }
}

/** Records until it stops, however that happens, and sends it. Null when it didn't record: `rec.error` says why. */
export async function recordAndSend(rec: Recorder, meId: string): Promise<Sent | "short" | null> {
  const clip = await recordClip(rec);
  if (!clip) return rec.state === "stopped" ? "short" : null;
  if (clip.brief) return "short";
  keepNote({
    id: newId(), meId, memberId: meId, audioBlob: clip.blob, filename: "voice-note.webm", sourceLabel: "mic", durationSec: clip.seconds,
  });
  return sendWaiting(meId);
}
