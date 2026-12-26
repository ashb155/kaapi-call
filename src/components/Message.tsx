"use client";

import React, { useEffect, useState } from "react";
import { onSay, say } from "@/lib/say";

/**
 * The one place for messages. Under the top bar, so it is on screen however far the page is scrolled and
 * never on Call or the tab bar, which sit at the bottom. Above the sheets, and taps go through it.
 * `heard` is for a page that already shows the same words: then it is only for a screen reader.
 */
export function Message({ heard = false }: { heard?: boolean }) {
  const [message, setMessage] = useState({ text: "", n: 0 });
  useEffect(() => {
    onSay((text) => setMessage(({ n }) => ({ text, n: n + 1 })));
    return () => onSay(() => {});
  }, []);
  useEffect(() => {
    if (!message.text) return;
    const timer = setTimeout(() => setMessage(({ n }) => ({ text: "", n })), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    // Always here and only its words change, or a screen reader may miss them
    <div role="status" className={heard ? "sr-only" : "pointer-events-none fixed inset-x-4 top-24 z-[55] mx-auto max-w-[400px]"}>
      {message.text && (
        <p
          key={message.n}
          className="rounded-xl border border-[#3B2E25] bg-[#241B15] px-4 py-3 text-center text-sm font-medium text-[#FAF5EC] shadow-md"
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

/**
 * Like useState for what went wrong, with how often something did. Give that number to `Problem` as its key:
 * then the same words are said again when another try fails, and not when the screen is only drawn again.
 */
export function useProblem(): [string | null, (text: string | null) => void, number] {
  const [{ text, tries }, set] = useState<{ text: string | null; tries: number }>({ text: null, tries: 0 });
  return [text, (now) => set((last) => ({ text: now, tries: last.tries + (now === null ? 0 : 1) })), tries];
}

/** What went wrong, beside the button it is about, and said in the one place too, because this may be off the screen. */
export function Problem({ children, className = "font-semibold text-[#8A3416]" }: { children: string; className?: string }) {
  useEffect(() => say(children), [children]);
  return <p className={`text-sm ${className}`}>{children}</p>;
}
