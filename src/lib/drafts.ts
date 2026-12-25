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
  sendId?: string; // from sendId() below, if it was already sent once and the answer may have been lost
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

const sending = new Map<string, { id: string; text: string; audio: Blob | null }>();

/**
 * The id to send with something new. The server saves an id once, so sending the same words and recording
 * again after a lost reply adds nothing. Anything changed gets a new id, or the change would be dropped.
 * Call sentOk() once it is saved.
 */
export function sendId(meId: string, field: string, text: string, audio: Blob | null): string {
  const key = `${meId}:${field}`;
  const last = sending.get(key);
  if (last && last.text === text && last.audio === audio) return last.id;
  // Not randomUUID, which browsers only have on https
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  sending.set(key, { id, text, audio });
  return id;
}

export function sentOk(meId: string, field: string): void {
  sending.delete(`${meId}:${field}`);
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
