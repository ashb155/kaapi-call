"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, Upload, X, Sparkles } from "lucide-react";
import { readAudioDuration } from "@/lib/audio";
import { draftOf, fetchAs, holdAudio, useDraft, useGone, type UnsentRecording } from "@/lib/drafts";
import { LANGUAGE_LIST } from "@/lib/languages";
import type { Session } from "@/lib/session";
import type { CallNudge, FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";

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
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioName, setAudioName] = useState("voice-note.webm");
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<"mic" | "whatsapp">("mic");
  const [demoText, setDemoText] = useDraft(meId, "drop");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordedSecRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const goneRef = useGone();

  // Someone else's link was opened, or mine stopped. Audio that wasn't sent goes to the list in Group,
  // still marked as mine. Typed words on their own wait in the draft.
  const keepRef = useRef<(audio: HeldAudio) => void>(() => {});
  keepRef.current = ({ blob, name, from }) => {
    if (blob.size === 0) return;
    const mic = from === "mic";
    onNotSent({
      meId,
      memberId: mic && session.kind === "real" ? meId : memberId || (mic ? meId : ""),
      audioBlob: blob,
      filename: name,
      sourceLabel: from,
      durationSec: mic ? recordedSecRef.current : 0,
      text: draftOf(meId, "drop").trim(),
    });
    setDemoText("");
  };
  const [hold] = useState(() => holdAudio<HeldAudio>((audio) => keepRef.current(audio)));
  useEffect(() => {
    hold.enter();
    return () => {
      hold.leave();
      stopRecording(); // its onstop puts the recording in `hold`, which keeps it
    };
  }, [hold]);

  useEffect(() => {
    if (!open) {
      stopRecording();
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  // My own voice, unless it's a WhatsApp clip or the sample family. A clip's speaker is never guessed.
  const isClip = Boolean(audioBlob) && sourceLabel === "whatsapp";
  const canChoose = session.kind === "sample" || isClip;
  const speakerId = (canChoose && memberId) || (isClip ? "" : session.memberId);
  const speaker = members.find((m) => m.id === speakerId);

  async function startRecording() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (goneRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      let startedAt = Date.now();
      recorder.onstop = () => {
        recordedSecRef.current = Math.round((Date.now() - startedAt) / 1000);
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        hold.put({ blob, name: "voice-note.webm", from: "mic" });
        if (goneRef.current) return;
        setAudioBlob(blob);
        setAudioName("voice-note.webm");
        setSourceLabel("mic");
        if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
        setAudioPreviewUrl(URL.createObjectURL(blob));
      };

      recorderRef.current = recorder;
      recorder.start();
      startedAt = Date.now();
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s >= 29) {
            stopRecording();
            return 30;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setError("Microphone access was blocked — upload a WhatsApp .ogg/.mp3 or type a quick note below.");
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    hold.put({ blob: file, name: file.name, from: "whatsapp" });
    setAudioBlob(file);
    setAudioName(file.name);
    setSourceLabel("whatsapp");
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setAudioPreviewUrl(URL.createObjectURL(file));
  }

  async function handleSubmit() {
    if (!audioBlob && !demoText.trim()) {
      setError("Record a short clip, upload an audio file, or type a quick update first.");
      return;
    }
    if (!speaker) {
      setError("Choose who is speaking first.");
      return;
    }
    hold.sending();
    setSubmitting(true);
    setError(null);
    try {
      const fd = new FormData();
      if (audioBlob) fd.append("file", audioBlob, audioName);
      fd.append("memberId", speaker.id);
      fd.append("language", language);
      const durationSec = !audioBlob
        ? 0
        : sourceLabel === "whatsapp"
          ? await readAudioDuration(audioBlob)
          : recordedSecRef.current;
      fd.append("durationSec", String(durationSec));
      fd.append("sourceLabel", sourceLabel);
      if (demoText.trim()) fd.append("demoText", demoText.trim());

      const res = await fetchAs(meId, "/api/voice-note", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save the voice note");

      hold.sent(true);
      onCreated(data.notes || [data.note], data.nudges || []);

      // Reset form state for next drop
      setAudioBlob(null);
      setAudioPreviewUrl(null);
      setDemoText("");
      setMemberId("");
      setSeconds(0);
      onClose();
    } catch (err) {
      hold.sent(false);
      setError(err instanceof Error ? err.message : "Something went wrong");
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
            className="rounded-full p-2 text-[#6E5B4B] hover:bg-[#E8DCCA]/60"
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
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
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
            className="flex-1 rounded-full border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-1.5 text-xs font-medium text-[#231A14] focus:border-[#C2522D] focus:outline-none"
          >
            <option value="">Or pick from 10 Indian languages...</option>
            {LANGUAGE_LIST.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeLabel} ({l.label})
              </option>
            ))}
          </select>
        </div>

        {/* Record or Upload WhatsApp */}
        <div className="mb-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={recording ? stopRecording : startRecording}
            disabled={submitting}
            className={`relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-4 text-center transition ${
              recording
                ? "border-[#C2522D] bg-[#C2522D] text-white"
                : "border-[#E8DCCA] bg-[#FFFBF4] text-[#231A14] hover:border-[#C2522D]/50"
            }`}
          >
            {recording ? (
              <>
                <span className="absolute inset-0 rounded-2xl border-2 border-[#C2522D] animate-pulse-ring" />
                <Square className="h-5 w-5 fill-current" />
                <span className="text-xs font-semibold">Stop · 0:{String(seconds).padStart(2, "0")}</span>
              </>
            ) : (
              <>
                <Mic className="h-5 w-5 text-[#C2522D]" />
                <span className="text-xs font-semibold">Record (max 30s)</span>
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
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.ogg,.opus,.m4a,.wav,.mp3"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>

        {audioPreviewUrl && (
          <div className="mb-3 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] p-2.5">
            <p className="mb-1 text-[11px] font-medium text-[#2F6B55]">
              Ready: {audioName} ({sourceLabel === "whatsapp" ? "WhatsApp clip" : "Mic recording"})
            </p>
            <audio src={audioPreviewUrl} controls className="h-8 w-full" />
          </div>
        )}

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
                    className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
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
          placeholder="Or type a quick Hinglish / Hindi / Kannada update to test Call Radar instantly..."
          className="mb-3 w-full resize-none rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-sm text-[#231A14] placeholder:text-[#9A8572] focus:border-[#C2522D] focus:outline-none"
        />

        {error && (
          <p className="mb-3 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-xs text-[#9F3E1E]">
            {error}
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
