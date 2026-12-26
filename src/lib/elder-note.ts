import { newId } from "./drafts";
import { dropNote, keepNote, restoreNotes, sendNote, waitingNotes, type UnsentRecording } from "./note-box";
import { load, onlyHere, startTalking, store } from "./phone-store";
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

/**
 * Sends what was left unsent when the page closed. They tapped Stop, or left while talking, so it only has to go.
 * While she records, or another tab does, it looks again later. `cut`: some of it ended without a tap on Stop.
 */
export function sendLeft(rec: Recorder, meId: string, found: (cut: boolean, sent: Promise<Sent | null>) => void) {
  let soon: ReturnType<typeof setTimeout>;
  const later = () => {
    clearTimeout(soon);
    soon = setTimeout(look, 3000);
  };
  async function look() {
    clearTimeout(soon);
    if (rec.state === "recording") return later();
    const rows = await load(meId, later);
    restoreNotes(rows);
    found(rows.some((row) => row.kind === "note" && row.talking), sendWaiting(meId));
  }
  look();
  return { look, stop: () => clearTimeout(soon) };
}

/** Not in the first second: a second tap that comes so soon is a double tap, and she has only begun. */
export const canStop = (rec: Recorder) => rec.seconds >= 1;

/** Records until it stops, however that happens, and sends it. Null when it didn't record: `rec.error` says why. */
export async function recordAndSend(rec: Recorder, meId: string): Promise<Sent | "short" | null> {
  const id = newId();
  const noteOf = (audioBlob: Blob, durationSec: number): UnsentRecording => ({
    id, meId, memberId: meId, audioBlob, filename: "voice-note.webm", sourceLabel: "mic", durationSec,
  });
  // What she has said so far is on the phone too, or a page that closes while she talks would lose it
  const talking = startTalking(id);
  let parts = 0;
  let storing = false; // a slow phone skips one
  const clip = await recordClip(rec, async (soFar, seconds) => {
    if (storing) return;
    storing = true;
    parts++;
    await store([{ id, meId, kind: "note", note: noteOf(soFar, seconds), talking: talking.now() }]);
    storing = false;
  });
  if (!clip || clip.brief) {
    if (parts) dropNote(id);
    talking.over();
    return clip || rec.state === "stopped" ? "short" : null;
  }
  // If the end can't be stored, no other tab may send the part that is: this page still has all of it
  keepNote(noteOf(clip.blob, clip.seconds)).then(() => onlyHere(id) || talking.over());
  return sendWaiting(meId);
}
