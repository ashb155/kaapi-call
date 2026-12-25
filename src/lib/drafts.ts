import { useEffect, useRef, useState } from "react";

// One phone can be used by two people: opening someone else's link makes it theirs. Everything typed or
// recorded but not sent stays with the person who made it. Kept until the page is reloaded.

/** Something recorded that the server hasn't confirmed. */
export interface UnsentRecording {
  meId: string; // whose link was open when it was made
  memberId: string; // who is speaking, or who was called for a recap. "" when nobody has said yet.
  audioBlob: Blob;
  filename: string;
  sourceLabel: "mic" | "whatsapp";
  durationSec: number;
  text?: string; // words typed with it
  recap?: boolean; // about a call, not a voice note
  sendId?: string; // the server saves an id once, so it can be sent again after a lost answer
}

export function canSend(recording: UnsentRecording, meId: string): boolean {
  return recording.meId === meId;
}

/**
 * Holds the audio in a sheet that can close while it is being sent. If the sheet has gone and the audio
 * wasn't sent, `keep` gets it once, whichever of the two happened last. This can't read React state: a
 * refusal and another person's family can arrive together, before React has drawn either.
 */
export function holdAudio<T>(keep: (audio: T) => void) {
  let held: T | null = null;
  let sending = false;
  let gone = false;
  const settle = () => {
    if (!gone || sending || held === null) return;
    const audio = held;
    held = null;
    keep(audio);
  };
  return {
    enter() {
      gone = false;
    },
    leave() {
      gone = true;
      settle();
    },
    /** Also takes a recording that finishes after the sheet has gone. One already here is kept, never replaced; null removes it. */
    put(audio: T | null) {
      if (audio !== null && held !== null && held !== audio) keep(held);
      held = audio;
      settle();
    },
    sending() {
      sending = true;
    },
    sent(ok: boolean) {
      sending = false;
      if (ok) held = null;
      settle();
    },
  };
}

const drafts = new Map<string, string>();

export function draftOf(meId: string, field: string): string {
  return drafts.get(`${meId}:${field}`) ?? "";
}

export function saveDraft(meId: string, field: string, text: string): void {
  drafts.set(`${meId}:${field}`, text);
}

/** Like useState for typed words, but another person never sees them and the owner gets them back. */
export function useDraft(meId: string, field: string): [string, (text: string) => void] {
  const [, redraw] = useState(0);
  return [
    draftOf(meId, field),
    (text) => {
      saveDraft(meId, field, text);
      redraw((n) => n + 1);
    },
  ];
}

/** True once the component has left the page. For stopping a microphone, and sound that arrives late. */
export function useGone() {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return gone;
}

interface Said {
  text: string;
  audio: Blob | null;
}
type Sent = Said & { id: string };
const sending = new Map<string, Sent>();

// Not randomUUID, which browsers only have on https
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The id to send with something new. The server saves an id once, so sending the same words and recording
 * again after a lost reply adds nothing. Anything changed gets a new id, or the change would be dropped.
 * Call sentOk() once it is saved.
 */
export function sendId(meId: string, field: string, text: string, audio: Blob | null): string {
  const key = `${meId}:${field}`;
  const last = sending.get(key);
  if (last && last.text === text && last.audio === audio) return last.id;
  const id = newId();
  sending.set(key, { id, text, audio });
  return id;
}

export function sentOk(meId: string, field: string): void {
  sending.delete(`${meId}:${field}`);
}

/** What was sent last and may or may not be saved. Undefined once sentOk() says it is. */
export function lastSent(meId: string, field: string): Sent | undefined {
  return sending.get(`${meId}:${field}`);
}

/** `sent` turned out to be saved. What is in the form now that wasn't part of it, and still has to be sent. */
export function leftToSend(sent: Said, now: Said): Said {
  return {
    text: now.text === sent.text ? "" : now.text,
    audio: now.audio === sent.audio ? null : now.audio,
  };
}

/**
 * For a recording that leaves the form for the list in Group. If it was sent before, it keeps that id, so
 * the server saves it once. The words go with it only when the form closes and they can't have been saved
 * another way. Otherwise `text` is "" and they stay in the form.
 */
export function handOver(
  sent: Sent | undefined,
  audio: Blob,
  text: string,
  formOpen: boolean
): { sendId: string; text: string } {
  const same = sent?.audio === audio;
  const wordsGo = !formOpen && (!sent || (same && sent.text === text));
  return { sendId: same ? sent!.id : newId(), text: wordsGo ? text : "" };
}

/** What the recap route takes, from the form and from Group alike. */
export function recapForm(
  recap: Pick<UnsentRecording, "memberId" | "text" | "sendId" | "filename"> & { audioBlob: Blob | null; callId?: string }
): FormData {
  const form = new FormData();
  form.append("memberId", recap.memberId);
  if (recap.callId) form.append("callId", recap.callId);
  if (recap.sendId) form.append("id", recap.sendId);
  if (recap.text) form.append("text", recap.text);
  if (recap.audioBlob) form.append("file", recap.audioBlob, recap.filename);
  return form;
}

/** Runs one thing at a time and ignores the rest. Two quick taps can both arrive before a button is drawn as disabled. */
export function oneAtATime() {
  let busy = false;
  return async (fn: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  };
}

/** fetch that says whose page or draft this is. The server refuses if someone else's link is open by now. */
export function fetchAs(meId: string, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("x-kaapi-me", meId);
  return fetch(url, { ...init, headers });
}

/** Runs `fn` only while the page still belongs to the person who started it, so a late reply shows nobody else's family. */
export function onlyWhile<A extends unknown[]>(
  meId: string,
  current: () => string | null,
  fn: (...args: A) => void
): (...args: A) => void {
  return (...args) => {
    if (current() === meId) fn(...args);
  };
}

/** What to tell someone. Our own errors are thrown as Error; the browser's have other types and words like "Failed to fetch". */
export function whyFailed(err: unknown, what: string): string {
  return err instanceof Error && err.constructor === Error ? err.message : `${what} Check your connection.`;
}
