"use client";

import React, { useState } from "react";
import { LANGUAGE_LIST } from "@/lib/languages";

const FIELD =
  "mt-1 block min-h-12 w-full rounded-xl border border-[#6E5B4B] bg-white px-4 text-base outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#C2522D]";

export function StartForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(body: Record<string, unknown>) {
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
      window.location.assign("/");
    } catch (err) {
      setError((err instanceof Error && err.message) || "That didn't work. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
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
          className="min-h-12 w-full rounded-xl bg-[#C2522D] px-4 text-base font-semibold text-white outline-offset-2 hover:bg-[#9F3E1E] focus-visible:outline-2 focus-visible:outline-[#231A14] disabled:opacity-60"
        >
          Start your family
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-base text-[#9F3E1E]">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => open({ sample: true })}
        className="mt-4 min-h-12 w-full rounded-xl border border-[#6E5B4B] px-4 text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#C2522D] disabled:opacity-60"
      >
        See the sample
      </button>
    </>
  );
}
