"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { fetchAs, oneAtATime, useGone, whyFailed } from "@/lib/drafts";
import { longest, TOO_LONG, whyStopped } from "@/lib/note-length";
import { useUnsent } from "@/lib/phone-store";
import {
  boxOf,
  keepRecording,
  removeRecording,
  removeUnsaved,
  savedWith,
  saveRecap,
  unsavedIn,
  writeWords,
  type RecapBox,
} from "@/lib/recap-box";
import type { Session } from "@/lib/session";
import { MAX_TYPED, typedTooLong, type CallLogEntry, type CallRecap, type CallReminder, type FamilyMember } from "@/lib/types";
import { clock, recordClip, useRecorder, useRest } from "@/lib/use-recorder";
import { Problem, useProblem } from "./Message";
import { BUTTON, firstName, Listen, QUIET } from "./RadarCard";
import { OnlyHere, RemoveButton } from "./RemoveButton";

const FAILED: Record<NonNullable<CallRecap["failReason"]>, string> = {
  no_speech: "We couldn't hear any words. The recording is kept.",
  too_long: `${TOO_LONG} It is kept.`,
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

/** What isn't saved yet: its words, its recording, and a way for its owner to remove it. */
export function Unsaved({ box, items, next }: { box: RecapBox; items: RecapBox["items"]; next: () => HTMLElement | null }) {
  return items.map(({ id, text, audio }) => (
    <div key={id} className="flex flex-wrap items-center gap-2 text-sm text-[#231A14]">
      {text && <p className="basis-full whitespace-pre-line break-words">{text}</p>}
      {audio && <ListenHere clip={audio} />}
      {audio && <OnlyHere id={id} />}
      {!box.saving && <RemoveButton onRemove={() => removeUnsaved(box.meId, box.call, id)} next={next} />}
    </div>
  ));
}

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
      if (!res.ok) throw new Error(data.error);
      onData(data);
    } catch (err) {
      setError(whyFailed(err, "That didn't work."));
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
              {recap.failReason !== "too_long" && (
                <button type="button" onClick={() => change(recap.id, "retry")} className={`${BUTTON} bg-[#9F3E1E] text-white`}>
                  Try again
                </button>
              )}
              {(recap.failReason === "no_speech" || recap.failReason === "too_long") && (
                <button type="button" onClick={() => change(recap.id, "dismiss")} className={QUIET}>
                  Dismiss
                </button>
              )}
              <p className="basis-full text-sm text-[#8A3416]">{FAILED[recap.failReason ?? "service"]}</p>
            </>
          )}
        </div>
      ))}
      {error && <Problem>{error}</Problem>}
    </div>
  );
}

interface AfterCallProps {
  meId: string;
  kind: Session["kind"];
  call: CallLogEntry;
  member?: FamilyMember;
  onData: Parameters<typeof Recaps>[0]["onData"];
  onClose: () => void;
  onSay: (message: string) => void; // for what is said after this has closed
}

/** Shown once a call is logged, apart from the card, because the card may have gone by then. */
export function AfterCall({ meId, kind, call, member, onData, onClose, onSay }: AfterCallProps) {
  useUnsent();
  const box = boxOf(meId, call.id);
  const { text = "", audio = null, audioId = "", items = [], saving = false, problem = null, refused = null } = box ?? {};
  const rec = useRecorder({ maxSeconds: longest(kind) });
  const recording = rec.state === "recording";
  const [resting, rest] = useRest();
  const [undoing, setUndoing] = useState(false);
  const [error, setError, tries] = useProblem();
  const [guard] = useState(oneAtATime);
  const panel = useRef<HTMLElement | null>(null);
  const recordButton = useRef<HTMLButtonElement | null>(null);
  const stopTapped = useRef(false);
  const gone = useGone();
  const name = firstName(member);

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
    if (gone.current) onSay("Not saved yet. The recording is kept on Radar.");
    else if (!stopTapped.current) setError(whyStopped(kind, clip.seconds));
  }

  function save() {
    // Checked here too: once it leaves the form it can't be made shorter, and it would hold up every later save
    if (text.trim().length > MAX_TYPED[kind]) return setError(typedTooLong(kind));
    setError(items.length || text.trim() || audio ? null : "Record or type what you talked about first.");
    saveRecap(meId, call, (data, older) => {
      onData(data);
      if (older) onSay(savedWith(older));
    });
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
  const notSaved = removed && !recording && box ? unsavedIn(box) : items;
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
      className="space-y-2.5 rounded-2xl border border-[#2F6B55] bg-[#FFFBF4] p-4 focus:outline-none"
    >
      <div className="flex items-center justify-between gap-2">
        <p role="status" className="text-sm font-semibold text-[#225241]">
          {removed
            ? notSaved.length > 0
              ? REMOVED
              : "This person was removed from your family."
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

      {box && notSaved.length > 0 && (
        <div className="space-y-1 rounded-xl bg-[#FAF5EC] p-3 text-sm text-[#231A14]">
          <p role="status" className="font-semibold text-[#6B4212]">
            {saving ? "Saving this now:" : "Not saved yet:"}
          </p>
          <Unsaved box={box} items={notSaved} next={() => recordButton.current ?? panel.current} />
          {problem && !saving && !removed && <Problem>{problem}</Problem>}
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
              <RemoveButton
                key={audioId}
                onRemove={() => removeRecording(meId, call)}
                next={() => recordButton.current}
              />
              <OnlyHere id={audioId} />
            </div>
          ) : (
            <button
              ref={recordButton}
              type="button"
              onClick={() => {
                if (!recording) return record();
                stopTapped.current = true;
                rec.stop();
              }}
              disabled={undoing || resting || rec.finishing}
              className={`${recording ? `${BUTTON} bg-[#9F3E1E] text-white` : QUIET} w-full`}
            >
              {recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
              {rec.finishing ? "Finishing" : recording ? `Stop recording (${clock(rec.seconds)})` : `Say it instead${kind === "sample" ? " (up to 25 seconds)" : ""}`}
            </button>
          )}
        </>
      )}
      {shownError && <Problem key={tries}>{shownError}</Problem>}
      <div className="flex flex-wrap gap-2">
        {showForm && (
          <button
            type="button"
            onClick={save}
            disabled={saving || undoing || recording}
            className={`${BUTTON} flex-1 bg-[#2F6B55] text-white`}
          >
            {saving ? "Saving..." : problem && !more ? "Try again" : "Save"}
          </button>
        )}
        <button type="button" onClick={onClose} disabled={undoing} className={`${QUIET} flex-1`}>
          {showForm ? "Not now" : "Close"}
        </button>
      </div>
    </section>
  );
}
