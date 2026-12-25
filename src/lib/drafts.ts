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
}

export function canSend(recording: UnsentRecording, meId: string): boolean {
  return recording.meId === meId;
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
