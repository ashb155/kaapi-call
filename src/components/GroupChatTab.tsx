"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BellPlus,
  CheckCheck,
  Loader2,
  Mic,
  Paperclip,
  Radio,
  Search,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { LANGUAGES } from "@/lib/languages";
import { playAudioUrl, speakFallback } from "@/lib/audio";
import { fetchAs, newId, useDraft, useGone, whyFailed } from "@/lib/drafts";
import {
  dropNote,
  isSending,
  keepNote,
  othersNotes,
  sendNote,
  sendWords,
  tooBig,
  waitingNotes,
  type UnsentRecording,
} from "@/lib/note-box";
import { longest, TOO_LONG, whyStopped } from "@/lib/note-length";
import { useUnsent } from "@/lib/phone-store";
import { translateOnce } from "@/lib/translate-once";
import type { Session } from "@/lib/session";
import { TOO_BIG, type FamilyMember, type SupportedLang, type VoiceNote } from "@/lib/types";
import { clock, recordClip, RECORDER_ERRORS, useRecorder, useRest } from "@/lib/use-recorder";
import { ListenHere } from "./AfterCall";
import { Problem, useProblem } from "./Message";
import { QUIET, SAMPLE_TAG, SAMPLE_VOICE } from "./RadarCard";
import { OnlyHere, RemoveButton } from "./RemoveButton";
import { MemberAvatar } from "./MemberAvatar";

interface GroupChatTabProps {
  session: Session;
  members: FamilyMember[];
  notes: VoiceNote[];
  displayLang: SupportedLang;
  seniorMode: boolean;
  onMessageCreated: (notes: VoiceNote[], msg: string) => void;
  onDeleteNote: (noteId: string) => void;
  onRetryNote: (noteId: string) => void;
  onNotSent: () => void; // a recording is kept, and this tab can't say so because it has closed
  onOpenDrop: () => void;
  onJumpToRadio?: () => void; // left out when there is no radio
  onNotesUpdated?: (notes: VoiceNote[]) => void;
  onRemindFromNote?: (note: VoiceNote) => void;
}

const MOOD_STYLE: Record<string, string> = {
  tired: "bg-[#C2522D]/12 text-[#9F3E1E]",
  worried: "bg-[#C2522D]/12 text-[#9F3E1E]",
  celebrating: "bg-[#D99429]/18 text-[#6B4212]",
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
  onNotSent,
  onOpenDrop,
  onJumpToRadio,
  onNotesUpdated,
  onRemindFromNote,
}: GroupChatTabProps) {
  const meId = session.memberId;
  useUnsent();
  const waiting = waitingNotes(meId);
  const [senderId, setSenderId] = useState(meId);
  const [text, setText] = useDraft(meId, "group");
  const rec = useRecorder({ maxSeconds: longest(session.kind) });
  const recording = rec.state === "recording";
  const [resting, rest] = useRest();
  const [sending, setSending] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [confirmNoteId, setConfirmNoteId] = useState<string | null>(null);
  const [error, setError, tries] = useProblem();
  const [failedId, setFailedId] = useState(""); // the recording `error` is about, or "words", if it is about one
  function problemWith(text: string, about = "") {
    setError(text);
    setFailedId(about);
  }
  const [dynamicTranslations, setDynamicTranslations] = useState<Record<string, string>>({});
  const [notTranslated, setNotTranslated] = useState<Record<string, boolean>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMemberId, setFilterMemberId] = useState("");
  const [filterMood, setFilterMood] = useState("");
  const [togglingHeardId, setTogglingHeardId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composer = useRef<HTMLDivElement | null>(null);
  const stopTapped = useRef(false);
  const recordButton = useRef<HTMLButtonElement | null>(null);
  const leftTabRef = useGone();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const hasActiveFilter = Boolean(searchQuery.trim() || filterMemberId || filterMood);
  // Show chat oldest -> newest
  const chronological = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...notes].reverse().filter((n) => {
      if (filterMemberId && n.memberId !== filterMemberId) return false;
      if (filterMood && n.mood !== filterMood) return false;
      if (!q) return true;
      const name = memberMap.get(n.memberId)?.name.toLowerCase() ?? "";
      const tr = Object.values(n.translations ?? {}).join(" ").toLowerCase();
      return (
        n.originalTranscript.toLowerCase().includes(q) ||
        n.englishSummary.toLowerCase().includes(q) ||
        name.includes(q) ||
        tr.includes(q)
      );
    });
  }, [notes, searchQuery, filterMemberId, filterMood, memberMap]);
  const sender = memberMap.get(senderId) || members[0];

  async function handleToggleHeard(noteId: string) {
    if (togglingHeardId === noteId) return;
    setTogglingHeardId(noteId);
    try {
      const res = await fetchAs(senderId, `/api/voice-note/${noteId}/heard`, { method: "POST" });
      const d = await res.json();
      if (!res.ok || !Array.isArray(d.notes)) throw new Error();
      onNotesUpdated?.(d.notes);
    } catch {
      problemWith("Couldn't update that right now. Please try again.");
    } finally {
      setTogglingHeardId(null);
    }
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    composer.current?.scrollIntoView({ behavior: "smooth", block: "end" }); // with the Send of what wasn't sent
  }, [chronological.length, waiting.length, failedId]);

  function translate(note: VoiceNote, again = false) {
    const cacheKey = `${note.id}:${displayLang}`;
    setNotTranslated((prev) => ({ ...prev, [cacheKey]: false }));
    const from = String(note.language) === "unknown" ? "auto" : note.language;
    translateOnce(note.originalTranscript, from, displayLang, again)
      .then((translated) => setDynamicTranslations((prev) => ({ ...prev, [cacheKey]: translated })))
      .catch(() => setNotTranslated((prev) => ({ ...prev, [cacheKey]: true })));
  }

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

    missing.slice(0, 6).forEach((note) => translate(note));
  }, [displayLang, notes]);

  useEffect(() => {
    return () => {
      if (audioElRef.current) audioElRef.current.pause();
    };
  }, []);

  async function sendText() {
    if (!text.trim()) return;
    setSending(true);
    setError(null);
    rec.clear();
    try {
      const d = await sendWords(meId, "group", sender.id, sender.preferredLang);
      if (d) onMessageCreated(d.notes, `Sent as ${sender.name.split(" ")[0]}`);
    } catch (err) {
      problemWith(whyFailed(err, "Couldn't send."), "words");
    } finally {
      setSending(false);
    }
  }

  async function sendRecording(recording: UnsentRecording) {
    setError(null);
    if (!memberMap.has(recording.memberId)) {
      keepNote(recording);
      problemWith("Choose who is speaking first. The recording is kept.", recording.id);
      return;
    }
    rec.clear();
    try {
      const d = await sendNote(recording);
      if (d) onMessageCreated(d.notes, "Saved. Listening to it now.");
    } catch (err) {
      problemWith(whyFailed(err, "Couldn't send."), recording.id);
      if (leftTabRef.current) onNotSent();
    }
  }

  async function record() {
    stopTapped.current = false;
    const clip = await recordClip(rec);
    if (!clip) return;
    rest();
    setError(null);
    const recording: UnsentRecording = {
      id: newId(),
      audioBlob: clip.blob,
      filename: "group-voice.webm",
      sourceLabel: "mic",
      durationSec: clip.seconds,
      memberId: sender.id,
      meId,
    };
    // Only a tap on Stop sends it. If the limit, a phone call or leaving this tab ended it, it waits in the list.
    if (stopTapped.current) return sendRecording(recording);
    keepNote(recording);
    if (leftTabRef.current) onNotSent();
    else problemWith(`${whyStopped(session.kind, clip.seconds)} Tap Send below.`, recording.id);
  }

  function handleFileAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    sendRecording({
      id: newId(),
      audioBlob: file,
      filename: file.name,
      sourceLabel: "whatsapp",
      durationSec: 0,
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
  // An old message goes only once a new recording really starts, not with a stray tap on the button
  const problem =
    !recording &&
    ((rec.error && RECORDER_ERRORS[rec.error]) ||
      (rec.state === "stopped" && !rec.blob && "Nothing was recorded. Please try again.") ||
      // It may have turned up since
      ((!failedId || (failedId === "words" ? text.trim() !== "" : waiting.some((r) => r.id === failedId))) && error));

  return (
    <div className="flex h-full flex-col">
      {/* Pinned top link tying chat back to the WEEKLY Sunday Radio ritual */}
      {onJumpToRadio && (
        <button
          type="button"
          onClick={onJumpToRadio}
          className="mb-3 flex shrink-0 items-center justify-between rounded-2xl border border-[#3B2E25] bg-[#241B15] px-3.5 py-2.5 text-left text-[#FAF5EC] transition hover:bg-[#2F241C]"
        >
          <div className="flex items-center gap-2.5">
            <Radio className="h-4 w-4 text-[#EAB85E]" />
            <div>
              <p className="text-[11px] font-semibold leading-tight">
                {session.kind === "sample"
                  ? `${notes.filter((n) => n.status === "ready").length} voice notes queued for Sunday Radio`
                  : "Your family's radio"}
              </p>
              <p className="text-[10px] text-[#D9C7B2]">
                {session.kind === "sample" ? "Auto-translates across 10 Indian languages & English" : "Real recordings from the last 7 days"}
              </p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-[#EAB85E]">Radio →</span>
        </button>
      )}

      {/* Compact search & filter controls */}
      {notes.length > 0 && (
        <div className="mb-2.5 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold transition ${
                hasActiveFilter || showFilters
                  ? "border-[#231A14] bg-[#231A14] text-[#FAF5EC]"
                  : "border-[#E8DCCA] bg-[#FFFBF4] text-[#6E5B4B]"
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              {hasActiveFilter ? `Filtered (${chronological.length})` : "Filter notes"}
            </button>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setFilterMemberId("");
                  setFilterMood("");
                }}
                className="inline-flex min-h-9 items-center gap-1 rounded-xl px-2 text-[11px] font-semibold text-[#9F3E1E]"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>
          {showFilters && (
            <div className="space-y-2 rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-2.5">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes, names, or translations..."
                aria-label="Search voice notes"
                className="min-h-10 w-full rounded-xl border border-[#E8DCCA] bg-[#FAF6EE] px-3 text-xs text-[#231A14] focus:border-[#2F6B55] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                <select
                  value={filterMemberId}
                  onChange={(e) => setFilterMemberId(e.target.value)}
                  aria-label="Filter by family member"
                  className="min-h-9 rounded-xl border border-[#E8DCCA] bg-[#FAF6EE] px-2.5 text-[11px] font-medium text-[#231A14]"
                >
                  <option value="">Everyone</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name.split(" ")[0]}
                    </option>
                  ))}
                </select>
                <select
                  value={filterMood}
                  onChange={(e) => setFilterMood(e.target.value)}
                  aria-label="Filter by mood"
                  className="min-h-9 rounded-xl border border-[#E8DCCA] bg-[#FAF6EE] px-2.5 text-[11px] font-medium text-[#231A14]"
                >
                  <option value="">All moods</option>
                  <option value="warm">Warm</option>
                  <option value="worried">Worried</option>
                  <option value="tired">Tired</option>
                  <option value="celebrating">Celebrating</option>
                  <option value="nostalgic">Nostalgic</option>
                </select>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Scrollable Chat Thread */}
      <div className="no-scrollbar flex-1 space-y-3 overflow-y-auto pb-4 pr-0.5">
        {notes.length === 0 && (
          <p className="pt-10 text-center text-sm text-[#6E5B4B]">No notes yet. Send the first one below.</p>
        )}
        {notes.length > 0 && chronological.length === 0 && (
          <p className="pt-8 text-center text-xs text-[#6E5B4B]">No notes match this filter.</p>
        )}
        {chronological.map((note) => {
          const member = memberMap.get(note.memberId);
          const isMine = note.memberId === senderId;
          const day = getDayBucket(note.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;

          const cacheKey = `${note.id}:${displayLang}`;
          const translated =
            dynamicTranslations[cacheKey] || note.translations[displayLang] || note.originalTranscript;
          const showTranslation = displayLang !== note.language && translated !== note.originalTranscript;
          const couldNotTranslate =
            notTranslated[cacheKey] && !dynamicTranslations[cacheKey] && !note.translations[displayLang];
          // Nobody's own voice, so it says so
          const aiVoice = !note.audioUrl ? "AI voice" : note.sourceMode === "demo" ? SAMPLE_VOICE : null;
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
                  <MemberAvatar member={member} className="mt-1 h-8 w-8 rounded-xl" />
                )}

                <div
                  className={`max-w-[82%] rounded-2xl border p-3 ${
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
                      {session.kind === "sample" && <span className={SAMPLE_TAG}>Sample</span>}
                      <span className="text-[10px] text-[#6E5B4B]">{member?.city || ""}</span>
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
                        className="-my-2.5 min-h-11 shrink-0 rounded-xl bg-[#C2522D] px-3 text-xs font-bold text-white"
                      >
                        Delete?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmNoteId(note.id)}
                        aria-label="Delete message"
                        className="-my-2.5 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#6E5B4B] hover:text-[#9F3E1E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Audio Strip (Original clip or Bulbul TTS, which only speaks our languages) */}
                  {(note.audioUrl || LANGUAGES[note.language]) && (
                    <div className="mb-2 flex items-center gap-2 rounded-xl bg-white/75 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => playBubble(note, false)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#C2522D] text-white"
                        title={aiVoice ? `Play. ${aiVoice}` : "Play original voice"}
                        aria-label={aiVoice ? `Play. ${aiVoice}` : "Play original voice"}
                      >
                        {isPlayingOrig ? (
                          <Square className="h-3.5 w-3.5 fill-current" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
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
                      {aiVoice && <span className="max-w-24 text-xs text-[#6E5B4B]">{aiVoice}</span>}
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
                      <span>
                        {note.failReason === "too_long" ? TOO_LONG : "We couldn't read this one."}
                        {note.audioUrl && " Tap to listen."}
                      </span>
                      {note.failReason !== "too_long" && (
                        <button
                          type="button"
                          onClick={() => onRetryNote(note.id)}
                          className="shrink-0 min-h-11 rounded-xl bg-[#C2522D] px-3 text-xs font-semibold text-white"
                        >
                          Try again
                        </button>
                      )}
                    </div>
                  )}

                  {couldNotTranslate && (
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[#6E5B4B]">
                      <span>We couldn&apos;t translate this into {LANGUAGES[displayLang].label}.</span>
                      <button type="button" onClick={() => translate(note, true)} className={`${QUIET} shrink-0`}>
                        Try again
                      </button>
                    </div>
                  )}
                  {showTranslation && (
                    <div className="mt-2 rounded-xl border border-[#2F6B55]/20 bg-[#2F6B55]/[0.06] px-2.5 py-1.5">
                      <div className="mb-0.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#2F6B55]">
                          {LANGUAGES[displayLang].nativeLabel} translation
                        </span>
                        <button
                          type="button"
                          onClick={() => playBubble(note, true)}
                          className="-my-2 -mr-1 inline-flex min-h-11 min-w-11 items-center justify-center gap-1 text-xs font-bold text-[#2F6B55] hover:underline"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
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
                      {note.urgency === "today" && (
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
                    <span className="text-[9px] text-[#6E5B4B]">{formatTime(note.createdAt)}</span>
                  </div>

                  {/* Quiet actions: Heard acknowledgment + 1-tap Remind */}
                  {note.status === "ready" && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#E8DCCA]/60 pt-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleHeard(note.id)}
                        disabled={togglingHeardId === note.id}
                        aria-pressed={(note.heardBy ?? []).includes(senderId)}
                        className={`inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition ${
                          (note.heardBy ?? []).includes(senderId)
                            ? "bg-[#2F6B55]/12 text-[#225241]"
                            : "text-[#6E5B4B] hover:bg-[#E8DCCA]/50"
                        }`}
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        {(note.heardBy ?? []).length > 0
                          ? `Heard by ${(note.heardBy ?? [])
                              .map((id) => memberMap.get(id)?.name.split(" ")[0])
                              .filter(Boolean)
                              .join(", ")}`
                          : "Mark heard"}
                      </button>
                      {onRemindFromNote && !isMine && (
                        <button
                          type="button"
                          onClick={() => onRemindFromNote(note)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#6E5B4B] hover:bg-[#E8DCCA]/50 hover:text-[#231A14]"
                        >
                          <BellPlus className="h-3.5 w-3.5" />
                          Remind
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Warm Bottom Composer */}
      <div ref={composer} className="shrink-0 scroll-mb-[4.25rem] border-t border-[#E8DCCA] bg-[#FAF6EE] pt-2.5 pb-2 md:scroll-mb-0">
        {/* Speak as anyone, in the sample only */}
        {session.kind === "sample" && (
          <div className="no-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-xs font-semibold text-[#6E5B4B]">Sample people. Speak as:</span>
            {members.map((m) => {
              const active = m.id === senderId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSenderId(m.id)}
                  className={`flex min-h-11 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition ${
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

        {problem && (
          <Problem key={tries} className="mb-2 rounded-xl bg-[#C2522D]/10 px-2.5 py-1.5 text-[#9F3E1E]">{problem}</Problem>
        )}

        {waiting.map((r) => {
          const speaker = memberMap.get(r.memberId);
          const now = isSending(r.id);
          return (
            <form
              key={r.id}
              onSubmit={(e) => {
                e.preventDefault();
                const chosen = new FormData(e.currentTarget).get("speaker");
                sendRecording(chosen ? { ...r, memberId: String(chosen) } : r);
              }}
              className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-[#C2522D]/30 bg-[#FFFBF4] px-2.5 py-2 text-sm text-[#231A14]"
            >
              <p className="basis-full break-words">
                {now ? "Sending: " : "Not sent yet: "}recording
                {speaker && `, ${speaker.name.split(" ")[0]}`}
                {r.durationSec > 0 && ` (${clock(r.durationSec)})`}
                {r.text && <span className="block text-[#6E5B4B]">{r.text}</span>}
              </p>
              {tooBig(r) && <p className="basis-full font-semibold text-[#8A3416]">{TOO_BIG} You can still play it here.</p>}
              <OnlyHere id={r.id} />
              {!speaker && !tooBig(r) && (
                <select
                  name="speaker"
                  required
                  defaultValue=""
                  aria-label="Who is speaking?"
                  className="min-h-11 min-w-0 basis-full rounded-lg border border-[#E8DCCA] bg-white px-1.5 text-base"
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
              <ListenHere clip={r.audioBlob} />
              {!now && <RemoveButton onRemove={() => dropNote(r.id)} next={() => recordButton.current} />}
              {!tooBig(r) && (
                <button
                  type="submit"
                  disabled={now || recording}
                  className="min-h-11 flex-1 rounded-xl bg-[#C2522D] px-4 font-semibold text-white disabled:opacity-50"
                >
                  {now ? "Sending..." : "Send"}
                </button>
              )}
            </form>
          );
        })}
        {session.kind === "sample" && (
          <p className="mb-1.5 text-xs text-[#6E5B4B]">In a sample you can record up to 25 seconds.</p>
        )}
        {othersNotes(meId) && (
          <p className="mb-2 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-2.5 py-1.5 text-sm text-[#231A14]">
            Someone else&apos;s recording is waiting on this phone. Open their link here to send it.
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendText();
          }}
          className="flex items-center gap-1.5 rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] p-1.5"
        >
          <button
            type="button"
            // In a real family the sheet asks who is speaking, because a WhatsApp clip is rarely my own
            onClick={() => (session.kind === "sample" ? fileInputRef.current?.click() : onOpenDrop())}
            disabled={sending || recording}
            title="Attach WhatsApp .ogg / audio file"
            aria-label="Attach a recording"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#2F6B55] hover:bg-[#2F6B55]/10 disabled:opacity-35"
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
            aria-label="Type a message"
            placeholder={rec.finishing ? "Finishing" : recording ? `Recording ${clock(rec.seconds)}` : "Type a message"}
            className="min-h-11 min-w-0 flex-1 bg-transparent px-1.5 text-base text-[#231A14] focus:outline-none"
          />

          <button
            ref={recordButton}
            type="button"
            onClick={() => {
              if (!recording) return record();
              stopTapped.current = true;
              rec.stop();
            }}
            disabled={sending || resting || rec.finishing}
            title={recording ? "Stop & send voice note" : "Record voice note"}
            aria-label={rec.finishing ? "Finishing" : recording ? "Stop and send" : "Record a voice note"}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white transition disabled:opacity-35 ${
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
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#231A14] text-[#FAF5EC] disabled:opacity-35"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
