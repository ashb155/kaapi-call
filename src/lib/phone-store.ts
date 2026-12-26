import { useEffect, useState } from "react";
import type { UnsentRecording } from "./note-box";
import type { UnsentStory } from "./story-box";
import type { CallLogEntry } from "./types";

// Keeps what someone recorded and the server hasn't confirmed on this phone, so a reload doesn't lose it.
// note-box.ts, story-box.ts and recap-box.ts hold what is on screen; this only stores and loads it. Each row belongs to
// one person's id, and only that person's rows are ever shown.

/** On a note that is only what was recorded so far: when that began, and whether a lock says that it still runs. */
export interface Talking {
  readonly since: number;
  readonly locked: boolean;
}

/** `sampleAt`: when a sample's visitor left it. Without it a row is a real family's, or from before there was a mark. */
export type KeptRow = { id: string; meId: string; sampleAt?: number } & (
  | { kind: "note"; note: UnsentRecording; talking?: Talking }
  | { kind: "story"; story: UnsentStory }
  | { kind: "recap"; call: CallLogEntry; text: string; audio: Blob | null }
  | { kind: "words"; call: CallLogEntry; text: string } // typed for a call, not saved yet
);

const STORE = "kept";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const asked = indexedDB.open("kaapi-unsent", 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("meId", "meId");
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
  });
}

// A new connection each time, because Safari can drop one that has been open for a while
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const all = db.transaction(STORE, mode);
      const asked = work(all.objectStore(STORE));
      all.oncomplete = () => resolve(asked?.result);
      all.onabort = () => reject(all.error);
    });
  } finally {
    db.close();
  }
}

const PATIENCE = 8000; // a phone that never answers must not stop the recording from being sent
let silent = false; // it didn't answer once, so nobody waits for it again on this page

let last: Promise<unknown> = Promise.resolve();
/** One after the other, so a slow write can't bring back something that was removed after it. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(() => {
    if (silent) throw new Error("too slow");
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        silent = true;
        reject(new Error("too slow"));
      }, PATIENCE);
    });
    return Promise.race([work(), late]).finally(() => clearTimeout(timer));
  });
  last = mine.catch(() => {});
  return mine;
}

// Bytes, not a Blob: Safari can refuse a Blob in a private window
const pack = async (audio: Blob | null) => audio && { bytes: await audio.arrayBuffer(), type: audio.type };
const unpack = (audio: { bytes: ArrayBuffer; type: string } | null) => audio && new Blob([audio.bytes], { type: audio.type });

const refused = new Set<string>();
const unstored = new Set<string>(); // recordings that closing the page would lose
const gone = new Set<string>(); // sent or removed on this page

// The page can close before a deletion is done, so its id is also written down at once, for the next page
const GONE = "kaapi-gone";
function goneBefore(): string[] {
  try {
    return JSON.parse(localStorage.getItem(GONE) ?? "[]");
  } catch {
    return [];
  }
}
function writeGone(add: string[], done: string[]) {
  const before = goneBefore();
  if (!add.length && !done.some((id) => before.includes(id))) return;
  try {
    localStorage.setItem(GONE, JSON.stringify([...before, ...add].filter((id) => !done.includes(id))));
  } catch {
    // Off or full. Then only this page knows.
  }
}

/** True when the phone couldn't store it, so it lasts only until the page closes. */
export const onlyHere = (id: string) => refused.has(id);

/** The microphones that are recording, or finishing. */
export const recordingNow = new Set<object>();
/** Whether closing the page now would lose a recording. */
export const wouldLose = () => recordingNow.size > 0 || unstored.size > 0;

const LONGEST = 150_000; // a recording of 2 minutes has ended and is stored whole by then
const lockOf = (id: string) => `kaapi-talking-${id}`;

/**
 * For keeping parts of a recording while it runs. No page may send one before `over` is called or this page is
 * gone: the server saves an id once, so the rest would be lost. The browser lets go of a lock when its page goes.
 */
export function startTalking(id: string) {
  const since = Date.now();
  let locked = false;
  let over!: () => void;
  const until = new Promise<void>((done) => (over = done));
  navigator.locks?.request(lockOf(id), () => ((locked = true), until)).catch(() => {});
  return { now: (): Talking => ({ since, locked }), over };
}

async function stillRuns(id: string, { since, locked }: Talking): Promise<boolean> {
  if (locked && navigator.locks) {
    return navigator.locks.request(lockOf(id), { ifAvailable: true }, (lock) => lock === null).catch(() => true);
  }
  return Math.abs(Date.now() - since) < LONGEST; // no locks on this phone, so only time can tell
}

const samples = new Set<string>(); // the server said these are visitors of a sample
const ended = new Set<string>(); // and that these ones' sample is over
export const markSample = (meId: string) => void samples.add(meId);
export const isOver = (meId: string) => ended.has(meId);
/** Every sample this page has shown is over, except the one of `open`. */
export function endSamples(open: string | null): string[] {
  for (const meId of samples) if (meId !== open) ended.add(meId);
  return [...ended];
}

/** Removes the rows marked as a sample's that `goes` picks. sample-leftovers.ts says when. */
export async function dropSampleRows(goes: (row: { meId: string; sampleAt: number }) => boolean): Promise<void> {
  // After the writes under way, but without their time limit: on a slow phone this must not stop them later
  const rows = ((await last.then(() => run("readonly", (kept) => kept.getAll())).catch(() => [])) ?? []) as KeptRow[];
  const drop = rows.filter((row) => row.sampleAt !== undefined && goes({ meId: row.meId, sampleAt: row.sampleAt }));
  await store([], drop.map((row) => row.id));
}

/** Stores and deletes in one go. Never throws: ask `onlyHere` how it went. */
export async function store(rows: KeptRow[], drop: string[] = []): Promise<void> {
  rows = rows
    .filter((row) => !ended.has(row.meId))
    .map((row) => (samples.has(row.meId) ? { ...row, sampleAt: Date.now() } : row));
  for (const row of rows) {
    gone.delete(row.id);
    if (row.kind === "note" || row.kind === "story" || (row.kind === "recap" && row.audio)) unstored.add(row.id);
  }
  for (const id of drop) {
    gone.add(id);
    unstored.delete(id);
  }
  writeGone(drop, rows.map((row) => row.id));
  if (!rows.length && !drop.length) return;
  try {
    await inTurn(async () => {
      const packed = await Promise.all(
        rows.map(async (row) =>
          row.kind === "note"
            ? { ...row, note: { ...row.note, audioBlob: await pack(row.note.audioBlob) } }
            : row.kind === "story"
              ? { ...row, story: { ...row.story, audioBlob: await pack(row.story.audioBlob) } }
              : row.kind === "recap"
              ? { ...row, audio: await pack(row.audio) }
              : row
        )
      );
      await run("readwrite", (kept) => {
        packed.forEach((row) => gone.has(row.id) || kept.put(row)); // reading its bytes can take a while
        drop.forEach((id) => kept.delete(id));
      });
    });
    for (const { id } of rows) {
      refused.delete(id);
      unstored.delete(id);
    }
    writeGone([], drop);
  } catch {
    rows.forEach((row) => refused.add(row.id));
  }
  redraw();
}

/**
 * What this person left unsent. Nobody else's is read. A recording that still runs, maybe in another tab, is left
 * out, and `later` is called to say that it is worth looking again.
 */
export async function load(meId: string, later?: () => void): Promise<KeptRow[]> {
  const read = async () =>
    ((await inTurn(() => run("readonly", (kept) => kept.index("meId").getAll(meId))).catch(() => [])) ?? []) as any[];
  let rows = await read();
  const parts = rows.filter((row) => row.talking);
  if (parts.length) {
    const runs = await Promise.all(parts.map((row) => stillRuns(row.id, row.talking)));
    // Read again: one that just ended is whole by now
    rows = (await read()).filter((row) => !row.talking || parts.some((part, i) => part.id === row.id && !runs[i]));
    if (runs.includes(true)) later?.();
  }
  const left = goneBefore().filter((id) => rows.some((row) => row.id === id));
  if (left.length) store([], left);
  return rows
    .filter((row) => !gone.has(row.id))
    .map((row) =>
      row.kind === "note"
        ? { ...row, note: { ...row.note, audioBlob: unpack(row.note.audioBlob) } }
        : row.kind === "story"
          ? { ...row, story: { ...row.story, audioBlob: unpack(row.story.audioBlob) } }
          : row.kind === "recap"
          ? { ...row, audio: unpack(row.audio) }
          : row
    );
}

const screens = new Set<() => void>();
export const redraw = () => screens.forEach((draw) => draw());

/** Redraws the component when anything unsent changes. */
export function useUnsent(): void {
  const [, set] = useState(0);
  useEffect(() => {
    const draw = () => set((n) => n + 1);
    draw(); // for a change between drawing and now
    screens.add(draw);
    return () => {
      screens.delete(draw);
    };
  }, []);
}
