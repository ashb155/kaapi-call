import { readAudioDuration } from "./audio";
import { sendForm } from "./drafts";
import { redraw, store, type KeptRow } from "./phone-store";
import { MAX_UPLOAD_BYTES, TOO_BIG, type SupportedLang, type VoiceNote } from "./types";

// Every voice note the server hasn't confirmed, from the moment it is recorded. It lives here and not in a
// screen, so whatever closes, is reopened or is reloaded, there is one of each and one send of it at a time.
// Its id is made on the phone and the server saves an id once.

/** Something recorded that the server hasn't confirmed. */
export interface UnsentRecording {
  readonly id: string; // from newId
  readonly meId: string; // whose link was open when it was made
  readonly memberId: string; // who is speaking. "" when nobody has said yet.
  readonly audioBlob: Blob;
  readonly filename: string;
  readonly sourceLabel: "mic" | "whatsapp";
  readonly durationSec: number; // 0 when unknown
  readonly text?: string; // words typed with it
  readonly language?: SupportedLang | "unknown";
}

let notes: UnsentRecording[] = [];
const sending = new Set<string>();

/** Mine only. */
export const waitingNotes = (meId: string) => notes.filter((n) => n.meId === meId);
export const othersNotes = (meId: string) => notes.some((n) => n.meId !== meId);
export const hasNotes = () => notes.length > 0;
export const isSending = (id: string) => sending.has(id);
export const tooBig = (note: UnsentRecording) => note.audioBlob.size > MAX_UPLOAD_BYTES;

/** On screen at once, and in this phone's storage when the promise settles. The same id replaces what was there. */
export function keepNote(note: UnsentRecording): Promise<void> {
  notes = notes.some((n) => n.id === note.id) ? notes.map((n) => (n.id === note.id ? note : n)) : [...notes, note];
  redraw();
  return store([{ id: note.id, meId: note.meId, kind: "note", note }]);
}

/** The server has it, or its owner removed it. */
export function dropNote(id: string): void {
  notes = notes.filter((n) => n.id !== id);
  store([], [id]);
  redraw();
}

export function restoreNotes(rows: KeptRow[]): void {
  for (const row of rows) if (row.kind === "note" && !notes.some((n) => n.id === row.id)) notes = [...notes, row.note];
  redraw();
}

/**
 * An answer can be lost after the note was saved. Then it turns up in the family's notes by itself.
 * True if that happened to one that isn't being sent now, so nobody has been told.
 */
export function settleNotes(saved: VoiceNote[]): boolean {
  const ids = new Set(saved.map((n) => n.id));
  const found = notes.filter((n) => ids.has(n.id));
  found.forEach((n) => dropNote(n.id));
  return found.some((n) => !isSending(n.id));
}

export interface NoteAnswer {
  note: VoiceNote;
  notes: VoiceNote[];
}

/** Sends a note once, with or without a recording. sendNote is the one for a recording. */
export async function postNote(note: Omit<UnsentRecording, "audioBlob"> & { audioBlob?: Blob }): Promise<NoteAnswer> {
  const form = new FormData();
  form.append("id", note.id);
  if (note.audioBlob) form.append("file", note.audioBlob, note.filename);
  form.append("memberId", note.memberId);
  form.append("demoText", note.text ?? "");
  form.append("language", note.language ?? "unknown");
  form.append("durationSec", String(note.durationSec || (note.audioBlob ? await readAudioDuration(note.audioBlob) : 0)));
  form.append("sourceLabel", note.sourceLabel);
  return sendForm(note.meId, "/api/voice-note", form, note.audioBlob);
}

/**
 * Stores the recording, sends it, and lets go of it only when the server says it has it.
 * Null when there is nothing to say: it is being sent already, or it turned up while we waited.
 */
export async function sendNote(note: UnsentRecording): Promise<NoteAnswer | null> {
  if (sending.has(note.id)) return null;
  sending.add(note.id);
  try {
    await keepNote(note);
    if (tooBig(note)) throw new Error(TOO_BIG);
    const answer = await postNote(note);
    dropNote(note.id);
    return answer;
  } catch (err) {
    if (!notes.some((n) => n.id === note.id)) return null;
    throw err;
  } finally {
    sending.delete(note.id);
    redraw();
  }
}
