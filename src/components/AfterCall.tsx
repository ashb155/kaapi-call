"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import { askTwice } from "@/lib/ask-twice";
import { fetchAs, oneAtATime, useGone } from "@/lib/drafts";
import { boxOf, keepRecording, removeRecording, saveRecap, useRecapBoxes, writeWords } from "@/lib/recap-box";
import type { CallLogEntry, CallRecap, CallReminder, FamilyMember } from "@/lib/types";
import { clock, NOTE_SECONDS, recordClip, useRecorder, useRest, whyItStopped } from "@/lib/use-recorder";
import { BUTTON, firstName, Listen, QUIET } from "./RadarCard";

const FAILED: Record<NonNullable<CallRecap["failReason"]>, string> = {
  no_speech: "We couldn't hear any words. The recording is kept.",
  no_key: "We can't read recordings right now. The recording is kept.",
  service: "We couldn't read this. It is kept.",
  interrupted: "We couldn't read this. It is kept.",
};

/** Plays a recording that is only on this phone so far. */
export function ListenHere({ clip }: { clip: Blob }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const made = URL.createObjectURL(clip);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [clip]);
  return <Listen url={url} label="Listen to your recording" />;
}

export const REMOVED = "This can't be saved, because they were removed from your family.";

/** The newest calls, and any older one whose recap still needs someone, or was read in the last hour. */
export const callsToList = (calls: CallLogEntry[]) =>
  calls.filter(
    (c, i) =>
      i < 5 ||
      c.recaps.some((r) => r.status !== "ready" || (r.text && Date.now() - Date.parse(r.triedAt) < 3600_000))
  );

/** What was said about one call, and how reading it went. */
export function Recaps({
  meId,
  call,
  onData,
}: {
  meId: string;
  call: CallLogEntry;
  onData: (data: Partial<{ callLogs: CallLogEntry[]; reminders: CallReminder[] }>) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  async function change(id: string, how: "retry" | "dismiss") {
    setError(null);
    try {
      const res = await fetchAs(meId, `/api/calls/recap/${id}/${how}`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error();
      onData(data);
    } catch {
      setError("That didn't work. Please try again.");
    }
  }
  return (
    <div className="space-y-2">
      {/* Spoken words are added once they are read, so `note` has everything */}
      {call.note && <p className="whitespace-pre-line break-words text-sm text-[#231A14]">{call.note}</p>}
      {call.recaps.map((recap) => (
        <div key={recap.id} className="flex flex-wrap items-center gap-2 empty:hidden">
          {recap.audioUrl && <Listen url={recap.audioUrl} label="Listen to the recap" />}
          {recap.status === "processing" && <p className="text-sm text-[#4E3F33]">Saved. Reading it now.</p>}
          {recap.status === "failed" && (
            <>
              <button type="button" onClick={() => change(recap.id, "retry")} className={`${BUTTON} bg-[#9F3E1E] text-white`}>
                Try again
              </button>
              {recap.failReason === "no_speech" && (
                <button type="button" onClick={() => change(recap.id, "dismiss")} className={QUIET}>
                  Dismiss
                </button>
              )}
              <p className="basis-full text-sm text-[#8A3416]">{FAILED[recap.failReason ?? "service"]}</p>
            </>
          )}
        </div>
      ))}
      {error && (
        <p role="alert" className="text-sm font-semibold text-[#8A3416]">
          {error}
        </p>
      )}
    </div>
  );
}

interface AfterCallProps {
  meId: string;
  call: CallLogEntry;
  member?: FamilyMember;
  onData: Parameters<typeof Recaps>[0]["onData"];
  onClose: () => void;
  onKept: () => void; // a recording ended because this closed
}

/** Shown once a call is logged, apart from the card, because the card may have gone by then. */
export function AfterCall({ meId, call, member, onData, onClose, onKept }: AfterCallProps) {
  useRecapBoxes();
  const { text = "", audio = null, items = [], saving = false, problem = null, refused = null } = boxOf(meId, call.id) ?? {};
  const rec = useRecorder({ maxSeconds: NOTE_SECONDS });
  const recording = rec.state === "recording";
  const [resting, rest] = useRest();
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const [removal] = useState(() => askTwice(() => removeRecording(meId, call), () => redraw((n) => n + 1)));
  const [guard] = useState(oneAtATime);
  const panel = useRef<HTMLElement | null>(null);
  const stopTapped = useRef(false);
  const gone = useGone();
  const name = firstName(member);

  useEffect(() => () => removal.forget(), [removal, audio]);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true }); // the button that was tapped may be gone
    panel.current?.scrollIntoView({ block: "center" });
  }, []);

  async function record() {
    setError(null);
    stopTapped.current = false;
    const clip = await recordClip(rec);
    if (!clip) return;
    keepRecording(meId, call, clip.blob); // sent with Save, so words can still be typed beside it
    rest();
    if (gone.current) onKept();
    else if (!stopTapped.current) setError(whyItStopped(clip.seconds));
  }

  function save() {
    setError(items.length || text.trim() || audio ? null : "Record or type what you talked about first.");
    saveRecap(meId, call, onData);
  }

  const undo = () => guard(async () => {
    setUndoing(true);
    setError(null);
    try {
      const res = await fetchAs(meId, `/api/calls/${call.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      writeWords(meId, call, "");
      onClose();
      onData(data);
    } catch {
      setError("That didn't work. Please try again.");
      setUndoing(false);
    }
  });

  const spoke = call.outcome === "spoke";
  const hasRecap = call.recaps.length > 0;
  const more = text.trim() !== "" || audio !== null; // in the form, and not part of any save
  const removed = !member || refused === "no_member";
  const showForm =
    recording || (!removed && spoke && (!hasRecap || saving || items.length > 0 || text !== "" || audio !== null));
  // With no form, what was in it is shown here
  const notSaved = removed && !recording && more ? [...items, { id: "form", text, audio }] : items;
  const shownError =
    error ??
    (!recording &&
      (rec.error
        ? "The microphone isn't working here. You can type instead."
        : rec.state === "stopped" && !audio && "Nothing was recorded. Please try again."));
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={removed ? "After the call" : `After the call with ${name}`}
      className="space-y-2.5 rounded-3xl border border-[#2F6B55] bg-[#FFFBF4] p-4 shadow-sm focus:outline-none"
    >
      <div className="flex items-center justify-between gap-2">
        <p role="status" className="text-sm font-semibold text-[#225241]">
          {removed
            ? REMOVED
            : refused
              ? `Your call with ${name} was undone.`
              : spoke
                ? `Saved: you spoke with ${name}.`
                : `Saved: no answer. ${name} stays on Radar.`}
        </p>
        {!hasRecap && !removed && !refused && (
          <button
            type="button"
            disabled={undoing || recording || saving || audio !== null || items.length > 0}
            onClick={undo}
            className={QUIET}
          >
            Undo
          </button>
        )}
      </div>

      {hasRecap && <Recaps meId={meId} call={call} onData={onData} />}

      {notSaved.length > 0 && (
        <div className="space-y-1 rounded-2xl bg-[#FAF5EC] p-3 text-sm text-[#231A14]">
          <p role="status" className="font-semibold text-[#6B4212]">
            {saving ? "Saving this now:" : "Not saved yet:"}
          </p>
          {notSaved.map((item) => (
            <div key={item.id} className="space-y-1">
              {item.text && <p className="whitespace-pre-line break-words">{item.text}</p>}
              {item.audio && <ListenHere clip={item.audio} />}
            </div>
          ))}
          {problem && !saving && !removed && (
            <p role="alert" className="font-semibold text-[#8A3416]">
              {problem}
            </p>
          )}
        </div>
      )}

      {showForm && (
        <>
          {more && (hasRecap || items.length > 0) && (
            <p className="text-sm font-semibold text-[#225241]">This is new and not saved yet.</p>
          )}
          <label className="block text-sm text-[#4E3F33]">
            {hasRecap || items.length > 0 ? "Anything else?" : "What did you talk about?"}
            <textarea
              value={text}
              onChange={(e) => writeWords(meId, call, e.target.value)}
              disabled={undoing}
              rows={2}
              className="mt-1 w-full rounded-xl border border-[#CDBBA2] bg-white px-3 py-2 text-base text-[#231A14]"
            />
          </label>
          <p className="text-xs text-[#6E5B4B]">
            If something needs asking about next time, we add a reminder in your own words.
          </p>
          {audio && !recording ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#225241]">Recording ready. Tap Save.</p>
              <ListenHere clip={audio} />
              <button
                type="button"
                onClick={removal.tap}
                className={removal.asking ? `${BUTTON} bg-[#9F3E1E] text-white` : QUIET}
              >
                <Trash2 className="h-4 w-4" />
                {removal.asking ? "Remove?" : "Remove"}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!recording) return record();
                stopTapped.current = true;
                rec.stop();
              }}
              disabled={undoing || resting}
              className={`${recording ? `${BUTTON} bg-[#9F3E1E] text-white` : QUIET} w-full`}
            >
              {recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
              {recording ? `Stop recording (${clock(rec.seconds)})` : "Say it instead"}
            </button>
          )}
        </>
      )}
      {shownError && (
        <p role="alert" className="text-sm font-semibold text-[#8A3416]">
          {shownError}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {showForm && (
          <button
            type="button"
            onClick={save}
            disabled={saving || undoing || recording}
            className={`${BUTTON} flex-1 bg-[#2F6B55] text-white`}
          >
            {saving ? "Saving..." : items.length > 0 && !more ? "Try again" : "Save"}
          </button>
        )}
        <button type="button" onClick={onClose} disabled={undoing} className={`${QUIET} flex-1`}>
          {showForm ? "Not now" : "Close"}
        </button>
      </div>
    </section>
  );
}
