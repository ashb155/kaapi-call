"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { fetchAs, holdAudio, oneAtATime, sendId, sentOk, useDraft, useGone, type UnsentRecording } from "@/lib/drafts";
import type { CallLogEntry, CallRecap, CallReminder, FamilyMember } from "@/lib/types";
import { BUTTON, firstName, Listen, QUIET } from "./RadarCard";

const FAILED: Record<NonNullable<CallRecap["failReason"]>, string> = {
  no_speech: "We couldn't hear any words. The recording is kept.",
  no_key: "We can't read recordings right now. The recording is kept.",
  service: "We couldn't read this. It is kept.",
  interrupted: "We couldn't read this. It is kept.",
};

/** The newest calls, and any older one whose recap still needs someone, or was read in the last hour. */
export const callsToList = (calls: CallLogEntry[]) =>
  calls.filter(
    (c, i) =>
      i < 5 || c.recaps.some((r) => r.status !== "ready" || Date.now() - Date.parse(r.triedAt) < 3600_000)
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
  async function retry(id: string) {
    setError(null);
    try {
      const res = await fetchAs(meId, `/api/calls/recap/${id}/retry`, { method: "POST" });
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
              <button type="button" onClick={() => retry(recap.id)} className={`${BUTTON} bg-[#9F3E1E] text-white`}>
                Try again
              </button>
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
  onNotSent: (recording: UnsentRecording) => void;
}

/** Shown once a call is logged, apart from the card, because the card may have gone by then. */
export function AfterCall({ meId, call, member, onData, onClose, onNotSent }: AfterCallProps) {
  const field = `recap:${call.id}`;
  const [text, setText] = useDraft(meId, field);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unsent, setUnsent] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const panel = useRef<HTMLElement | null>(null);
  const [guard] = useState(oneAtATime);
  const sentId = useRef<string | null>(null);
  const gone = useGone();
  const name = firstName(member);

  // Leaving with a recording that wasn't sent: it goes to the list in Group, still marked as mine
  const keep = useRef<(audio: Blob) => void>(() => {});
  keep.current = (audioBlob) => {
    if (audioBlob.size === 0) return;
    onNotSent({
      meId,
      memberId: call.memberId,
      audioBlob,
      filename: "recap.webm",
      sourceLabel: "mic",
      durationSec: 0,
      text: text.trim(),
      recap: true,
      sendId: sendId(meId, field, text.trim(), audioBlob),
    });
    setText("");
  };
  const [hold] = useState(() => holdAudio<Blob>((audio) => keep.current(audio)));
  useEffect(() => {
    hold.enter();
    panel.current?.focus({ preventScroll: true }); // the button that was tapped may be gone
    panel.current?.scrollIntoView({ block: "center" });
    return () => {
      hold.leave();
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, [hold]);

  // The answer to Save can be lost after the recap was saved. Once it shows up, there is nothing left to send.
  const arrived = call.recaps.some((r) => r.id === sentId.current);
  useEffect(() => {
    if (!arrived) return;
    hold.sent(true);
    sentOk(meId, field);
    setUnsent(null);
    setError(null);
    setText("");
  }, [arrived]);

  async function record() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (gone.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const audio = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        hold.put(audio);
        if (gone.current) return;
        setRecording(false);
        if (audio.size === 0) return setError("Nothing was recorded. Please try again.");
        setUnsent(audio); // sent with Save, so words can still be typed beside it
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setError("The microphone is blocked. You can type instead.");
    }
  }

  const save = () => guard(async () => {
    if (!text.trim() && !unsent) return setError("Record or type what you talked about first.");
    setBusy(true);
    setError(null);
    hold.sending();
    let saved = false;
    try {
      const form = new FormData();
      form.append("memberId", call.memberId);
      form.append("callId", call.id);
      sentId.current = sendId(meId, field, text.trim(), unsent);
      form.append("id", sentId.current);
      if (text.trim()) form.append("text", text.trim());
      if (unsent) form.append("file", unsent, "recap.webm");
      const res = await fetchAs(meId, "/api/calls/recap", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      saved = true;
      sentOk(meId, field);
      setText("");
      setUnsent(null);
      onData(data);
    } catch {
      setError(
        unsent ? "Not saved yet. Your recording is still here. Please try again." : "Not saved yet. Please try again."
      );
    } finally {
      hold.sent(saved);
      setBusy(false);
    }
  });

  const undo = () => guard(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetchAs(meId, `/api/calls/${call.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onClose();
      onData(data);
    } catch {
      setError("That didn't work. Please try again.");
      setBusy(false);
    }
  });

  const spoke = call.outcome === "spoke";
  const hasRecap = call.recaps.length > 0;
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={`After the call with ${name}`}
      className="space-y-2.5 rounded-3xl border border-[#2F6B55] bg-[#FFFBF4] p-4 shadow-sm focus:outline-none"
    >
      <div className="flex items-center justify-between gap-2">
        <p role="status" className="text-sm font-semibold text-[#225241]">
          {spoke ? `Saved: you spoke with ${name}.` : `Saved: no answer. ${name} stays on Radar.`}
        </p>
        {!hasRecap && (
          <button type="button" disabled={busy || recording || Boolean(unsent)} onClick={undo} className={QUIET}>
            Undo
          </button>
        )}
      </div>

      {hasRecap && <Recaps meId={meId} call={call} onData={onData} />}

      {spoke && !hasRecap && (
        <>
          <label className="block text-sm text-[#4E3F33]">
            What did you talk about?
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-xl border border-[#CDBBA2] bg-white px-3 py-2 text-base text-[#231A14]"
            />
          </label>
          <p className="text-xs text-[#6E5B4B]">
            If something needs asking about next time, we add a reminder in your own words.
          </p>
          <button
            type="button"
            onClick={record}
            disabled={busy}
            className={`${recording ? `${BUTTON} bg-[#9F3E1E] text-white` : QUIET} w-full`}
          >
            {recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
            {recording ? "Stop recording" : unsent ? "Record again" : "Say it instead"}
          </button>
          {unsent && !recording && !error && <p className="text-sm font-semibold text-[#225241]">Recording ready. Tap Save.</p>}
        </>
      )}
      {error && !hasRecap && (
        <p role="alert" className="text-sm font-semibold text-[#8A3416]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {spoke && !hasRecap && (
          <button
            type="button"
            onClick={save}
            disabled={busy || recording}
            className={`${BUTTON} flex-1 bg-[#2F6B55] text-white`}
          >
            {busy ? "Saving..." : error && unsent ? "Try again" : "Save"}
          </button>
        )}
        <button type="button" onClick={onClose} disabled={busy || recording} className={`${QUIET} flex-1`}>
          {spoke && !hasRecap ? "Not now" : "Close"}
        </button>
      </div>
    </section>
  );
}
