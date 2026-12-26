import { useEffect, useState } from "react";
import type { UnsentRecording } from "./note-box";
import type { CallLogEntry } from "./types";

// Keeps what someone recorded and the server hasn't confirmed on this phone, so a reload doesn't lose it.
// note-box.ts and recap-box.ts hold what is on screen; this only stores and loads it. Each row belongs to
// one person's id, and only that person's rows are ever read.

export type KeptRow = { id: string; meId: string } & (
  | { kind: "note"; note: UnsentRecording }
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

let last: Promise<unknown> = Promise.resolve();
/** One after the other, so a slow write can't bring back something that was removed after it. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(() => {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("too slow")), PATIENCE)));
    return Promise.race([work(), late]).finally(() => clearTimeout(timer));
  });
  last = mine.catch(() => {});
  return mine;
}

// Bytes, not a Blob: Safari can refuse a Blob in a private window
const pack = async (audio: Blob | null) => audio && { bytes: await audio.arrayBuffer(), type: audio.type };
const unpack = (audio: { bytes: ArrayBuffer; type: string } | null) => audio && new Blob([audio.bytes], { type: audio.type });

const refused = new Set<string>();
const gone = new Set<string>(); // sent or removed on this page

/** True when the phone couldn't store it, so it lasts only until the page closes. */
export const onlyHere = (id: string) => refused.has(id);

/** Stores and deletes in one go. Never throws: ask `onlyHere` how it went. */
export async function store(rows: KeptRow[], drop: string[] = []): Promise<void> {
  drop.forEach((id) => gone.add(id));
  try {
    await inTurn(async () => {
      const packed = await Promise.all(
        rows.map(async (row) =>
          row.kind === "note"
            ? { ...row, note: { ...row.note, audioBlob: await pack(row.note.audioBlob) } }
            : row.kind === "recap"
              ? { ...row, audio: await pack(row.audio) }
              : row
        )
      );
      await run("readwrite", (kept) => {
        packed.forEach((row) => kept.put(row));
        drop.forEach((id) => kept.delete(id));
      });
    });
    rows.forEach((row) => refused.delete(row.id));
  } catch {
    rows.forEach((row) => refused.add(row.id));
  }
  redraw();
}

/** What this person left unsent. Nobody else's is read. */
export async function load(meId: string): Promise<KeptRow[]> {
  const rows = await inTurn(() => run("readonly", (kept) => kept.index("meId").getAll(meId))).catch(() => []);
  return ((rows ?? []) as any[])
    .filter((row) => !gone.has(row.id))
    .map((row) =>
      row.kind === "note"
        ? { ...row, note: { ...row.note, audioBlob: unpack(row.note.audioBlob) } }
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
