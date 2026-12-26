import { readAudioDuration } from "./audio";
import { draftOf, hasWords, newId, saveDraft, sendForm } from "./drafts";
import { isOver, redraw, store, type KeptRow } from "./phone-store";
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
  if (isOver(note.meId)) return Promise.resolve(); // a microphone that finished late
  notes = notes.some((n) => n.id === note.id) ? notes.map((n) => (n.id === note.id ? note : n)) : [...notes, note];
  redraw();
  return store([{ id: note.id, meId: note.meId, kind: "note", note }]);
}

/** Its owner removed it, or the server has it. */
export function dropNote(id: string): void {
  notes = notes.filter((n) => n.id !== id);
  store([], [id]);
  redraw();
}

/** Their sample is over. */
export function forgetNotes(meId: string): void {
  for (const note of waitingNotes(meId)) dropNote(note.id);
  for (const [key, words] of typed) if (words.meId === meId) typed.delete(key);
}

export function restoreNotes(rows: KeptRow[]): void {
  for (const row of rows) if (row.kind === "note" && !notes.some((n) => n.id === row.id)) notes = [...notes, row.note];
  redraw();
}

/** Clears what is typed in a box if it is still these words, because they are saved now. */
function clearWords(meId: string, field: string, text: string): boolean {
  if (draftOf(meId, field).trim() !== text) return false;
  saveDraft(meId, field, "");
  return true;
}

/** The server has it. The words that went with it leave the sheet, wherever it was sent from. */
function letGo(note: UnsentRecording, saved: VoiceNote): void {
  if (!notes.some((n) => n.id === note.id)) return;
  const { meId, text } = note;
  if (text && hasWords(saved.originalTranscript, text)) clearWords(meId, "drop", text);
  else if (text && draftOf(meId, "drop").trim() !== text) {
    // An earlier try saved the recording before these were typed, so they go back into the sheet
    saveDraft(meId, "drop", [text, draftOf(meId, "drop")].filter(Boolean).join("\n"));
  }
  dropNote(note.id);
}

/** Typed words with no recording, once Send was tapped. The same ones keep their id until they are saved. */
interface SentWords {
  readonly id: string;
  readonly meId: string;
  readonly field: string; // the draft they are in
  readonly text: string;
}
const typed = new Map<string, SentWords>();

/** The server has them. True if they were still in their box. */
function wordsSaved({ id, meId, field, text }: SentWords): boolean {
  if (typed.get(`${meId}:${field}`)?.id !== id) return false;
  typed.delete(`${meId}:${field}`);
  return clearWords(meId, field, text);
}

/**
 * An answer can be lost after a note was saved. Then it turns up in the family's notes by itself.
 * Returns what to tell this person: nothing if it was somebody else's, or is being sent now.
 */
export function settleNotes(saved: VoiceNote[], meId: string): string | undefined {
  const there = new Map(saved.map((n) => [n.id, n]));
  const quiet = (n: { id: string; meId: string }) => n.meId !== meId || isSending(n.id);
  let news: string | undefined;
  for (const words of typed.values()) {
    if (there.has(words.id) && wordsSaved(words) && !quiet(words)) news = "Your message was sent.";
  }
  for (const note of notes) {
    const found = there.get(note.id);
    if (!found) continue;
    letGo(note, found);
    if (!quiet(note)) news = "Your recording was sent.";
  }
  if (news) redraw();
  return news;
}

export interface NoteAnswer {
  note: VoiceNote;
  notes: VoiceNote[];
}

async function postNote(note: Omit<UnsentRecording, "audioBlob"> & { audioBlob?: Blob }): Promise<NoteAnswer> {
  const form = new FormData();
  form.append("id", note.id);
  if (note.audioBlob) form.append("file", note.audioBlob, note.filename);
  form.append("memberId", note.memberId);
  form.append("demoText", note.text ?? "");
  form.append("language", note.language ?? "unknown");
  form.append("durationSec", String(note.durationSec || (note.audioBlob ? await readAudioDuration(note.audioBlob) : 0)));
  form.append("sourceLabel", note.sourceLabel);
  const answer = await sendForm(note.meId, "/api/voice-note", form, note.audioBlob);
  // A Wi-Fi login page or a proxy can answer 200 too. Only a note in the answer says that it was saved.
  const id: unknown = answer?.note?.id;
  if (typeof id !== "string" || !id) throw new Error("That wasn't saved. Please try again.");
  return answer;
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
    letGo(note, answer.note);
    return answer;
  } catch (err) {
    if (!notes.some((n) => n.id === note.id)) return null;
    throw err;
  } finally {
    sending.delete(note.id);
    redraw();
  }
}

/** Sends what is typed in `field`, with no recording. Null as in sendNote. */
export async function sendWords(
  meId: string,
  field: string,
  memberId: string,
  language: UnsentRecording["language"]
): Promise<NoteAnswer | null> {
  const text = draftOf(meId, field).trim();
  const key = `${meId}:${field}`;
  const before = typed.get(key);
  const words = before?.text === text ? before : { id: newId(), meId, field, text };
  if (sending.has(words.id)) return null;
  typed.set(key, words);
  sending.add(words.id);
  try {
    const answer = await postNote({ id: words.id, meId, memberId, language, text, filename: "", sourceLabel: "mic", durationSec: 0 });
    wordsSaved(words);
    return answer;
  } catch (err) {
    if (typed.get(key) !== words) return null;
    throw err;
  } finally {
    sending.delete(words.id);
    redraw();
  }
}
