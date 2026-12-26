import { useEffect, useState } from "react";
import { fetchAs, newId, whyFailed } from "./drafts";
import type { CallLogEntry, CallReminder } from "./types";

// What someone has said about one call and the server hasn't confirmed. It lives here and not in the form,
// so one save at a time holds for a call however often its form is closed, reopened or on another tab.
// Save moves what is in the form into `items`, which never change again: each is sent with its own id, which
// the server saves once, and a good answer lets go of that one and nothing else. Kept until the page is reloaded.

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
  items: Item[]; // Save was tapped
  saving: boolean;
  problem: string | null;
  refused: "no_call" | "no_member" | null; // the server's word that the call was undone, or the person removed
}

type OnData = (data: { callLogs: CallLogEntry[]; reminders: CallReminder[] }) => void;

const boxes = new Map<string, RecapBox>();
const screens = new Set<() => void>();
const keyOf = (meId: string, callId: string) => `${meId}:${callId}`;

/** Changes a box, making or removing it as needed, and redraws what shows it. */
function change(meId: string, call: CallLogEntry, how: (box: RecapBox) => void): RecapBox {
  const key = keyOf(meId, call.id);
  const box = boxes.get(key) ?? { meId, call, text: "", audio: null, items: [], saving: false, problem: null, refused: null };
  how(box);
  if (box.text || box.audio || box.items.length || box.saving) boxes.set(key, box);
  else boxes.delete(key);
  screens.forEach((redraw) => redraw());
  return box;
}

export const boxOf = (meId: string, callId: string) => boxes.get(keyOf(meId, callId));

/** Redraws the component when anything in here changes. */
export function useRecapBoxes(): void {
  const [, set] = useState(0);
  useEffect(() => {
    const redraw = () => set((n) => n + 1);
    redraw(); // for a change between drawing and now
    screens.add(redraw);
    return () => {
      screens.delete(redraw);
    };
  }, []);
}

const hasSomething = (box: RecapBox) => Boolean(box.text.trim() || box.audio || box.items.length);

/** Mine that aren't saved yet. */
export const waitingBoxes = (meId: string) => [...boxes.values()].filter((b) => b.meId === meId && hasSomething(b));

export const othersWaiting = (meId: string) => [...boxes.values()].some((b) => b.meId !== meId && hasSomething(b));

export const hasRecording = () => [...boxes.values()].some((b) => b.audio || b.items.some((i) => i.audio));

export function writeWords(meId: string, call: CallLogEntry, text: string): void {
  change(meId, call, (box) => {
    box.text = text;
  });
}

/** One that is in the form already is never replaced: it goes with the next save too. */
export function keepRecording(meId: string, call: CallLogEntry, audio: Blob): void {
  change(meId, call, (box) => {
    if (box.audio) box.items.push({ id: newId(), text: "", audio: box.audio });
    box.audio = audio;
  });
}

export function removeRecording(meId: string, call: CallLogEntry): void {
  change(meId, call, (box) => {
    box.audio = null;
  });
}

/**
 * An answer can be lost after the recap was saved. Then it turns up in the family's calls by itself.
 * And once a new call with them is there, nobody is told to tap We spoke any more.
 */
export function settleRecaps(callLogs: CallLogEntry[]): void {
  const saved = new Set(callLogs.flatMap((c) => c.recaps.map((r) => r.id)));
  for (const { meId, call, items, refused } of [...boxes.values()]) {
    const spokeAgain =
      refused === "no_call" &&
      callLogs.some((c) => c.id !== call.id && c.callerId === meId && c.memberId === call.memberId && c.outcome === "spoke");
    if (!spokeAgain && !items.some((i) => saved.has(i.id))) continue;
    change(meId, call, (box) => {
      box.items = box.items.filter((i) => !saved.has(i.id));
      box.problem = null;
    });
  }
}

/** Long enough for a slow phone to send it. After that, trying again is better than waiting. */
const patience = (audio: Blob | null) => 60_000 + (audio?.size ?? 0) / 50;

async function send(meId: string, call: CallLogEntry, item: Item) {
  const form = new FormData();
  form.append("memberId", call.memberId);
  form.append("callId", call.id);
  form.append("id", item.id);
  if (item.text) form.append("text", item.text);
  if (item.audio) form.append("file", item.audio, "recap.webm");
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), patience(item.audio));
  try {
    const res = await fetchAs(meId, "/api/calls/recap", { method: "POST", body: form, signal: stop.signal });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || "Couldn't save. Please try again."), { code: data.code });
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** Saves what is in the form and anything that didn't arrive before. Does nothing while a save is under way. */
export async function saveRecap(meId: string, call: CallLogEntry, onData: OnData): Promise<void> {
  if (boxOf(meId, call.id)?.saving) return;
  const box = change(meId, call, (box) => {
    const text = box.text.trim();
    if (text || box.audio) box.items.push({ id: newId(), text, audio: box.audio });
    box.text = "";
    box.audio = null;
    box.problem = null;
    box.saving = box.items.length > 0;
  });
  for (let item; (item = box.items[0]); ) {
    try {
      const data = await send(meId, call, item);
      change(meId, call, () => {
        box.items = box.items.filter((i) => i !== item);
        box.refused = null;
      });
      onData(data);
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
