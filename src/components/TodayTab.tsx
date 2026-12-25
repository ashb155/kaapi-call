"use client";

import React, { useState } from "react";
import {
  Check,
  Clock,
  Mic,
  Phone,
  Radio,
  Sparkles,
  Volume2,
  MessageCircle,
  Loader2,
  Trash2,
} from "lucide-react";
import { getDaysUntilSundayLabel, LANGUAGES } from "@/lib/languages";
import { playAudioUrl, playBase64Audio, speakFallback } from "@/lib/audio";
import type { CallNudge, FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";

interface TodayTabProps {
  members: FamilyMember[];
  nudges: CallNudge[];
  notes: VoiceNote[];
  displayLang: SupportedLang;
  seniorMode: boolean;
  onOpenDrop: () => void;
  onJumpToRadio: () => void;
  onToggleCalled: (memberId: string, nudgeId: string, called: boolean) => void;
  onDeleteNote: (noteId: string) => void;
}

const URGENCY_META = {
  today: {
    label: "Call Today",
    bg: "bg-[#C2522D]/12",
    text: "text-[#9F3E1E]",
    dot: "bg-[#C2522D]",
  },
  soon: {
    label: "This Weekend",
    bg: "bg-[#D99429]/15",
    text: "text-[#8A5A10]",
    dot: "bg-[#D99429]",
  },
  calm: {
    label: "All Good",
    bg: "bg-[#2F6B55]/12",
    text: "text-[#225241]",
    dot: "bg-[#2F6B55]",
  },
};

export function TodayTab({
  members,
  nudges,
  notes,
  displayLang,
  seniorMode,
  onOpenDrop,
  onJumpToRadio,
  onToggleCalled,
  onDeleteNote,
}: TodayTabProps) {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [confirmNoteId, setConfirmNoteId] = useState<string | null>(null);
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const sundayLabel = getDaysUntilSundayLabel();

  async function speakText(id: string, text: string, lang: SupportedLang) {
    setSpeakingId(id);
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: lang, pace: seniorMode ? 0.88 : 0.96 }),
      });
      const data = await res.json();
      if (data.audioUrl) {
        playAudioUrl(data.audioUrl, () => setSpeakingId(null));
        return;
      }
      if (data.audioBase64) {
        playBase64Audio(data.audioBase64, () => setSpeakingId(null));
        return;
      }
      speakFallback(text, lang, seniorMode ? 0.86 : 0.96, () => setSpeakingId(null));
    } catch {
      speakFallback(text, lang, 0.95, () => setSpeakingId(null));
    }
  }

  return (
    <div className="space-y-5 pb-6">
      {/* Quick ritual bridge to Weekly Sunday Kaapi & Call */}
      <button
        type="button"
        onClick={onJumpToRadio}
        className="group flex w-full items-center justify-between rounded-2xl border border-[#DFC9A6] bg-gradient-to-r from-[#231A14] to-[#3A281E] px-4 py-3 text-left text-[#FAF5EC] shadow-sm transition hover:brightness-105"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D99429]/25 text-[#F4C465]">
            <Radio className="h-4.5 w-4.5" />
          </span>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#F4C465]">
              Weekly Ritual
            </p>
            <p className="font-display text-sm font-medium">{sundayLabel}</p>
          </div>
        </div>
        <span className="rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-medium text-[#FCEFD5] transition group-hover:bg-white/20">
          Listen →
        </span>
      </button>

      {/* Primary Action: Drop a Voice Note */}
      <button
        type="button"
        onClick={onOpenDrop}
        className="flex w-full items-center justify-between rounded-2xl border border-[#C2522D]/25 bg-[#FFFBF4] p-4 text-left shadow-sm transition hover:border-[#C2522D]/50 active:scale-[0.99]"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#C2522D] text-white shadow-md shadow-[#C2522D]/25">
            <Mic className="h-5 w-5" />
          </span>
          <div>
            <p className={`font-semibold text-[#231A14] ${seniorMode ? "text-base" : "text-sm"}`}>
              Drop a voice note
            </p>
            <p className="text-xs text-[#6E5B4B]">
              Speak or upload WhatsApp .ogg in Hindi, Kannada or Hinglish
            </p>
          </div>
        </div>
        <Sparkles className="h-4 w-4 shrink-0 text-[#D99429]" />
      </button>

      {/* Regular / Live Call Radar */}
      <section className="space-y-3">
        <div className="flex items-end justify-between px-0.5">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#C2522D] opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#C2522D]" />
              </span>
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#C2522D]">
                Live Call Radar
              </span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-[#231A14]">
              Who needs a call?
            </h2>
          </div>
          <span className="text-xs font-medium text-[#6E5B4B]">
            Updated continuously
          </span>
        </div>

        <div className="space-y-3">
          {nudges.map((nudge) => {
            const member = memberMap.get(nudge.memberId);
            if (!member) return null;
            const badge = URGENCY_META[nudge.urgency] || URGENCY_META.soon;
            const starters =
              nudge.starters[displayLang]?.length > 0
                ? nudge.starters[displayLang]
                : nudge.starters["en-IN"];

            return (
              <article
                key={nudge.id}
                className={`rounded-3xl border bg-[#FFFBF4] p-4 shadow-sm transition ${
                  nudge.calledToday
                    ? "border-[#2F6B55]/35 opacity-75"
                    : "border-[#E8DCCA]"
                }`}
              >
                {/* Header */}
                <div className="mb-2.5 flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
                      style={{ backgroundColor: member.accentColor }}
                    >
                      {member.avatarInitials}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className={`font-semibold text-[#231A14] ${seniorMode ? "text-lg" : "text-sm"}`}>
                          {member.name}
                        </h3>
                        <span className="text-xs text-[#6E5B4B]">· {member.city}</span>
                      </div>
                      <p className="text-[11px] text-[#6E5B4B]">
                        Last called {member.lastCalledDaysAgo}d ago · prefers{" "}
                        {LANGUAGES[member.preferredLang].nativeLabel}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${badge.bg} ${badge.text}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                    {nudge.calledToday ? "Called" : badge.label}
                  </span>
                </div>

                {/* Headline & Reason */}
                <p className={`font-display font-medium leading-snug text-[#231A14] ${seniorMode ? "text-xl" : "text-[17px]"}`}>
                  {nudge.headline}
                </p>
                <p className={`mt-1 leading-relaxed text-[#6E5B4B] ${seniorMode ? "text-sm" : "text-xs"}`}>
                  {nudge.reason}
                </p>

                <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-[#2F6B55]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{nudge.bestWindow}</span>
                </div>

                {/* Non-awkward starters */}
                {starters?.length > 0 && (
                  <div className="mt-3 space-y-1.5 rounded-2xl bg-[#FAF5EC] p-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#6E5B4B]">
                      <MessageCircle className="h-3 w-3 text-[#C2522D]" />
                      Skip &ldquo;had food?&rdquo; — try saying:
                    </p>
                    {starters.map((line, idx) => {
                      const speakKey = `${nudge.id}-${idx}`;
                      const isSpeaking = speakingId === speakKey;
                      return (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-2 rounded-xl bg-[#FFFBF4] px-2.5 py-2 text-xs leading-relaxed text-[#231A14]"
                        >
                          <span className={seniorMode ? "text-sm" : "text-xs"}>
                            &ldquo;{line}&rdquo;
                          </span>
                          <button
                            type="button"
                            onClick={() => speakText(speakKey, line, displayLang)}
                            title="Hear starter spoken aloud"
                            className="mt-0.5 shrink-0 rounded-lg p-1.5 text-[#C2522D] hover:bg-[#C2522D]/10"
                          >
                            {isSpeaking ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Actions */}
                <div className="mt-3 flex gap-2">
                  <a
                    href={`tel:${member.phone.replace(/\s+/g, "")}`}
                    className={`flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#2F6B55] font-semibold text-white transition hover:bg-[#245543] ${
                      seniorMode ? "py-3.5 text-base" : "py-2.5 text-xs"
                    }`}
                  >
                    <Phone className="h-4 w-4" />
                    Call {member.name.split(" ")[0]}
                  </a>
                  <button
                    type="button"
                    onClick={() => onToggleCalled(member.id, nudge.id, !nudge.calledToday)}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3.5 font-semibold transition ${
                      nudge.calledToday
                        ? "border-[#2F6B55] bg-[#2F6B55]/10 text-[#2F6B55]"
                        : "border-[#E8DCCA] bg-[#FAF5EC] text-[#6E5B4B] hover:border-[#231A14]/30"
                    } ${seniorMode ? "py-3.5 text-sm" : "py-2.5 text-xs"}`}
                  >
                    <Check className="h-4 w-4" />
                    {nudge.calledToday ? "Done" : "Called"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Incoming Week's Voice Notes (feeds Sunday Kaapi & Call) */}
      <section className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="font-display text-lg font-semibold text-[#231A14]">
            Collected for Sunday Radio
          </h3>
          <span className="rounded-full bg-[#E8DCCA]/70 px-2 py-0.5 text-[10px] font-semibold text-[#6E5B4B]">
            {notes.length} clips
          </span>
        </div>

        <div className="space-y-2">
          {notes.slice(0, 5).map((note) => {
            const member = memberMap.get(note.memberId);
            const shownText =
              note.translations[displayLang] ||
              note.englishSummary ||
              note.originalTranscript;

            return (
              <div
                key={note.id}
                className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold text-white"
                      style={{ backgroundColor: member?.accentColor || "#6E5B4B" }}
                    >
                      {member?.avatarInitials || "FM"}
                    </span>
                    <span className="text-xs font-semibold text-[#231A14]">
                      {member?.name.split(" ")[0] || "Family"}
                    </span>
                    <span className="rounded-md bg-[#FAF5EC] px-1.5 py-0.5 text-[10px] font-medium text-[#6E5B4B]">
                      {LANGUAGES[note.language]?.nativeLabel || note.language}
                    </span>
                    {note.sourceLabel === "whatsapp" && (
                      <span className="rounded-md bg-[#2F6B55]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#2F6B55]">
                        WhatsApp
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-[#8E7A68]">{note.durationSec}s</span>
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
                        aria-label="Delete voice note"
                        className="rounded p-1 text-[#A99582] hover:bg-[#C2522D]/10 hover:text-[#C2522D]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
                <p className={`leading-relaxed text-[#3A281A] ${seniorMode ? "text-sm" : "text-xs"}`}>
                  {shownText}
                </p>
                {displayLang !== note.language && (
                  <p className="mt-1 line-clamp-1 text-[11px] italic text-[#8E7A68]">
                    Original: {note.originalTranscript}
                  </p>
                )}
                {note.audioUrl && (
                  <audio
                    src={note.audioUrl}
                    controls
                    preload="metadata"
                    className="mt-2 h-8 w-full"
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
