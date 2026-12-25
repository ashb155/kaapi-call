"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  CalendarPlus,
  Check,
  Clock,
  Loader2,
  MessageCircle,
  Mic,
  Phone,
  Plus,
  Radio,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";
import { getDaysUntilSundayLabel, LANGUAGES } from "@/lib/languages";
import { playAudioUrl, playBase64Audio, speakFallback } from "@/lib/audio";
import { draftOf, fetchAs, saveDraft, useDraft, useGone, type UnsentRecording } from "@/lib/drafts";
import { translateOnce } from "@/lib/translate-once";
import { downloadReminderIcs, formatReminderWhen } from "@/lib/reminders";
import { canUse } from "@/lib/features";
import { AskFamilyBar } from "./AskFamilyBar";
import type { Session } from "@/lib/session";
import type {
  BackendStats,
  CallNudge,
  CallReminder,
  FamilyMember,
  SupportedLang,
  VoiceNote,
} from "@/lib/types";

interface TodayTabProps {
  session: Session;
  members: FamilyMember[];
  nudges: CallNudge[];
  notes: VoiceNote[];
  reminders: CallReminder[];
  stats: BackendStats | null;
  displayLang: SupportedLang;
  seniorMode: boolean;
  onOpenDrop: () => void;
  onJumpToRadio?: () => void; // left out when there is no radio
  onToggleCalled: (memberId: string, nudgeId: string, called: boolean) => void;
  onDeleteNote: (noteId: string) => void;
  onRetryNote: (noteId: string) => void;
  onRemindersChanged: (reminders: CallReminder[], msg: string) => void;
  onRecapSaved: (data: {
    members: FamilyMember[];
    nudges: CallNudge[];
    reminders: CallReminder[];
    stats: BackendStats;
    msg: string;
  }) => void;
  onNotSent: (recording: UnsentRecording) => void;
  onError?: (msg: string) => void;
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
  session,
  members,
  nudges,
  notes,
  reminders,
  stats,
  displayLang,
  seniorMode,
  onOpenDrop,
  onJumpToRadio,
  onToggleCalled,
  onDeleteNote,
  onRetryNote,
  onRemindersChanged,
  onRecapSaved,
  onNotSent,
  onError,
}: TodayTabProps) {
  const meId = session.memberId;
  const gone = useGone();
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [confirmNoteId, setConfirmNoteId] = useState<string | null>(null);
  const [dynamicStarters, setDynamicStarters] = useState<Record<string, string[]>>({});

  // Reminder creation form
  const [showAddRem, setShowAddRem] = useState(false);
  const [remMemberId, setRemMemberId] = useState("");
  const [remTitle, setRemTitle] = useDraft(meId, "reminder");
  const [remWhen, setRemWhen] = useState<"today" | "tomorrow" | "sunday" | "custom">("today");
  const [remCustomAt, setRemCustomAt] = useState("");
  const [remRecurrence, setRemRecurrence] = useState<CallReminder["recurrence"]>("once");
  const [savingRem, setSavingRem] = useState(false);

  // Post-call recap state
  const [recapMemberId, setRecapMemberId] = useState<string | null>(null);
  const [recapText, setRecapText] = useDraft(meId, `recap:${recapMemberId}`);
  const [recapRecording, setRecapRecording] = useState(false);
  const [recapSaving, setRecapSaving] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Leaving mid-recording: stopping turns the microphone off and sends what was said
  useEffect(
    () => () => {
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    },
    []
  );

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const others = members.filter((m) => m.id !== session.memberId); // I never need to call myself
  const remMember = others.find((m) => m.id === remMemberId) ?? others[0];
  const sundayLabel = getDaysUntilSundayLabel();
  const uniqueCities = new Set(notes.map((n) => memberMap.get(n.memberId)?.city).filter(Boolean)).size;
  const reached = stats?.membersReachedThisWeek ?? 0;
  const totalMembers = stats?.totalMembers ?? others.length;
  const rhythmPct = Math.round((reached / Math.max(1, totalMembers)) * 100);
  const pendingReminders = reminders.filter((r) => r.status !== "done");
  // Real-data overdue suggestions directly from members' lastCalledDaysAgo vs targetEveryDays
  const overdueMembers = others.filter(
    (m) =>
      m.lastCalledDaysAgo >= (m.targetEveryDays || 4) &&
      !pendingReminders.some((r) => r.memberId === m.id)
  );

  // Live on-demand translation of Call Radar starters across all 10 Indian languages
  useEffect(() => {
    if (displayLang === "en-IN") return;
    nudges.slice(0, 6).forEach((nudge) => {
      const key = `${nudge.id}:${displayLang}`;
      if ((nudge.starters[displayLang] ?? []).length > 0 || dynamicStarters[key]) return;
      const base = nudge.starters["en-IN"] || [];
      if (!base.length) return;
      Promise.all(
        base.map((line) => translateOnce(line, "en-IN", displayLang).catch(() => line))
      ).then((translated) => {
        setDynamicStarters((prev) => ({ ...prev, [key]: translated }));
      });
    });
  }, [displayLang, nudges]);

  async function speakText(
    id: string,
    text: string,
    lang: SupportedLang,
    gender: "female" | "male" = "female"
  ) {
    setSpeakingId(id);
    try {
      const res = await fetchAs(meId, "/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          language: lang,
          pace: seniorMode ? 0.88 : 0.96,
          gender,
        }),
      });
      const data = await res.json();
      if (gone.current) return;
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
      if (!gone.current) speakFallback(text, lang, 0.95, () => setSpeakingId(null));
    }
  }

  async function handleAddReminder() {
    if (!remTitle.trim()) return;
    setSavingRem(true);
    try {
      let due = new Date();
      if (remWhen === "custom" && remCustomAt) {
        const parsed = new Date(remCustomAt);
        if (!Number.isNaN(parsed.getTime())) due = parsed;
      } else if (remWhen === "today") {
        due.setHours(Math.max(due.getHours() + 1, 19), 0, 0, 0);
      } else if (remWhen === "tomorrow") {
        due.setDate(due.getDate() + 1);
        due.setHours(9, 30, 0, 0);
      } else {
        const daysToSun = (7 - due.getDay()) % 7 || 7;
        due.setDate(due.getDate() + daysToSun);
        due.setHours(10, 0, 0, 0);
      }
      const res = await fetchAs(meId, "/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: remMember?.id,
          title: remTitle.trim(),
          dueAt: due.toISOString(),
          recurrence: remRecurrence,
        }),
      });
      const d = await res.json();
      if (res.ok && Array.isArray(d.reminders)) {
        onRemindersChanged(d.reminders, "Reminder scheduled!");
        setRemTitle("");
        setRemCustomAt("");
        setShowAddRem(false);
      } else {
        onError?.(d.error || "Could not save reminder.");
      }
    } catch {
      onError?.("Network error while saving reminder.");
    } finally {
      setSavingRem(false);
    }
  }

  async function quickScheduleOverdue(member: FamilyMember) {
    try {
      const due = new Date();
      due.setHours(Math.max(due.getHours() + 1, 19), 0, 0, 0);
      const firstName = member.name.split(" ")[0];
      const res = await fetchAs(meId, "/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: member.id,
          title: member.neverCalled
            ? `Catch up with ${firstName}`
            : `Catch up with ${firstName} (${member.lastCalledDaysAgo}d since last call)`,
          dueAt: due.toISOString(),
          recurrence: "weekly",
        }),
      });
      const d = await res.json();
      if (res.ok && Array.isArray(d.reminders)) {
        onRemindersChanged(d.reminders, `Added weekly reminder for ${firstName}!`);
      } else {
        onError?.(d.error || "Could not schedule reminder.");
      }
    } catch {
      onError?.("Network error while scheduling reminder.");
    }
  }

  async function handleReminderAction(
    id: string,
    action: "done" | "snooze" | "delete"
  ) {
    try {
      if (action === "delete") {
        const res = await fetchAs(meId, `/api/reminders/${id}`, { method: "DELETE" });
        const d = await res.json();
        if (res.ok && Array.isArray(d.reminders)) {
          onRemindersChanged(d.reminders, "Reminder removed");
        } else {
          onError?.(d.error || "Could not delete reminder.");
        }
        return;
      }

      const res = await fetchAs(meId, `/api/reminders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "snooze" ? { status: "pending", snoozeHours: 3 } : { status: "done" }
        ),
      });
      const d = await res.json();
      if (res.ok && Array.isArray(d.reminders)) {
        onRemindersChanged(
          d.reminders,
          action === "snooze" ? "Snoozed for 3 hours" : "Reminder checked off!"
        );
      } else {
        onError?.(d.error || "Could not update reminder.");
      }
    } catch {
      onError?.("Network error while updating reminder.");
    }
  }

  function closeRecap(memberId: string) {
    saveDraft(meId, `recap:${memberId}`, "");
    setRecapMemberId((open) => (open === memberId ? null : open));
  }

  async function submitRecap(memberId: string, audioBlob?: Blob) {
    const text = draftOf(meId, `recap:${memberId}`).trim(); // as it is now, not when the recording began
    if (!text && !audioBlob?.size) return onError?.("Record or type what you talked about first.");
    setRecapSaving(true);
    try {
      const fd = new FormData();
      fd.append("memberId", memberId);
      if (audioBlob) fd.append("file", audioBlob, "recap.webm");
      if (text) fd.append("text", text);
      const res = await fetchAs(meId, "/api/calls/recap", { method: "POST", body: fd });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      onRecapSaved({
        members: d.members,
        nudges: d.nudges,
        reminders: d.reminders,
        stats: d.stats,
        msg: `Saved recap & set follow-up reminder in ${d.followUpDays}d!`,
      });
      closeRecap(memberId);
    } catch {
      if (!audioBlob) return onError?.("Your recap wasn't saved. Please try again.");
      onNotSent({
        meId,
        memberId,
        audioBlob,
        filename: "recap.webm",
        sourceLabel: "mic",
        durationSec: 0,
        text,
        recap: true,
      });
      closeRecap(memberId);
    } finally {
      setRecapSaving(false);
    }
  }

  async function toggleRecapMic(memberId: string) {
    if (recapRecording) {
      recorderRef.current?.stop();
      setRecapRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (gone.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        submitRecap(memberId, blob);
      };
      recorderRef.current = rec;
      rec.start();
      setRecapRecording(true);
    } catch {
      // ignore if mic blocked; user can type
    }
  }

  return (
    <div className="space-y-5 pb-6">
      {/* Ask Your Family (Sarvam 105B semantic search across notes, recaps & memories) */}
      {canUse(session, "ask", "view") && (
        <AskFamilyBar meId={meId} displayLang={displayLang} seniorMode={seniorMode} />
      )}

      {/* Daily Call Rhythm Tracker */}
      <div className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3.5 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#2F6B55]">
              Daily Tracking · Weekly Goal
            </p>
            <p className="font-display text-base font-semibold text-[#231A14]">
              {reached} of {totalMembers} reached this week
            </p>
          </div>
          <span className="rounded-full bg-[#2F6B55]/12 px-2.5 py-1 text-[11px] font-bold text-[#2F6B55]">
            {rhythmPct}%
          </span>
        </div>
        <div className="mb-2.5 h-2 w-full overflow-hidden rounded-full bg-[#EFE6D8]">
          <div
            className="h-full rounded-full bg-[#2F6B55] transition-all duration-500"
            style={{ width: `${Math.min(100, rhythmPct)}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {others.map((m) => {
            const recent = !m.neverCalled && m.lastCalledDaysAgo <= 2;
            const overdue = m.lastCalledDaysAgo >= 5;
            return (
              <span
                key={m.id}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  recent
                    ? "border-[#2F6B55]/30 bg-[#2F6B55]/10 text-[#225241]"
                    : overdue
                      ? "border-[#C2522D]/30 bg-[#C2522D]/10 text-[#9F3E1E]"
                      : "border-[#E8DCCA] bg-[#FAF5EC] text-[#6E5B4B]"
                }`}
              >
                <span className="font-bold">{m.name.split(" ")[0]}</span>
                <span>
                  {m.neverCalled ? "not yet" : m.lastCalledDaysAgo === 0 ? "today" : `${m.lastCalledDaysAgo}d`}
                </span>
              </span>
            );
          })}
        </div>
      </div>

      {/* Strictly WEEKLY Sunday Radio collecting pill */}
      {onJumpToRadio && (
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
                Weekly Ritual · {notes.length} clips · {uniqueCities || 1} cities
              </p>
              <p className="font-display text-sm font-medium">{sundayLabel}</p>
            </div>
          </div>
          <span className="rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-medium text-[#FCEFD5] transition group-hover:bg-white/20">
            Preview →
          </span>
        </button>
      )}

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
              {onJumpToRadio
                ? "Updates reminders today & collects for Sunday's radio"
                : "Your family can hear it and see who to call"}
            </p>
          </div>
        </div>
        <Sparkles className="h-4 w-4 shrink-0 text-[#D99429]" />
      </button>

      {/* Daily Reminders Scheduler */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1.5">
            <Bell className="h-4 w-4 text-[#D99429]" />
            <h2 className="font-display text-lg font-semibold text-[#231A14]">
              Daily Reminders
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowAddRem((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-[#231A14] px-2.5 py-1 text-[10px] font-semibold text-[#FAF5EC]"
          >
            <Plus className="h-3 w-3" />
            Add
          </button>
        </div>

        {showAddRem && (
          <div className="space-y-2 rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] p-3">
            <input
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="What do you want to ask about?"
              className="w-full rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-2 text-xs focus:border-[#2F6B55] focus:outline-none"
            />
            <div className="grid grid-cols-3 gap-1.5">
              <select
                value={remMember?.id ?? ""}
                onChange={(e) => setRemMemberId(e.target.value)}
                className="rounded-lg border border-[#E8DCCA] bg-[#FAF5EC] px-2 py-1.5 text-[11px]"
              >
                {others.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name.split(" ")[0]}
                  </option>
                ))}
              </select>
              <select
                value={remWhen}
                onChange={(e) =>
                  setRemWhen(e.target.value as "today" | "tomorrow" | "sunday" | "custom")
                }
                className="rounded-lg border border-[#E8DCCA] bg-[#FAF5EC] px-2 py-1.5 text-[11px]"
              >
                <option value="today">Today evening</option>
                <option value="tomorrow">Tomorrow 9:30</option>
                <option value="sunday">This Sunday</option>
                <option value="custom">Custom date/time</option>
              </select>
              <select
                value={remRecurrence}
                onChange={(e) => setRemRecurrence(e.target.value as CallReminder["recurrence"])}
                className="rounded-lg border border-[#E8DCCA] bg-[#FAF5EC] px-2 py-1.5 text-[11px]"
              >
                <option value="once">Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            {remWhen === "custom" && (
              <input
                type="datetime-local"
                value={remCustomAt}
                onChange={(e) => setRemCustomAt(e.target.value)}
                className="w-full rounded-xl border border-[#E8DCCA] bg-[#FAF5EC] px-3 py-1.5 text-xs focus:border-[#2F6B55] focus:outline-none"
              />
            )}
            <button
              type="button"
              onClick={handleAddReminder}
              disabled={savingRem}
              className="w-full rounded-xl bg-[#2F6B55] py-2 text-xs font-semibold text-white"
            >
              {savingRem ? "Saving..." : "Save Reminder"}
            </button>
          </div>
        )}

        {/* Real-data overdue suggestions from members' call history */}
        {overdueMembers.length > 0 && (
          <div className="space-y-1.5">
            {overdueMembers.map((om) => (
              <div
                key={om.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-[#D99429]/55 bg-[#D99429]/[0.07] px-3 py-2 text-xs"
              >
                <span className="text-[#6B4212]">
                  <strong>{om.name.split(" ")[0]}</strong> is overdue ({om.lastCalledDaysAgo}d / goal{" "}
                  {om.targetEveryDays || 4}d)
                </span>
                <button
                  type="button"
                  onClick={() => quickScheduleOverdue(om)}
                  className="shrink-0 rounded-full bg-[#D99429] px-2.5 py-1 text-[10px] font-bold text-white"
                >
                  + Remind
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {pendingReminders.length === 0 ? (
            <p className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-3 text-center text-xs text-[#6E5B4B]">
              All caught up! Add a gentle reminder anytime.
            </p>
          ) : (
            pendingReminders.map((rem) => {
              const member = memberMap.get(rem.memberId);
              return (
                <div
                  key={rem.id}
                  className="flex items-start justify-between gap-2 rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[8px] font-bold text-white"
                        style={{ backgroundColor: member?.accentColor || "#6E5B4B" }}
                      >
                        {member?.avatarInitials || "FM"}
                      </span>
                      <span className="text-[11px] font-semibold text-[#2F6B55]">
                        {formatReminderWhen(rem.dueAt)}
                      </span>
                      {rem.recurrence !== "once" && (
                        <span className="rounded bg-[#D99429]/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#8A5A10]">
                          {rem.recurrence}
                        </span>
                      )}
                      {rem.source === "recap" && (
                        <span className="rounded bg-[#C2522D]/12 px-1.5 py-0.5 text-[9px] font-bold text-[#9F3E1E]">
                          From recap
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-medium text-[#231A14]">{rem.title}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleReminderAction(rem.id, "done")}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#2F6B55]/12 px-2 py-1 text-[10px] font-semibold text-[#2F6B55]"
                      >
                        <Check className="h-3 w-3" />
                        Done
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReminderAction(rem.id, "snooze")}
                        className="rounded-lg bg-[#FAF5EC] px-2 py-1 text-[10px] font-medium text-[#6E5B4B]"
                      >
                        +3h
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadReminderIcs(rem, member?.name.split(" ")[0] || "Family")}
                        title="Add to phone calendar (.ics)"
                        className="inline-flex items-center gap-1 rounded-lg bg-[#FAF5EC] px-2 py-1 text-[10px] font-medium text-[#6E5B4B]"
                      >
                        <CalendarPlus className="h-3 w-3" />
                        Calendar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReminderAction(rem.id, "delete")}
                        aria-label="Delete reminder"
                        className="rounded-lg p-1 text-[#A99582] hover:text-[#C2522D]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Live Call Radar */}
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
          <span className="text-xs font-medium text-[#6E5B4B]">Updated daily</span>
        </div>

        <div className="space-y-3">
          {nudges.length === 0 && (
            <p className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-3 text-center text-sm text-[#6E5B4B]">
              {others.length === 0
                ? "Add your family first. Tap the people button at the top."
                : "Nobody needs a call right now."}
            </p>
          )}
          {nudges.map((nudge) => {
            const member = memberMap.get(nudge.memberId);
            if (!member) return null;
            const badge = URGENCY_META[nudge.urgency] || URGENCY_META.soon;
            const starters =
              dynamicStarters[`${nudge.id}:${displayLang}`] ||
              ((nudge.starters[displayLang] ?? []).length > 0
                ? nudge.starters[displayLang]
                : nudge.starters["en-IN"]);
            const showRecap = recapMemberId === member.id;
            const linkedNote = notes.find((n) => n.id === nudge.linkedNoteId);

            return (
              <article
                key={nudge.id}
                className={`rounded-3xl border bg-[#FFFBF4] p-4 shadow-sm transition ${
                  nudge.calledToday ? "border-[#2F6B55]/35" : "border-[#E8DCCA]"
                }`}
              >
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
                        {member.city && <span className="text-xs text-[#6E5B4B]">· {member.city}</span>}
                      </div>
                      <p className="text-[11px] text-[#6E5B4B]">
                        {member.neverCalled ? "No call yet" : `Last called ${member.lastCalledDaysAgo}d ago`} · prefers{" "}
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

                <p className={`font-display font-medium leading-snug text-[#231A14] ${seniorMode ? "text-xl" : "text-[17px]"}`}>
                  {nudge.headline}
                </p>
                {nudge.reason && (
                  <p className={`mt-1 leading-relaxed text-[#6E5B4B] ${seniorMode ? "text-sm" : "text-xs"}`}>
                    {linkedNote?.status === "processing" ? "Listening to it now" : nudge.reason}
                  </p>
                )}
                {linkedNote?.status === "failed" && (
                  <>
                    {linkedNote.audioUrl && (
                      <audio
                        src={linkedNote.audioUrl}
                        controls
                        preload="metadata"
                        className="mt-2 h-8 w-full"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onRetryNote(linkedNote.id)}
                      className="mt-2 rounded-lg bg-[#C2522D] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                    >
                      Try again
                    </button>
                  </>
                )}

                {nudge.bestWindow && (
                  <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-[#2F6B55]">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{nudge.bestWindow}</span>
                  </div>
                )}

                {(starters ?? []).length > 0 && (
                  <div className="mt-3 space-y-1.5 rounded-2xl bg-[#FAF5EC] p-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#6E5B4B]">
                      <MessageCircle className="h-3 w-3 text-[#C2522D]" />
                      Skip &ldquo;had food?&rdquo; — try saying:
                    </p>
                    {(starters ?? []).map((line, idx) => {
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
                            onClick={() =>
                              speakText(speakKey, line, displayLang, member.voiceGender || "female")
                            }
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

                <div className="mt-3 flex gap-2">
                  {member.phone ? (
                    <a
                      href={`tel:${member.phone.replace(/\s+/g, "")}`}
                      className={`flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#2F6B55] font-semibold text-white transition hover:bg-[#245543] ${
                        seniorMode ? "py-3.5 text-base" : "py-2.5 text-xs"
                      }`}
                    >
                      <Phone className="h-4 w-4" />
                      Call {member.name.split(" ")[0]}
                    </a>
                  ) : (
                    <span className="flex flex-1 items-center justify-center text-xs text-[#6E5B4B]">
                      No phone number yet
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const nextCalled = !nudge.calledToday;
                      onToggleCalled(member.id, nudge.id, nextCalled);
                      if (nextCalled) {
                        setRecapMemberId(member.id);
                      } else if (recapMemberId === member.id) {
                        setRecapMemberId(null);
                      }
                    }}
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

                {/* 10s Post-Call Voice Recap (auto-creates follow-up reminder + next starter) */}
                {showRecap && (
                  <div className="mt-3 space-y-2 rounded-2xl border border-[#C2522D]/25 bg-[#FAF5EC] p-3">
                    <p className="text-[11px] font-semibold text-[#9F3E1E]">
                      10s post-call recap — we&apos;ll save it &amp; set your next reminder:
                    </p>
                    <div className="flex gap-2">
                      <input
                        value={recapText}
                        onChange={(e) => setRecapText(e.target.value)}
                        placeholder="What did you talk about?"
                        className="flex-1 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] px-2.5 py-1.5 text-xs focus:border-[#C2522D] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => toggleRecapMic(member.id)}
                        disabled={recapSaving}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white ${
                          recapRecording ? "bg-[#9F3E1E]" : "bg-[#C2522D]"
                        }`}
                        title="Record 10s voice recap"
                      >
                        {recapRecording ? (
                          <Square className="h-3.5 w-3.5 fill-current" />
                        ) : (
                          <Mic className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={recapSaving}
                        onClick={() => submitRecap(member.id)}
                        className="flex-1 rounded-xl bg-[#231A14] py-1.5 text-[11px] font-semibold text-[#FAF5EC]"
                      >
                        {recapSaving ? "Saving recap..." : "Save Recap & Schedule Follow-up"}
                      </button>
                      <button
                        type="button"
                        disabled={recapRecording || recapSaving}
                        onClick={() => closeRecap(member.id)}
                        className="rounded-xl px-2.5 py-1.5 text-[11px] text-[#6E5B4B]"
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Incoming Week's Voice Notes (strictly feeds Weekly Sunday Radio) */}
      <section className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="font-display text-lg font-semibold text-[#231A14]">
            {onJumpToRadio ? "Collected for Sunday Radio" : "Voice notes"}
          </h3>
          <span className="rounded-full bg-[#E8DCCA]/70 px-2 py-0.5 text-[10px] font-semibold text-[#6E5B4B]">
            {notes.length} clips
          </span>
        </div>

        {/* Real-data overdue suggestions from members' call history */}
        {overdueMembers.length > 0 && (
          <div className="space-y-1.5">
            {overdueMembers.map((om) => (
              <div
                key={om.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-[#D99429]/55 bg-[#D99429]/[0.07] px-3 py-2 text-xs"
              >
                <span className="text-[#6B4212]">
                  <strong>{om.name.split(" ")[0]}</strong> is overdue ({om.lastCalledDaysAgo}d / goal{" "}
                  {om.targetEveryDays || 4}d)
                </span>
                <button
                  type="button"
                  onClick={() => quickScheduleOverdue(om)}
                  className="shrink-0 rounded-full bg-[#D99429] px-2.5 py-1 text-[10px] font-bold text-white"
                >
                  + Remind
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {notes.slice(0, 5).map((note) => {
            const member = memberMap.get(note.memberId);
            const translated =
              displayLang !== note.language ? note.translations[displayLang] : undefined;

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
                    {String(note.language) !== "unknown" && (
                      <span className="rounded-md bg-[#FAF5EC] px-1.5 py-0.5 text-[10px] font-medium text-[#6E5B4B]">
                        {LANGUAGES[note.language]?.nativeLabel || note.language}
                      </span>
                    )}
                    {note.sourceLabel === "whatsapp" && (
                      <span className="rounded-md bg-[#2F6B55]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#2F6B55]">
                        WhatsApp
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {note.durationSec > 0 && (
                      <span className="text-[10px] text-[#8E7A68]">{note.durationSec}s</span>
                    )}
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
                  {translated || note.originalTranscript}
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
                {translated && (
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
