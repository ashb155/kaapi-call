"use client";

import React, { useEffect, useState } from "react";
import { next, onSay, say } from "@/lib/say";

/**
 * The one place for messages. Under the top bar, so it is on screen however far the page is scrolled and
 * never on Call or the tab bar, which sit at the bottom. Above the sheets, and taps go through it.
 */
export function Message() {
  const [message, setMessage] = useState({ text: "", n: 0 });
  useEffect(() => {
    onSay((text, isProblem) => setMessage((shown) => next(shown, text, isProblem)));
    return () => onSay(() => {});
  }, []);
  useEffect(() => {
    if (!message.text) return;
    const timer = setTimeout(() => setMessage(({ n }) => ({ text: "", n })), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    // Always here and only its words change, or a screen reader may miss them
    <div role="status" className="pointer-events-none fixed inset-x-4 top-24 z-[55] mx-auto max-w-[400px]">
      {message.text && (
        <p
          key={message.n}
          className="rounded-2xl bg-[#231A14] px-4 py-3 text-center text-sm font-medium text-[#FAF5EC] shadow-lg"
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

/** What went wrong, beside the button it is about, and said in the one place too, because this may be off the screen. */
export function Problem({ children, className = "font-semibold text-[#8A3416]" }: { children: string; className?: string }) {
  useEffect(() => say(children, true), [children]);
  return <p className={`text-sm ${className}`}>{children}</p>;
}
