import { useEffect, useRef, useState } from "react";

// One phone can be used by two people: opening someone else's link makes it theirs. Everything typed or
// recorded but not sent stays with the person who made it. Typed words are kept until the page is reloaded.
// Recordings are in note-box.ts and recap-box.ts.

const drafts = new Map<string, string>();

export function draftOf(meId: string, field: string): string {
  return drafts.get(`${meId}:${field}`) ?? "";
}

export function saveDraft(meId: string, field: string, text: string): void {
  drafts.set(`${meId}:${field}`, text);
}

export function forgetDrafts(meId: string): void {
  for (const key of drafts.keys()) if (key.startsWith(`${meId}:`)) drafts.delete(key);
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

/** For something new. The server saves an id once, so it can be sent again after a lost answer. */
export const newId = () => // not randomUUID, which browsers only have on https
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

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

/** Did what was saved begin with these words? A form turns each new line into two characters on its way. */
export const hasWords = (saved: string, typed: string): boolean =>
  saved.replaceAll("\r", "").startsWith(typed.replaceAll("\r", ""));

const underWay = new Set<Promise<unknown>>();
/** Settles when everything that is being sent now has arrived or failed. */
export const sendsEnded = () => Promise.allSettled(underWay);

/** Posts a form as `fetchAs` does, and gives the answer or throws why there is none, with the server's code. */
export function sendForm(...args: Parameters<typeof post>) {
  const sending = post(...args);
  const done = () => void underWay.delete(sending);
  underWay.add(sending);
  sending.then(done, done);
  return sending;
}

async function post(meId: string, url: string, form: FormData, audio?: Blob | null) {
  const stop = new AbortController();
  // Long enough for a slow phone to send it. After that, trying again is better than waiting.
  const timer = setTimeout(() => stop.abort(), 60_000 + (audio?.size ?? 0) / 50);
  try {
    const res = await fetchAs(meId, url, { method: "POST", body: form, signal: stop.signal });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || "That wasn't saved. Please try again."), { code: data.code });
    return data;
  } finally {
    clearTimeout(timer);
  }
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
