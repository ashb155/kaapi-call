import { hasWords, newId, sendForm, whyFailed } from "./drafts";
import { isOver, redraw, store, type KeptRow } from "./phone-store";
import type { CallLogEntry, CallReminder } from "./types";

// What someone has said about one call and the server hasn't confirmed. It lives here and not in the form,
// so one save at a time holds for a call however often its form is closed, reopened or on another tab.
// Save moves what is in the form into `items`, which never change again: each is sent with its own id, which
// the server saves once, and a good answer lets go of that one and nothing else.
// Everything is in this phone's storage too. After a reload a recording comes back as an item, because the
// same one may be open in another tab: whichever sends it, it has one id.

interface Item {
  readonly id: string;
  readonly text: string;
  readonly audio: Blob | null;
}

export interface RecapBox {
  readonly meId: string; // whose link was open when it was made
  readonly call: CallLogEntry;
  text: string; // still in the form
  audio: Blob | null; // the same
  audioId: string; // its id, also once it is saved
  items: Item[]; // Save was tapped, or the page was reloaded
  saving: boolean;
  problem: string | null;
  refused: "no_call" | "no_member" | null; // the server's word that the call was undone, or the person removed
}

type Data = { callLogs: CallLogEntry[]; reminders: CallReminder[] };
/** `older` is the call it was saved with, when that is an earlier one than it was made for. */
type OnData = (data: Data, older?: CallLogEntry) => void;

export const savedWith = (call: CallLogEntry) =>
  `Saved with your call on ${new Date(call.calledAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.`;

const boxes = new Map<string, RecapBox>();
const keyOf = (meId: string, callId: string) => `${meId}:${callId}`;

/** Changes a box, making or removing it as needed, and redraws what shows it. */
function change(meId: string, call: CallLogEntry, how: (box: RecapBox) => void): RecapBox {
  const key = keyOf(meId, call.id);
  const box =
    boxes.get(key) ??
    { meId, call, text: "", audio: null, audioId: "", items: [], saving: false, problem: null, refused: null };
  how(box);
  if (box.text || box.audio || box.items.length || box.saving) boxes.set(key, box);
  else boxes.delete(key);
  redraw();
  return box;
}

const wordsId = (box: RecapBox) => `words:${keyOf(box.meId, box.call.id)}`;
const rowOf = ({ meId, call }: RecapBox, item: Item): KeptRow => ({ ...item, meId, call, kind: "recap" });

export const boxOf = (meId: string, callId: string) => boxes.get(keyOf(meId, callId));

const hasSomething = (box: RecapBox) => Boolean(box.text.trim() || box.audio || box.items.length);

/** Mine that aren't saved yet. */
export const waitingBoxes = (meId: string) => [...boxes.values()].filter((b) => b.meId === meId && hasSomething(b));

export const othersWaiting = (meId: string) => [...boxes.values()].some((b) => b.meId !== meId && hasSomething(b));

export const hasRecording = () => [...boxes.values()].some((b) => b.audio || b.items.some((i) => i.audio));

const formOf = (box: RecapBox): Item => ({ id: box.audioId || "form", text: box.text.trim(), audio: box.audio });

/** Everything in a box, what is still in the form last. */
export const unsavedIn = (box: RecapBox): Item[] => [...box.items, formOf(box)].filter((i) => i.text || i.audio);

export function writeWords(meId: string, call: CallLogEntry, text: string): void {
  const box = change(meId, call, (box) => {
    box.text = text;
  });
  unwritten.set(keyOf(meId, call.id), box);
  clearTimeout(pause);
  if (text) pause = setTimeout(flushWords, 500);
  else flushWords();
}

// Boxes whose words changed since they were stored. A phone's storage can be slow, so not on every key.
const unwritten = new Map<string, RecapBox>();
let pause: ReturnType<typeof setTimeout>;

/** Stores typed words now, because the page may be about to go. */
export function flushWords(): void {
  clearTimeout(pause);
  for (const [key, box] of unwritten) {
    const { meId, call } = box;
    const text = boxes.get(key)?.text; // as it is now: they may have been saved or removed since
    if (text) store([{ id: wordsId(box), kind: "words", meId, call, text }]);
    else store([], [wordsId(box)]);
  }
  unwritten.clear();
}

/** One that is in the form already is never replaced: it goes with the next save too. */
export function keepRecording(meId: string, call: CallLogEntry, audio: Blob): void {
  if (isOver(meId)) return; // a microphone that finished late
  const box = change(meId, call, (box) => {
    if (box.audio) box.items.push({ id: box.audioId, text: "", audio: box.audio });
    box.audio = audio;
    box.audioId = newId();
  });
  store([rowOf(box, { id: box.audioId, text: "", audio })]);
}

/** Its owner doesn't want it: one of `unsavedIn`. */
export function removeUnsaved(meId: string, call: CallLogEntry, id: string): void {
  const box = change(meId, call, (box) => {
    if (box.items.some((i) => i.id === id)) box.items = box.items.filter((i) => i.id !== id);
    else {
      box.text = "";
      box.audio = null;
      box.audioId = "";
    }
  });
  store([], box.text ? [id] : [id, wordsId(box)]);
}

/** Only the recording in the form. The words beside it stay. */
export function removeRecording(meId: string, call: CallLogEntry): void {
  const { audioId } = boxOf(meId, call.id)!;
  change(meId, call, (box) => {
    box.audio = null;
    box.audioId = "";
  });
  store([], [audioId]);
}

/** Their sample is over. */
export function forgetRecaps(meId: string): void {
  for (const [key, box] of boxes) {
    if (box.meId !== meId) continue;
    boxes.delete(key);
    store([], [wordsId(box), box.audioId, ...box.items.map((i) => i.id)].filter(Boolean));
  }
  redraw();
}

export function restoreRecaps(rows: KeptRow[]): void {
  for (const row of rows) {
    if (row.kind !== "recap" && row.kind !== "words") continue;
    change(row.meId, row.call, (box) => {
      if (row.kind === "words") box.text ||= row.text;
      else if (row.id !== box.audioId && !box.items.some((i) => i.id === row.id)) {
        box.items.push({ id: row.id, text: row.text, audio: row.audio });
      }
    });
  }
}

/**
 * The server has this item. If another tab sent its recording before words were typed beside it, the words
 * aren't there: they stay, as an item of their own.
 */
function letGo(box: RecapBox, item: Item, callLogs: CallLogEntry[]): CallLogEntry | undefined {
  const joined = callLogs.find((c) => c.recaps.some((r) => r.id === item.id));
  const saved = joined?.recaps.find((r) => r.id === item.id);
  const missing = item.audio !== null && saved !== undefined && !hasWords(saved.text, item.text);
  const words = missing ? [{ id: newId(), text: item.text, audio: null }] : [];
  box.items = [...box.items.filter((i) => i.id !== item.id), ...words];
  store(words.map((w) => rowOf(box, w)), [item.id]);
  return joined && joined.id !== box.call.id && joined.calledAt < box.call.calledAt ? joined : undefined;
}

/**
 * An answer can be lost after the recap was saved. Then it turns up in the family's calls by itself.
 * And once a new call with them is there, nobody is told to tap We spoke any more.
 * Returns the older call that one of this person's was saved with, if any. Everybody's are let go.
 */
export function settleRecaps(callLogs: CallLogEntry[], mine: string): CallLogEntry | undefined {
  const saved = new Set(callLogs.flatMap((c) => c.recaps.map((r) => r.id)));
  let older: CallLogEntry | undefined;
  for (const { meId, call, items, audioId, refused } of [...boxes.values()]) {
    const spokeAgain =
      refused === "no_call" &&
      callLogs.some((c) => c.id !== call.id && c.callerId === meId && c.memberId === call.memberId && c.outcome === "spoke");
    const formSaved = audioId !== "" && saved.has(audioId); // sent from another tab
    if (!spokeAgain && !formSaved && !items.some((i) => saved.has(i.id))) continue;
    change(meId, call, (box) => {
      for (const item of items) {
        const joined = saved.has(item.id) && letGo(box, item, callLogs);
        if (joined && meId === mine) older = joined;
      }
      if (formSaved) {
        store([], [audioId]);
        box.audio = null;
        box.audioId = "";
      }
      box.problem = null;
    });
  }
  return older;
}

async function send(meId: string, call: CallLogEntry, item: Item): Promise<Data> {
  const form = new FormData();
  form.append("memberId", call.memberId);
  form.append("callId", call.id);
  form.append("id", item.id);
  if (item.text) form.append("text", item.text);
  if (item.audio) form.append("file", item.audio, "recap.webm");
  const answer = await sendForm(meId, "/api/calls/recap", form, item.audio);
  const id: unknown = answer?.recap?.id; // as in note-box.ts
  if (typeof id !== "string" || !id || !Array.isArray(answer.callLogs)) throw new Error("That wasn't saved. Please try again.");
  return answer;
}

/** Saves what is in the form and anything that didn't arrive before. Does nothing while a save is under way. */
export async function saveRecap(meId: string, call: CallLogEntry, onData: OnData): Promise<void> {
  if (boxOf(meId, call.id)?.saving) return;
  const box = change(meId, call, (box) => {
    const text = box.text.trim();
    if (text || box.audio) box.items.push({ id: box.audioId || newId(), text, audio: box.audio });
    box.text = "";
    box.audio = null;
    box.audioId = "";
    box.problem = null;
    box.saving = box.items.length > 0;
  });
  if (box.saving) await store(box.items.map((item) => rowOf(box, item)), [wordsId(box)]);
  for (let item; (item = box.items[0]); ) {
    try {
      const data = await send(meId, call, item);
      let older: CallLogEntry | undefined;
      change(meId, call, () => {
        older = letGo(box, item, data.callLogs);
        box.refused = null;
      });
      onData(data, older);
    } catch (err) {
      if (!box.items.includes(item)) continue; // it turned up while we waited
      box.problem = whyFailed(err, "Couldn't save.");
      const { code } = err as { code?: unknown };
      if (code === "no_call" || code === "no_member") box.refused = code;
      break;
    }
  }
  change(meId, call, () => {
    box.saving = false;
  });
}
