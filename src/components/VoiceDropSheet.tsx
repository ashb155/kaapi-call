"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, Trash2, Upload, X, Sparkles } from "lucide-react";
import { askTwice } from "@/lib/ask-twice";
import { readAudioDuration } from "@/lib/audio";
import { draftOf, fetchAs, holdAudio, useDraft, whyFailed, type UnsentRecording } from "@/lib/drafts";
import { LANGUAGE_LIST } from "@/lib/languages";
import type { Session } from "@/lib/session";
import type { CallNudge, FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";
import { clock, NOTE_SECONDS, recordClip, RECORDER_ERRORS, useRecorder, useRest, whyItStopped } from "@/lib/use-recorder";

interface VoiceDropSheetProps {
  session: Session;
  open: boolean;
  onClose: () => void;
  members: FamilyMember[];
  appMode: "live" | "demo";
  onCreated: (notes: VoiceNote[], nudges: CallNudge[]) => void;
  onNotSent: (recording: UnsentRecording) => void;
}

interface HeldAudio {
  blob: Blob;
  name: string;
  from: "mic" | "whatsapp";
  seconds: number; // 0 when unknown
}

export function VoiceDropSheet({
  session,
  open,
  onClose,
  members,
  appMode,
  onCreated,
  onNotSent,
}: VoiceDropSheetProps) {
  const meId = session.memberId;
  const [memberId, setMemberId] = useState("");
  const [language, setLanguage] = useState<SupportedLang | "unknown">("unknown");
  const rec = useRecorder({ maxSeconds: NOTE_SECONDS });
  const recording = rec.state === "recording";
  const [resting, rest] = useRest();
  const [audio, setAudio] = useState<HeldAudio | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [demoText, setDemoText] = useDraft(meId, "drop");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [keptNote, setKeptNote] = useState(false); // the sheet was closed while recording

  const stopTapped = useRef(false);
  const openNow = useRef(open);
  openNow.current = open;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Someone else's link was opened, or mine stopped. Audio that wasn't sent goes to the list in Group,
  // still marked as mine. Typed words on their own wait in the draft.
  const keepRef = useRef<(audio: HeldAudio) => void>(() => {});
  keepRef.current = ({ blob, name, from, seconds }) => {
    if (blob.size === 0) return;
    const mic = from === "mic";
    onNotSent({
      meId,
      memberId: mic && session.kind === "real" ? meId : memberId || (mic ? meId : ""),
      audioBlob: blob,
      filename: mic ? "voice-note.webm" : name, // the server goes by the audio's own type first
      sourceLabel: from,
      durationSec: seconds,
      text: draftOf(meId, "drop").trim(),
    });
    setDemoText("");
  };
  const [hold] = useState(() => holdAudio<HeldAudio>((audio) => keepRef.current(audio)));
  useEffect(() => {
    hold.enter();
    return () => hold.leave(); // useRecorder stops a running recording, which then goes to `hold` too
  }, [hold]);

  useEffect(() => {
    if (!audio) return;
    const url = URL.createObjectURL(audio.blob);
    setAudioPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
      setAudioPreviewUrl(null);
    };
  }, [audio]);

  useEffect(() => {
    setKeptNote(false);
    if (!open) {
      stopTapped.current = true;
      rec.stop();
      rec.clear();
      setError(null);
      setNotice(null);
    }
  }, [open, rec]);

  useEffect(() => {
    if (!keptNote) return;
    const timer = window.setTimeout(() => setKeptNote(false), 8000);
    return () => window.clearTimeout(timer);
  }, [keptNote]);

  const [, redraw] = useState(0);
  const [removal] = useState(() => askTwice(() => remove(), () => redraw((n) => n + 1)));
  useEffect(() => () => removal.forget(), [removal, audio, open]);

  if (!open) {
    return keptNote ? (
      <p
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-24 z-50 mx-auto max-w-[400px] rounded-2xl bg-[#231A14] px-4 py-3 text-center text-sm font-medium text-[#FAF5EC] shadow-lg"
      >
        Not sent. Your recording is kept. Open it again the same way to send it.
      </p>
    ) : null;
  }

  // My own voice, unless it's a WhatsApp clip or the sample family. A clip's speaker is never guessed.
  const isClip = audio?.from === "whatsapp";
  const canChoose = session.kind === "sample" || isClip;
  const speakerId = (canChoose && memberId) || (isClip ? "" : session.memberId);
  const speaker = members.find((m) => m.id === speakerId);
  const problem =
    error ||
    (rec.error && RECORDER_ERRORS[rec.error]) ||
    (rec.state === "stopped" && !rec.blob && "Nothing was recorded. Please try again.") ||
    notice;

  async function record() {
    setError(null);
    stopTapped.current = false;
    const clip = await recordClip(rec);
    if (!clip) return;
    rest();
    // This also runs when the sheet has gone: `hold` then keeps the recording for whoever made it
    take({ blob: clip.blob, name: "Your recording", from: "mic", seconds: clip.seconds });
    if (!openNow.current) setKeptNote(true);
    else if (!stopTapped.current || clip.seconds >= NOTE_SECONDS) setNotice(whyItStopped(clip.seconds));
  }

  function take(clip: HeldAudio | null) {
    hold.put(clip);
    setAudio(clip);
  }

  function remove() {
    take(null);
    setMemberId("");
    setNotice(null);
    setError(null);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // or choosing the same file again would do nothing
    if (!file) return;
    rec.stop(); // a microphone still waiting for permission
    rec.clear();
    setError(null);
    setMemberId(""); // whoever spoke in the last clip may not be in this one
    take({ blob: file, name: file.name, from: "whatsapp", seconds: 0 });
  }

  async function handleSubmit() {
    if (!audio && !demoText.trim()) {
      setError("Record a short clip, upload an audio file, or type a quick update first.");
      return;
    }
    if (!speaker) {
      setError("Choose who is speaking first.");
      return;
    }
    rec.stop(); // a microphone still waiting for permission must not start recording during the send
    hold.sending();
    setSubmitting(true);
    setError(null);
    try {
      const fd = new FormData();
      if (audio) fd.append("file", audio.blob, audio.from === "mic" ? "voice-note.webm" : audio.name);
      fd.append("memberId", speaker.id);
      fd.append("language", language);
      const durationSec = audio ? audio.seconds || (await readAudioDuration(audio.blob)) : 0;
      fd.append("durationSec", String(durationSec));
      fd.append("sourceLabel", audio?.from ?? "mic");
      if (demoText.trim()) fd.append("demoText", demoText.trim());

      const res = await fetchAs(meId, "/api/voice-note", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save the voice note");

      hold.sent(true);
      onCreated(data.notes || [data.note], data.nudges || []);

      // Reset form state for next drop
      take(null);
      setDemoText("");
      setMemberId("");
      onClose();
    } catch (err) {
      hold.sent(false);
      setError(whyFailed(err, "Couldn't send."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#231A14]/45 backdrop-blur-[2px] md:items-center md:p-4">
      <div className="w-full max-w-[430px] rounded-t-3xl border border-[#E8DCCA] bg-[#FAF5EC] p-5 shadow-2xl md:rounded-3xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#C2522D]">
              Drop a Voice Note
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#231A14]">
              Feed Call Radar &amp; Sunday Radio
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice drop sheet"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#6E5B4B] hover:bg-[#E8DCCA]/60"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Language */}
        <label className="mb-1.5 block text-xs font-semibold text-[#6E5B4B]">
          Spoken language (Saaras v4 auto-detects Hinglish &amp; code-mix)
        </label>
        <div className="mb-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLanguage("unknown")}
            className={`min-h-11 shrink-0 rounded-full border px-3 text-xs font-medium transition ${
              language === "unknown"
                ? "border-[#C2522D] bg-[#C2522D]/12 text-[#9F3E1E]"
                : "border-[#E8DCCA] bg-[#FFFBF4] text-[#6E5B4B]"
            }`}
          >
            Auto Detect
          </button>
          <select
            value={language === "unknown" ? "" : language}
            onChange={(e) =>
              setLanguage((e.target.value || "unknown") as SupportedLang | "unknown")
            }
            aria-label="Pick spoken language"
            className="min-h-11 min-w-0 flex-1 rounded-full border border-[#E8DCCA] bg-[#FFFBF4] px-3 text-base font-medium text-[#231A14] focus:border-[#C2522D] focus:outline-none"
          >
            <option value="">Or choose a language</option>
            {LANGUAGE_LIST.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeLabel} ({l.label})
              </option>
            ))}
          </select>
        </div>

        {/* A finished clip takes the place of both buttons, so a second tap on Stop can't record over it.
            Remove is on the right because Stop was on the left. */}
        {audio ? (
          <div className="mb-3 rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-2.5">
            <div className="mb-5 grid grid-cols-2 items-center gap-2.5">
              <p className="min-w-0 truncate text-sm font-semibold text-[#2F6B55]">
                {audio.name}
                {audio.seconds > 0 && ` (${clock(audio.seconds)})`}
              </p>
              <button
                type="button"
                onClick={removal.tap}
                disabled={submitting}
                className={`inline-flex min-h-11 items-center gap-1.5 justify-self-end rounded-xl border border-[#C2522D]/40 px-4 text-sm font-semibold disabled:opacity-60 ${
                  removal.asking ? "bg-[#C2522D] text-white" : "text-[#9F3E1E]"
                }`}
              >
                <Trash2 className="h-4 w-4" />
                {removal.asking ? "Remove?" : "Remove"}
              </button>
            </div>
            {audioPreviewUrl && <audio src={audioPreviewUrl} controls className="h-11 w-full" />}
          </div>
        ) : (
          <div className="mb-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (!recording) return record();
                stopTapped.current = true;
                rec.stop();
              }}
              disabled={submitting || resting}
              className={`relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-4 text-center transition disabled:opacity-60 ${
                recording
                  ? "border-[#C2522D] bg-[#C2522D] text-white"
                  : "border-[#E8DCCA] bg-[#FFFBF4] text-[#231A14] hover:border-[#C2522D]/50"
              }`}
            >
              {recording ? (
                <>
                  <span className="absolute inset-0 rounded-2xl border-2 border-[#C2522D] animate-pulse-ring" />
                  <Square className="h-5 w-5 fill-current" />
                  <span className="text-xs font-semibold">Stop · {clock(rec.seconds)}</span>
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5 text-[#C2522D]" />
                  <span className="text-xs font-semibold">Record</span>
                  <span className="text-[11px] text-[#6E5B4B]">Up to 2 minutes</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={submitting || recording}
              className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#CBB89D] bg-[#FFFBF4] px-3 py-4 text-center text-[#231A14] transition hover:border-[#2F6B55]"
            >
              <Upload className="h-5 w-5 text-[#2F6B55]" />
              <span className="text-xs font-semibold">Upload WhatsApp</span>
              <span className="text-[10px] text-[#6E5B4B]">.ogg · .mp3 · .wav</span>
            </button>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.ogg,.opus,.m4a,.wav,.mp3"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* After the clip, because only then do we know it's needed */}
        {canChoose && (
          <>
            <label className="mb-1.5 block text-xs font-semibold text-[#6E5B4B]">
              Who is speaking?
            </label>
            <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1">
              {members.map((m) => {
                const active = m.id === speakerId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMemberId(m.id)}
                    className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-xs font-medium transition ${
                      active
                        ? "border-[#231A14] bg-[#231A14] text-[#FAF5EC]"
                        : "border-[#E8DCCA] bg-[#FFFBF4] text-[#231A14]"
                    }`}
                  >
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                      style={{ backgroundColor: m.accentColor }}
                    >
                      {m.avatarInitials}
                    </span>
                    {m.name.split(" ")[0]}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Quick text fallback for instant testing */}
        <textarea
          value={demoText}
          onChange={(e) => setDemoText(e.target.value)}
          rows={2}
          aria-label="Type a note"
          placeholder="Or type a note"
          className="mb-3 w-full resize-none rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-base text-[#231A14] placeholder:text-[#9A8572] focus:border-[#C2522D] focus:outline-none"
        />

        {problem && (
          <p role="alert" className="mb-3 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-sm text-[#9F3E1E]">
            {problem}
          </p>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || recording}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#C2522D] px-4 py-3.5 text-sm font-semibold text-white shadow-md shadow-[#C2522D]/20 transition hover:bg-[#9F3E1E] disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              {appMode === "live"
                ? "Process with Sarvam Saaras v4"
                : "Add to Family Feed (Demo Mode)"}
            </>
          )}
        </button>
      </div>
    </div>
  );
}
