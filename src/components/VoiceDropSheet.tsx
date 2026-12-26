"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, Upload, X } from "lucide-react";
import { hasWords, newId, useDraft, whyFailed } from "@/lib/drafts";
import { LANGUAGE_LIST } from "@/lib/languages";
import {
  dropNote,
  isSending,
  keepNote,
  sendNote,
  sendWords,
  tooBig,
  waitingNotes,
  type UnsentRecording,
} from "@/lib/note-box";
import { longest, whyStopped } from "@/lib/note-length";
import { useUnsent } from "@/lib/phone-store";
import type { Session } from "@/lib/session";
import { MAX_TYPED, TOO_BIG, typedTooLong, type FamilyMember, type SupportedLang, type VoiceNote } from "@/lib/types";
import { clock, recordClip, RECORDER_ERRORS, useRecorder, useRest } from "@/lib/use-recorder";
import { ListenHere } from "./AfterCall";
import { Problem, useProblem } from "./Message";
import { OnlyHere, RemoveButton } from "./RemoveButton";

interface VoiceDropSheetProps {
  session: Session;
  open: boolean;
  onClose: () => void;
  members: FamilyMember[];
  appMode: "live" | "demo";
  onCreated: (notes: VoiceNote[]) => void;
  onNotSent: (typed?: boolean) => void; // a recording or typed words are kept, and the sheet can't say so because it has closed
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
  const rec = useRecorder({ maxSeconds: longest(session.kind) });
  const recording = rec.state === "recording";
  const [resting, rest] = useRest();
  useUnsent();
  const [audioId, setAudioId] = useState<string | null>(null);
  const audio = waitingNotes(meId).find((n) => n.id === audioId); // gone once it is sent, here or from Notes
  const [demoText, setDemoText] = useDraft(meId, "drop");
  const [sending, setSending] = useState(false);
  const submitting = sending || (audio !== undefined && isSending(audio.id));
  const [error, setError, tries] = useProblem();
  const [failedId, setFailedId] = useState(""); // the recording `error` is about, or "words", if it is about one
  function problemWith(text: string, about = "") {
    setError(text);
    setFailedId(about);
  }
  const [notice, setNotice] = useState<string | null>(null);

  const stopTapped = useRef(false);
  const openNow = useRef(open);
  openNow.current = open;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recordButton = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) return;
    stopTapped.current = true;
    rec.stop();
    rec.clear();
    setError(null);
    setNotice(null);
    if (audio && !submitting) onNotSent();
  }, [open, rec]);

  if (!open) return null;

  // My own voice, unless it's a WhatsApp clip or the sample family. A clip's speaker is never guessed.
  const isClip = audio?.sourceLabel === "whatsapp";
  const canChoose = session.kind === "sample" || isClip;
  const speakerId = (canChoose && memberId) || (isClip ? "" : session.memberId);
  const speaker = members.find((m) => m.id === speakerId);
  const still = !failedId || (failedId === "words" ? demoText.trim() !== "" : failedId === audio?.id); // or it turned up
  const problem =
    (still && error) ||
    (audio && tooBig(audio) && `${TOO_BIG} You can play this one or remove it.`) ||
    (rec.error && RECORDER_ERRORS[rec.error]) ||
    (rec.state === "stopped" && !rec.blob && "Nothing was recorded. Please try again.") ||
    notice;

  /** Kept from this moment, so closing the sheet or the page can't lose it. A clip already here waits in Notes. */
  function take(clip: Pick<UnsentRecording, "audioBlob" | "filename" | "sourceLabel" | "durationSec">) {
    const mic = clip.sourceLabel === "mic";
    const id = newId();
    keepNote({ ...clip, id, meId, memberId: mic ? speakerId || meId : "" });
    setAudioId(id);
  }

  async function record() {
    setError(null);
    stopTapped.current = false;
    const clip = await recordClip(rec);
    if (!clip) return;
    rest();
    // This also runs when the sheet has gone
    take({ audioBlob: clip.blob, filename: "voice-note.webm", sourceLabel: "mic", durationSec: clip.seconds });
    if (!openNow.current) onNotSent();
    else if (!stopTapped.current || clip.seconds >= longest(session.kind)) setNotice(whyStopped(session.kind, clip.seconds));
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // or choosing the same file again would do nothing
    if (!file) return;
    rec.stop(); // a microphone still waiting for permission
    rec.clear();
    setError(null);
    setMemberId(""); // whoever spoke in the last clip may not be in this one
    take({ audioBlob: file, filename: file.name, sourceLabel: "whatsapp", durationSec: 0 });
  }

  async function handleSubmit() {
    if (audio && isSending(audio.id)) return;
    const text = demoText.trim();
    if (!audio && !text) {
      problemWith("Record a short clip, upload an audio file, or type a quick update first.");
      return;
    }
    if (!speaker) {
      problemWith("Choose who is speaking first.");
      return;
    }
    // Before a recording is stored with these words: after that they can't be made shorter
    if (text.length > MAX_TYPED[session.kind]) {
      problemWith(typedTooLong(session.kind), audio?.id ?? "words");
      return;
    }
    rec.stop(); // a microphone still waiting for permission must not start recording during the send
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const data = audio
        ? await sendNote({ ...audio, memberId: speaker.id, language, text })
        : await sendWords(meId, "drop", speaker.id, language);
      if (audio && data && !hasWords(data.note.originalTranscript, text)) {
        // It was saved by an earlier try, before these words were typed
        problemWith("The recording was sent before you typed this. Send the words on their own.");
        return;
      }
      if (data) onCreated(data.notes);
      setMemberId("");
      onClose();
    } catch (err) {
      problemWith(whyFailed(err, "Couldn't send."), audio?.id ?? "words");
      if (!openNow.current) onNotSent(!audio);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#231A14]/45 backdrop-blur-[2px] md:items-center md:p-4">
      <div className="w-full max-w-[430px] rounded-t-3xl border border-[#E8DCCA] bg-[#FAF5EC] p-5 shadow-2xl md:rounded-3xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <p className="text-[11px] font-medium text-[#9F3E1E]">
              Drop a voice note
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
                {isClip ? audio.filename : "Your recording"}
                {audio.durationSec > 0 && ` (${clock(audio.durationSec)})`}
              </p>
              <div className="justify-self-end">
                <RemoveButton
                  key={audio.id}
                  onRemove={() => {
                    dropNote(audio.id);
                    setMemberId("");
                    setNotice(null);
                    setError(null);
                  }}
                  next={() => recordButton.current}
                  disabled={submitting}
                />
              </div>
            </div>
            <ListenHere clip={audio.audioBlob} />
            <OnlyHere id={audio.id} />
          </div>
        ) : (
          <div className="mb-3 grid grid-cols-2 gap-2.5">
            <button
              ref={recordButton}
              type="button"
              onClick={() => {
                if (!recording) return record();
                stopTapped.current = true;
                rec.stop();
              }}
              disabled={submitting || resting || rec.finishing}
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
                  <span className="text-xs font-semibold">
                    {rec.finishing ? "Finishing" : `Stop · ${clock(rec.seconds)}`}
                  </span>
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5 text-[#C2522D]" />
                  <span className="text-xs font-semibold">Record</span>
                  <span className="text-[11px] text-[#6E5B4B]">Up to {session.kind === "sample" ? "25 seconds" : "2 minutes"}</span>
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
              Who is speaking?{session.kind === "sample" && " They are all sample people."}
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
          className="mb-3 w-full resize-none rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-2 text-base text-[#231A14] focus:border-[#C2522D] focus:outline-none"
        />

        {problem && (
          <Problem key={tries} className="mb-3 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-[#9F3E1E]">{problem}</Problem>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || recording}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#C2522D] px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-[#9F3E1E] disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            appMode === "live" ? "Process with Sarvam Saaras v4" : "Add to Family Feed (Demo Mode)"
          )}
        </button>
      </div>
    </div>
  );
}
