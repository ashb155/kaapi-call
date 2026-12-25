"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2,
  Mic,
  Paperclip,
  Radio,
  Send,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";
import { LANGUAGES } from "@/lib/languages";
import { playAudioUrl, readAudioDuration, speakFallback } from "@/lib/audio";
import { canSend, fetchAs, useDraft, useGone, type UnsentRecording } from "@/lib/drafts";
import { translateOnce } from "@/lib/translate-once";
import type { Session } from "@/lib/session";
import type {
  CallNudge,
  FamilyMember,
  SupportedLang,
  VoiceNote,
} from "@/lib/types";

interface GroupChatTabProps {
  session: Session;
  members: FamilyMember[];
  notes: VoiceNote[];
  displayLang: SupportedLang;
  seniorMode: boolean;
  onMessageCreated: (notes: VoiceNote[], nudges: CallNudge[], toastMsg: string) => void;
  onDeleteNote: (noteId: string) => void;
  onRetryNote: (noteId: string) => void;
  unsent: UnsentRecording[];
  onNotSent: (recording: UnsentRecording) => void;
  onSentAgain: (recording: UnsentRecording) => void;
  onOpenDrop: () => void;
  onJumpToRadio?: () => void; // left out when there is no radio
}

const MOOD_STYLE: Record<string, string> = {
  tired: "bg-[#C2522D]/12 text-[#9F3E1E]",
  worried: "bg-[#C2522D]/12 text-[#9F3E1E]",
  celebrating: "bg-[#D99429]/18 text-[#8A5A10]",
  nostalgic: "bg-[#5C4D7D]/12 text-[#4B3D6B]",
  warm: "bg-[#2F6B55]/12 text-[#225241]",
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function getDayBucket(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffDays = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      86400000
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

export function GroupChatTab({
  session,
  members,
  notes,
  displayLang,
  seniorMode,
  onMessageCreated,
  onDeleteNote,
  onRetryNote,
  unsent,
  onNotSent,
  onSentAgain,
  onOpenDrop,
  onJumpToRadio,
}: GroupChatTabProps) {
  const meId = session.memberId;
  const [senderId, setSenderId] = useState(meId);
  const [text, setText] = useDraft(meId, "group");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [sending, setSending] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [confirmNoteId, setConfirmNoteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dynamicTranslations, setDynamicTranslations] = useState<Record<string, string>>({});

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const leftTabRef = useGone();
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  // Show chat oldest -> newest
  const chronological = useMemo(() => [...notes].reverse(), [notes]);
  const sender = memberMap.get(senderId) || members[0];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chronological.length]);

  // On-demand live translation when user picks any of the 10 Indian languages
  useEffect(() => {
    const missing = notes.filter(
      (n) =>
        n.status === "ready" &&
        displayLang !== n.language &&
        !n.translations[displayLang] &&
        !dynamicTranslations[`${n.id}:${displayLang}`]
    );
    if (missing.length === 0) return;

    missing.slice(0, 6).forEach((note) => {
      const cacheKey = `${note.id}:${displayLang}`;
      translateOnce(
        note.originalTranscript,
        String(note.language) === "unknown" ? "auto" : note.language,
        displayLang
      )
        .then((translated) => {
          setDynamicTranslations((prev) => ({ ...prev, [cacheKey]: translated }));
        })
        .catch(() => {});
    });
  }, [displayLang, notes]);

  useEffect(() => {
    return () => {
      // Leaving mid-recording: stopping turns the microphone off and sends what was said
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (audioElRef.current) audioElRef.current.pause();
    };
  }, []);

  // Sends one recording, or the typed text when there is none
  async function sendPayload(recording?: UnsentRecording, speakerId = recording?.memberId ?? "") {
    const cleanText = text.trim();
    if (!recording && !cleanText) return;
    const from = recording ? memberMap.get(speakerId) : sender;
    if (!from) {
      if (recording) onNotSent(recording);
      setError("Choose who is speaking first. The recording is kept.");
      return;
    }

    setSending(true);
    setError(null);
    try {
      const fd = new FormData();
      if (recording) fd.append("file", recording.audioBlob, recording.filename);
      fd.append("memberId", from.id);
      if (recording?.recap) {
        if (recording.text) fd.append("text", recording.text);
      } else {
        fd.append("demoText", recording ? (recording.text ?? "") : cleanText);
        fd.append("language", recording ? "unknown" : from.preferredLang);
        const durationSec = recording && (recording.durationSec || (await readAudioDuration(recording.audioBlob)));
        fd.append("durationSec", String(durationSec ?? 0));
        fd.append("sourceLabel", recording?.sourceLabel ?? "mic");
      }

      const res = await fetchAs(
        recording?.meId ?? meId,
        recording?.recap ? "/api/calls/recap" : "/api/voice-note",
        { method: "POST", body: fd }
      );
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not send message");

      if (recording) onSentAgain(recording);
      else setText("");
      setSeconds(0);
      onMessageCreated(
        d.notes || (d.note ? [d.note, ...notes] : notes),
        d.nudges || [],
        recording?.recap ? "Recap saved." : recording ? "Saved. Listening to it now." : `Sent as ${from.name.split(" ")[0]}`
      );
    } catch (err) {
      if (recording) onNotSent(recording);
      setError(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  async function toggleRecord() {
    if (recording) {
      recorderRef.current?.stop();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      return;
    }

    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (leftTabRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      let startedAt = Date.now();
      rec.onstop = () => {
        const durationSec = Math.round((Date.now() - startedAt) / 1000);
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size === 0) {
          setError("Nothing was recorded. Please try again.");
          return;
        }
        sendPayload({
          audioBlob: blob,
          filename: "group-voice.webm",
          sourceLabel: "mic",
          durationSec,
          memberId: sender.id,
          meId,
        });
      };
      recorderRef.current = rec;
      rec.start();
      startedAt = Date.now();
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s >= 29) {
            recorderRef.current?.stop();
            setRecording(false);
            if (timerRef.current) window.clearInterval(timerRef.current);
            return 30;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setError("Mic access blocked — attach a WhatsApp audio clip or type below.");
    }
  }

  async function handleFileAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    sendPayload({
      audioBlob: file,
      filename: file.name,
      sourceLabel: "whatsapp",
      durationSec: await readAudioDuration(file),
      memberId: sender.id,
      meId,
    });
  }

  async function playBubble(note: VoiceNote, useTranslated: boolean) {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }

    const key = `${note.id}-${useTranslated ? "tr" : "orig"}`;
    if (speakingId === key) {
      setSpeakingId(null);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      return;
    }

    setSpeakingId(key);
    // If playing original and real recorded audio exists, play it directly!
    if (!useTranslated && note.audioUrl) {
      audioElRef.current = playAudioUrl(note.audioUrl, () => setSpeakingId(null));
      return;
    }

    const targetLang = useTranslated ? displayLang : note.language;
    const spokenText = useTranslated
      ? dynamicTranslations[`${note.id}:${displayLang}`] ||
        note.translations[displayLang] ||
        note.originalTranscript
      : note.originalTranscript;

    try {
      const member = memberMap.get(note.memberId);
      const res = await fetchAs(meId, "/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: spokenText,
          language: targetLang,
          pace: seniorMode ? 0.88 : 0.96,
          memberId: member?.id, // unset for someone who was removed
          gender: member?.voiceGender || "female",
        }),
      });
      const d = await res.json();
      if (leftTabRef.current) return;
      if (d.audioUrl) {
        audioElRef.current = playAudioUrl(d.audioUrl, () => setSpeakingId(null));
        return;
      }
      speakFallback(spokenText, targetLang, seniorMode ? 0.86 : 0.96, () => setSpeakingId(null));
    } catch {
      if (!leftTabRef.current) speakFallback(spokenText, targetLang, 0.95, () => setSpeakingId(null));
    }
  }

  let lastDay = "";

  return (
    <div className="flex h-full flex-col">
      {/* Pinned top link tying chat back to the WEEKLY Sunday Radio ritual */}
      {onJumpToRadio && (
        <button
          type="button"
          onClick={onJumpToRadio}
          className="mb-3 flex shrink-0 items-center justify-between rounded-2xl border border-[#DFC9A6] bg-[#231A14] px-3.5 py-2.5 text-left text-[#FAF5EC] shadow-sm transition hover:brightness-110"
        >
          <div className="flex items-center gap-2.5">
            <Radio className="h-4 w-4 text-[#F4C465]" />
            <div>
              <p className="text-[11px] font-semibold leading-tight">
                {notes.length} voice notes queued for Sunday Radio
              </p>
              <p className="text-[10px] text-[#D9C7B2]">
                Auto-translates across 10 Indian languages &amp; English
              </p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-[#F4C465]">Radio →</span>
        </button>
      )}

      {/* Scrollable Chat Thread */}
      <div className="no-scrollbar flex-1 space-y-3 overflow-y-auto pb-4 pr-0.5">
        {notes.length === 0 && (
          <p className="pt-10 text-center text-sm text-[#6E5B4B]">No notes yet. Send the first one below.</p>
        )}
        {chronological.map((note) => {
          const member = memberMap.get(note.memberId);
          const isMine = note.memberId === senderId;
          const day = getDayBucket(note.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;

          const translated =
            dynamicTranslations[`${note.id}:${displayLang}`] ||
            note.translations[displayLang] ||
            note.originalTranscript;
          const showTranslation = displayLang !== note.language && translated !== note.originalTranscript;
          const isPlayingOrig = speakingId === `${note.id}-orig`;
          const isPlayingTr = speakingId === `${note.id}-tr`;

          return (
            <React.Fragment key={note.id}>
              {showDay && (
                <div className="flex justify-center py-1">
                  <span className="rounded-full bg-[#E8DCCA]/75 px-3 py-0.5 text-[10px] font-semibold text-[#6E5B4B]">
                    {day}
                  </span>
                </div>
              )}

              <div className={`flex gap-2 ${isMine ? "flex-row-reverse" : "flex-row"}`}>
                {!isMine && (
                  <span
                    className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold text-white shadow-sm"
                    style={{ backgroundColor: member?.accentColor || "#6E5B4B" }}
                  >
                    {member?.avatarInitials || "FM"}
                  </span>
                )}

                <div
                  className={`max-w-[82%] rounded-2xl border p-3 shadow-sm ${
                    isMine
                      ? "rounded-tr-sm border-[#C2522D]/25 bg-[#F8E7DF]"
                      : "rounded-tl-sm border-[#E8DCCA] bg-[#FFFBF4]"
                  }`}
                >
                  {/* Sender Header */}
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-[#231A14]">
                        {member?.name.split(" ")[0] || "Family"}
                      </span>
                      <span className="text-[10px] text-[#8E7A68]">{member?.city || ""}</span>
                      {String(note.language) !== "unknown" && (
                        <span className="rounded bg-[#FAF5EC] px-1.5 py-0.5 text-[9px] font-semibold text-[#6E5B4B]">
                          {LANGUAGES[note.language]?.nativeLabel || note.language}
                        </span>
                      )}
                    </div>

                    {confirmNoteId === note.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmNoteId(null);
                          onDeleteNote(note.id);
                        }}
                        className="rounded bg-[#C2522D] px-1.5 py-0.5 text-[9px] font-bold text-white"
                      >
                        Delete?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmNoteId(note.id)}
                        aria-label="Delete message"
                        className="rounded p-0.5 text-[#A99582] hover:text-[#C2522D]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* Audio Strip (Original clip or Bulbul TTS, which only speaks our languages) */}
                  {(note.audioUrl || LANGUAGES[note.language]) && (
                    <div className="mb-2 flex items-center gap-2 rounded-xl bg-white/75 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => playBubble(note, false)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#C2522D] text-white"
                        title="Play original voice"
                      >
                        {isPlayingOrig ? (
                          <Square className="h-2.5 w-2.5 fill-current" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <div className="flex flex-1 items-center gap-0.5">
                        {[32, 60, 44, 85, 52, 92, 40, 74, 36, 62, 48, 80, 38, 56].map((h, i) => (
                          <span
                            key={i}
                            className={`flex-1 rounded-full transition-all ${
                              isPlayingOrig ? "bg-[#C2522D]" : "bg-[#C2522D]/35"
                            }`}
                            style={{ height: `${Math.max(5, Math.round(h / 4.2))}px` }}
                          />
                        ))}
                      </div>
                      {note.durationSec > 0 && (
                        <span className="text-[10px] font-semibold text-[#6E5B4B]">
                          {note.durationSec}s
                        </span>
                      )}
                    </div>
                  )}

                  {/* Transcript + Auto-Translated Subtitle */}
                  <p className={`leading-relaxed text-[#231A14] ${seniorMode ? "text-sm" : "text-xs"}`}>
                    {note.originalTranscript}
                  </p>
                  {note.status === "processing" && (
                    <p className="text-xs text-[#6E5B4B]">Listening to it now</p>
                  )}
                  {note.status === "failed" && (
                    <div className="flex items-center justify-between gap-2 text-xs text-[#9F3E1E]">
                      <span>We couldn&apos;t read this one.{note.audioUrl && " Tap to listen."}</span>
                      <button
                        type="button"
                        onClick={() => onRetryNote(note.id)}
                        className="shrink-0 rounded-lg bg-[#C2522D] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                      >
                        Try again
                      </button>
                    </div>
                  )}

                  {showTranslation && (
                    <div className="mt-2 rounded-xl border border-[#2F6B55]/20 bg-[#2F6B55]/[0.06] px-2.5 py-1.5">
                      <div className="mb-0.5 flex items-center justify-between gap-2">
                        <span className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#2F6B55]">
                          {LANGUAGES[displayLang].nativeLabel} translation
                        </span>
                        <button
                          type="button"
                          onClick={() => playBubble(note, true)}
                          className="inline-flex items-center gap-0.5 text-[9px] font-bold text-[#2F6B55] hover:underline"
                        >
                          <Volume2 className="h-2.5 w-2.5" />
                          {isPlayingTr ? "Stop" : "Hear"}
                        </button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[#225241]">{translated}</p>
                    </div>
                  )}

                  {/* Footer meta */}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {note.mood && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold capitalize ${
                            MOOD_STYLE[note.mood] || MOOD_STYLE.warm
                          }`}
                        >
                          {note.mood}
                        </span>
                      )}
                      {note.status === "ready" && note.urgency === "today" && (
                        <span className="rounded-full bg-[#C2522D]/12 px-1.5 py-0.5 text-[9px] font-bold text-[#9F3E1E]">
                          In Call Radar
                        </span>
                      )}
                      {note.sourceLabel === "whatsapp" && (
                        <span className="rounded-full bg-[#E8DCCA]/80 px-1.5 py-0.5 text-[9px] font-semibold text-[#6E5B4B]">
                          WhatsApp
                        </span>
                      )}
                    </div>
                    <span className="text-[9px] text-[#8E7A68]">{formatTime(note.createdAt)}</span>
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Warm Bottom Composer */}
      <div className="shrink-0 border-t border-[#E8DCCA] bg-[#FAF5EC] pt-2.5 pb-2">
        {/* Speak as anyone, in the sample only */}
        {session.kind === "sample" && (
          <div className="no-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-[10px] font-semibold text-[#8E7A68]">As:</span>
            {members.map((m) => {
              const active = m.id === senderId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSenderId(m.id)}
                  className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                    active
                      ? "border-[#231A14] bg-[#231A14] text-[#FAF5EC]"
                      : "border-[#E8DCCA] bg-[#FFFBF4] text-[#6E5B4B]"
                  }`}
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: m.accentColor }}
                  />
                  {m.name.split(" ")[0]}
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <p className="mb-2 rounded-xl bg-[#C2522D]/10 px-2.5 py-1.5 text-[11px] text-[#9F3E1E]">
            {error}
          </p>
        )}

        {/* The key changes when the list does, so a speaker chosen for one recording can't slip to the next */}
        {unsent.map((r, i) =>
          canSend(r, meId) ? (
            <form
              key={`${unsent.length}-${i}`}
              onSubmit={(e) => {
                e.preventDefault();
                sendPayload(r, r.memberId || String(new FormData(e.currentTarget).get("speaker")));
              }}
              className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[#C2522D]/30 bg-[#FFFBF4] px-2.5 py-1.5 text-[11px] text-[#231A14]"
            >
              <span>
                Not sent yet: {r.recap ? "call recap" : "recording"}
                {memberMap.has(r.memberId) &&
                  `${r.recap ? " about" : ","} ${memberMap.get(r.memberId)!.name.split(" ")[0]}`}
                {r.durationSec > 0 && ` (${r.durationSec}s)`}
              </span>
              {!r.memberId && (
                <select
                  name="speaker"
                  required
                  defaultValue=""
                  aria-label="Who is speaking?"
                  className="min-h-9 min-w-0 flex-1 rounded-lg border border-[#E8DCCA] bg-white px-1.5"
                >
                  <option value="" disabled>
                    Who is speaking?
                  </option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="submit"
                disabled={sending || recording}
                className="shrink-0 rounded-lg bg-[#C2522D] px-2.5 py-1.5 font-semibold text-white disabled:opacity-50"
              >
                Send again
              </button>
            </form>
          ) : (
            <p
              key={`${unsent.length}-${i}`}
              className="mb-2 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-2.5 py-1.5 text-[11px] text-[#231A14]"
            >
              Someone else&apos;s recording is waiting here. Open their link on this phone, then come back to
              this tab to send it.
            </p>
          )
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPayload();
          }}
          className="flex items-center gap-1.5 rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] p-1.5 shadow-sm"
        >
          <button
            type="button"
            // In a real family the sheet asks who is speaking, because a WhatsApp clip is rarely my own
            onClick={() => (session.kind === "sample" ? fileInputRef.current?.click() : onOpenDrop())}
            disabled={sending}
            title="Attach WhatsApp .ogg / audio file"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#2F6B55] hover:bg-[#2F6B55]/10"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.ogg,.opus,.m4a,.wav,.mp3"
            className="hidden"
            onChange={handleFileAttach}
          />

          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={recording || sending}
            placeholder={
              recording
                ? `Recording ${sender?.name.split(" ")[0]}... 0:${String(seconds).padStart(2, "0")}`
                : `Message in Hindi, Kannada or Hinglish...`
            }
            className="min-w-0 flex-1 bg-transparent px-1.5 text-xs text-[#231A14] placeholder:text-[#9A8572] focus:outline-none"
          />

          <button
            type="button"
            onClick={toggleRecord}
            disabled={sending}
            title={recording ? "Stop & send voice note" : "Record voice note"}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white transition ${
              recording ? "bg-[#9F3E1E] ring-2 ring-[#C2522D]/40" : "bg-[#C2522D]"
            }`}
          >
            {recording ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>

          <button
            type="submit"
            disabled={sending || recording || !text.trim()}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#231A14] text-[#FAF5EC] disabled:opacity-35"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
