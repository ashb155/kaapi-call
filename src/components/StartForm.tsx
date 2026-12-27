"use client";

import React, { useEffect, useRef, useState } from "react";
import { LANGUAGE_LIST } from "@/lib/languages";
import { forgetSamples } from "@/lib/sample-leftovers";
import { LinkBox } from "./LinkBox";

const FIELD =
  "mt-1 block min-h-12 w-full rounded-xl border border-[#6E5B4B] bg-[#FFFBF4] px-4 text-base outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#C2522D]";

const BUTTON =
  "min-h-12 w-full rounded-xl bg-[#C2522D] px-4 text-base font-semibold text-white outline-offset-2 hover:bg-[#9F3E1E] focus-visible:outline-2 focus-visible:outline-[#231A14] disabled:opacity-60";

/**
 * `signedIn`: this phone already opens a real family. `children` is the box that says which one.
 * `sampleFirst`: they came for the sample, so its button is at the top.
 * `openNow`: they already tapped Open demo. `mayStart`: false when only the password can start a real family.
 * `openedAs`: whose link this phone opens. `sampleOver`: it was a sample's, and that has ended.
 */
export function StartForm({
  signedIn,
  sampleFirst,
  openNow = false,
  mayStart = true,
  openedAs,
  sampleOver,
  children,
}: {
  signedIn: boolean;
  sampleFirst: boolean;
  openNow?: boolean;
  mayStart?: boolean;
  openedAs: string | null;
  sampleOver: boolean;
  children?: React.ReactNode;
}) {
  const [warned, setWarned] = useState(false);
  const [myLink, setMyLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opening = useRef(false); // React runs effects twice while developing

  useEffect(() => {
    forgetSamples(openedAs, sampleOver);
    if (openNow && !opening.current) open({ sample: true });
    opening.current = true;
  }, []);

  async function open(body: Record<string, unknown>) {
    if (signedIn && !warned) {
      setWarned(true);
      setError("This signs your family out of this phone. If you haven't saved your private link, you can't come back. Tap again to go on.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/families", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      if (d.link) setMyLink(window.location.origin + d.link);
      else window.location.replace("/");
    } catch (err) {
      setError((err instanceof Error && err.message) || "That didn't work. Please try again.");
      setBusy(false);
    }
  }

  if (myLink) {
    return (
      <section className="mt-8">
        <h2 className="text-xl font-semibold">Save your link</h2>
        <p className="mt-2 text-base">
          This private link is the only way back into your family if this phone signs out. Nobody can look it up
          for you, and it is shown only now. Save it somewhere safe, and don&apos;t share it: it opens the app as
          you.
        </p>
        <LinkBox url={myLink} label="Your private link" />
        <button type="button" onClick={() => window.location.replace("/")} className={`mt-6 ${BUTTON}`}>
          I&apos;ve saved it
        </button>
      </section>
    );
  }

  const problem = error && (
    <p role="alert" className="mt-3 text-base text-[#9F3E1E]">
      {error}
    </p>
  );
  const sample = (
    <section className="mt-8">
      <button
        type="button"
        disabled={busy}
        onClick={() => open({ sample: true })}
        className={
          sampleFirst
            ? BUTTON
            : "min-h-12 w-full rounded-xl border border-[#6E5B4B] px-4 text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#C2522D] disabled:opacity-60"
        }
      >
        See the sample
      </button>
      <p className="mt-2 text-sm text-[#6E5B4B]">
        A made-up family, just for you. Nobody else sees what you add, and it ends within 24 hours.
      </p>
      {sampleFirst && problem}
    </section>
  );

  return (
    <>
      {children}
      {sampleFirst && sample}
      {mayStart ? (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          open({
            ...Object.fromEntries(new FormData(e.currentTarget)),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
        }}
        className="mt-8 space-y-4"
      >
        <h2 className="text-xl font-semibold">Start your family</h2>
        <label className="block text-base font-semibold">
          Family name
          <input name="familyName" required maxLength={60} autoComplete="off" className={FIELD} />
        </label>
        <label className="block text-base font-semibold">
          Your name
          <input name="myName" required maxLength={60} autoComplete="given-name" className={FIELD} />
        </label>
        <label className="block text-base font-semibold">
          Your language
          <select name="language" required defaultValue="" className={FIELD}>
            <option value="" disabled>
              Choose one
            </option>
            {LANGUAGE_LIST.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeLabel}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={busy}
          className={BUTTON}
        >
          Start your family
        </button>
      </form>
      ) : (
        <p className="mt-8 text-base">
          Were you given the password?{" "}
          <a href="/unlock?next=/start" className="font-semibold text-[#9F3E1E] underline">
            Start your own family
          </a>
        </p>
      )}
      {!sampleFirst && problem}
      {!sampleFirst && sample}
      <p className="mt-8 text-sm text-[#6E5B4B]">
        What your family records or types is sent to Sarvam AI, which writes it down, translates it and reads it aloud.
      </p>
    </>
  );
}
