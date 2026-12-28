"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bell, CalendarPlus, Check, ChevronDown, Mic, Pencil, Plus, Radio, RotateCcw, Trash2, X } from "lucide-react";
import { getDaysUntilSundayLabel, LANGUAGES } from "@/lib/languages";
import { fetchAs, newId, useDraft } from "@/lib/drafts";
import { downloadFamilyScheduleIcs, downloadReminderIcs, formatReminderWhen } from "@/lib/reminders";
import { canUse } from "@/lib/features";
import { TOO_LONG } from "@/lib/note-length";
import { useUnsent } from "@/lib/phone-store";
import { othersWaiting, unsavedIn, waitingBoxes } from "@/lib/recap-box";
import { eveningFor, formatBoth, isTimeZone } from "@/lib/when";
import { AfterCall, callsToList, Recaps, REMOVED, Unsaved } from "./AfterCall";
import { AskFamilyBar } from "./AskFamilyBar";
import { Problem, useProblem } from "./Message";
import { MemberAvatar } from "./MemberAvatar";
import { BUTTON, daysWords, firstName, QUIET, RadarCard, recapSource, SAMPLE_TAG, SAMPLE_VOICE, whenWords } from "./RadarCard";
import { callingFirst, type RadarCard as Card } from "@/lib/radar";
import type { Session } from "@/lib/session";
import type {
  BackendStats,
  CallLogEntry,
  CallReminder,
  FamilyMember,
  SupportedLang,
  VoiceNote,
} from "@/lib/types";

/** The parts of a server answer this tab can put on screen. */
export type FamilyData = Partial<{
  members: FamilyMember[];
  notes: VoiceNote[];
  radar: Card[];
  callLogs: CallLogEntry[];
  reminders: CallReminder[];
  stats: BackendStats;
}>;

interface TodayTabProps {
  session: Session;
  members: FamilyMember[];
  radar: Card[];
  notes: VoiceNote[];
  callLogs: CallLogEntry[];
  reminders: CallReminder[];
  stats: BackendStats | null;
  displayLang: SupportedLang;
  seniorMode: boolean;
  onOpenDrop: () => void;
  onOpenFamily: () => void;
  onJumpToRadio?: () => void; // left out when there is no radio
  onData: (data: FamilyData) => void;
  onDeleteNote: (noteId: string) => void;
  onRetryNote: (noteId: string) => void;
  onRemindersChanged: (reminders: CallReminder[], msg: string) => void;
  onSay: (msg: string) => void;
  prefillReminder?: { memberId: string; title: string; key: number } | null;
  onClearPrefillReminder?: () => void;
}

const FIELD = "min-h-11 rounded-xl border border-[#CDBBA2] bg-white px-3 text-sm text-[#231A14]";

// Who I tapped Call for. Kept through a reload, because a phone can drop the page while it is in the dialler.
const ASKING = "kaapi-asking";
const ASKING_MS = 2 * 3600_000;
interface Asked {
  meId: string;
  memberId: string;
  at: number;
  top?: string; // whose card was first by then
  callId?: string; // for the call this becomes, so two taps after a lost answer log one
}
function askedBefore(meId: string): Asked | null {
  try {
    const last = JSON.parse(sessionStorage.getItem(ASKING) ?? "null");
    return last?.meId === meId ? last : null;
  } catch {
    return null;
  }
}
function rememberAsking(asked: Asked | null) {
  try {
    if (asked) sessionStorage.setItem(ASKING, JSON.stringify(asked));
    else sessionStorage.removeItem(ASKING);
  } catch {
    // Storage can be off. Then it only lasts until a reload.
  }
}

export function TodayTab({
  session,
  members,
  radar,
  notes,
  callLogs,
  reminders,
  stats,
  displayLang,
  seniorMode,
  onOpenDrop,
  onOpenFamily,
  onJumpToRadio,
  onData,
  onDeleteNote,
  onRetryNote,
  onRemindersChanged,
  onSay,
  prefillReminder,
  onClearPrefillReminder,
}: TodayTabProps) {
  const meId = session.memberId;
  const isSample = session.kind === "sample";
  const [confirmNoteId, setConfirmNoteId] = useState<string | null>(null);
  const [openCallId, setOpenCallId] = useState<string | null>(null); // the call just logged, or one being added to
  const [asked, setAsked] = useState(() => askedBefore(meId));
  const askingId = asked && Date.now() - asked.at < ASKING_MS ? asked.memberId : null;
  useUnsent();
  const heading = useRef<HTMLHeadingElement | null>(null);
  function ask(memberId: string | null) {
    const next = memberId
      ? { meId, memberId, at: Date.now(), callId: newId(), top: callingFirst(people, memberId)[0]?.memberId }
      : null;
    rememberAsking(next);
    if (!next) return setAsked(null);
    // Not until the tap has opened the dialler, because this takes the link that was tapped off the page
    setTimeout(() => {
      setAsked(next);
      setOpenCallId(null); // so the card is right under the heading, where its next step stays in view
    });
  }

  // Reminder creation form
  const [showAddRem, setShowAddRem] = useState(false);
  const [remMemberId, setRemMemberId] = useState("");
  const [remTitle, setRemTitle] = useDraft(meId, "reminder");
  const [remWhen, setRemWhen] = useState<"evening" | "sunday" | "custom">("evening");
  const [remCustomAt, setRemCustomAt] = useState("");
  const [remRecurrence, setRemRecurrence] = useState<CallReminder["recurrence"]>("once");
  const [savingRem, setSavingRem] = useState(false);
  const [remError, setRemError, tries] = useProblem();
  const [showCompleted, setShowCompleted] = useState(false);

  useEffect(() => {
    if (!prefillReminder) return;
    setShowAddRem(true);
    setRemMemberId(prefillReminder.memberId);
    setRemTitle(prefillReminder.title.slice(0, 140));
    setRemError(null);
    onClearPrefillReminder?.();
  }, [prefillReminder, onClearPrefillReminder, setRemError, setRemTitle]);

  // Inline reminder edit state
  const [editingRemId, setEditingRemId] = useState<string | null>(null);
  const [editMemberId, setEditMemberId] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editWhen, setEditWhen] = useState("");
  const [editRecurrence, setEditRecurrence] = useState<CallReminder["recurrence"]>("once");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError, editTries] = useProblem();

  function toLocalInput(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function startEditReminder(rem: CallReminder) {
    setEditingRemId(rem.id);
    setEditMemberId(rem.memberId);
    setEditTitle(rem.title);
    setEditWhen(toLocalInput(rem.dueAt));
    setEditRecurrence(rem.recurrence);
    setEditError(null);
  }

  async function handleSaveEditReminder(id: string) {
    if (!editTitle.trim()) return setEditError("Write what to ask about first.");
    const parsed = new Date(editWhen);
    if (!editWhen || Number.isNaN(parsed.getTime())) return setEditError("Pick a valid date and time.");
    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await fetchAs(meId, `/api/reminders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: editMemberId,
          title: editTitle.trim(),
          dueAt: parsed.toISOString(),
          recurrence: editRecurrence,
        }),
      });
      const d = await res.json();
      if (!res.ok || !Array.isArray(d.reminders)) throw new Error(d.error || "Could not update reminder.");
      onRemindersChanged(d.reminders, "Reminder updated");
      setEditingRemId(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "The reminder wasn't updated. Please try again.");
    } finally {
      setSavingEdit(false);
    }
  }

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const others = members.filter((m) => m.id !== meId); // I never need to call myself
  const remMember = others.find((m) => m.id === remMemberId) ?? others[0];
  const sundayLabel = getDaysUntilSundayLabel();
  const uniqueCities = new Set(notes.map((n) => memberMap.get(n.memberId)?.city).filter(Boolean)).size;
  const reached = stats?.membersReachedThisWeek ?? 0;
  const totalMembers = stats?.totalMembers ?? others.length;
  const rhythmPct = Math.round((reached / Math.max(1, totalMembers)) * 100);
  const pendingReminders = reminders.filter((r) => r.status !== "done");
  const doneReminders = reminders.filter((r) => r.status === "done");
  const openCall =
    callLogs.find((c) => c.id === openCallId) ?? waitingBoxes(meId).find((box) => box.call.id === openCallId)?.call;
  const notSaved = waitingBoxes(meId).filter((box) => box.call.id !== openCallId);
  const spokenCalls = callLogs.filter((c) => c.outcome === "spoke" && c.id !== openCallId && memberMap.has(c.memberId));
  // What isn't saved comes first, also when its call is too old to be in the list
  const listedCalls = [
    ...notSaved.map((box) => callLogs.find((c) => c.id === box.call.id) ?? box.call),
    ...callsToList(spokenCalls).filter((c) => !notSaved.some((box) => box.call.id === c.id)),
  ];
  const needsCall = radar.some((card) => card.group !== "good");
  const people = radar.filter((card) => memberMap.has(card.memberId));
  const cards = callingFirst(people, askingId);
  const topId = cards[0]?.memberId;
  const asking = topId === askingId;
  // How did it go? is what to look at, until somebody else's worry comes to the top
  const lookAt = askingId && !openCall ? (topId === asked?.top ? askingId : topId) : null;

  // Just after the cards change places, or Call turns into the next step, a tap was meant for what was there before
  const layout = [askingId, ...cards.map((card) => card.memberId)].join();
  const lastLayout = useRef(layout);
  const [paused, setPaused] = useState(false);
  useLayoutEffect(() => {
    if (lastLayout.current === layout) return;
    lastLayout.current = layout;
    setPaused(true);
    const timer = setTimeout(() => setPaused(false), 500);
    return () => clearTimeout(timer);
  }, [layout]);
  // Mine, or one from someone who isn't on my Radar. Until it is read, nobody can say who needs a call.
  const beingRead = notes.find((n) => n.status === "processing");

  // Evenings are the other person's. With no time zone we can't know one, so a time has to be picked.
  const myZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const theirZone = isTimeZone(remMember?.timezone) ? remMember.timezone : null;
  const chosenWhen = theirZone ? remWhen : "custom";
  function reminderDue(): Date | null {
    if (chosenWhen === "custom" || !theirZone) {
      const picked = new Date(remCustomAt);
      return Number.isNaN(picked.getTime()) ? null : picked;
    }
    const now = new Date();
    const evenings = [0, 1, 2, 3, 4, 5, 6, 7].map((days) => eveningFor(theirZone, days, now)).filter((d) => d > now);
    if (chosenWhen === "evening") return evenings[0];
    const weekday = new Intl.DateTimeFormat("en", { timeZone: theirZone, weekday: "short" });
    return evenings.find((d) => weekday.format(d) === "Sun") ?? null;
  }
  const dueAt = showAddRem ? reminderDue() : null;

  /** Their time and mine, when we know theirs. */
  function reminderWhen(rem: CallReminder): string {
    const member = memberMap.get(rem.memberId);
    const due = new Date(rem.dueAt);
    if (Number.isNaN(due.getTime())) return "No date";
    if (member && isTimeZone(member.timezone)) {
      return formatBoth(due, member.timezone, myZone, member.id === meId ? "you" : firstName(member));
    }
    if (rem.source !== "recap") return formatReminderWhen(rem.dueAt); // a time I picked myself
    const day = due.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    return `Around ${day}. No time is set, because ${firstName(member)}'s time zone is missing.`;
  }

  async function logCall(memberId: string, outcome: CallLogEntry["outcome"]) {
    const res = await fetchAs(meId, "/api/calls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, outcome, id: asked?.callId }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok || !data) throw new Error("That wasn't saved. Please try again.");
    onData(data);
    ask(null);
    setOpenCallId(data.callId);
  }

  async function handleAddReminder() {
    if (!remTitle.trim()) return setRemError("Write what to ask about first.");
    if (!dueAt) return setRemError("Pick a date and time first.");
    setSavingRem(true);
    setRemError(null);
    try {
      const res = await fetchAs(meId, "/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: remMember?.id,
          title: remTitle.trim(),
          dueAt: dueAt.toISOString(),
          recurrence: remRecurrence,
        }),
      });
      const d = await res.json();
      if (!res.ok || !Array.isArray(d.reminders)) throw new Error();
      onRemindersChanged(d.reminders, "Reminder saved");
      setRemTitle("");
      setRemCustomAt("");
      setShowAddRem(false);
    } catch {
      setRemError("The reminder wasn't saved. Please try again.");
    } finally {
      setSavingRem(false);
    }
  }

  async function handleReminderAction(id: string, action: "done" | "reopen" | "snooze" | "delete") {
    try {
      const res = await fetchAs(meId, `/api/reminders/${id}`, {
        method: action === "delete" ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body:
          action === "delete"
            ? undefined
            : JSON.stringify(
                action === "snooze"
                  ? { status: "pending", snoozeHours: 3 }
                  : action === "reopen"
                    ? { status: "pending" }
                    : { status: "done" }
              ),
      });
      const d = await res.json();
      if (!res.ok || !Array.isArray(d.reminders)) throw new Error();
      onRemindersChanged(
        d.reminders,
        action === "delete"
          ? "Reminder removed"
          : action === "snooze"
            ? "Moved to 3 hours from now"
            : action === "reopen"
              ? "Reminder reopened"
              : "Reminder done"
      );
    } catch {
      onSay("The reminder wasn't changed. Please try again.");
    }
  }

  return (
    <div className="space-y-5 pb-6">
      {/* Radar: who needs a call, most urgent first */}
      <section className="space-y-3" aria-labelledby="radar-title">
        {/* Above the heading, because the first card keeps Call in reach only right after it */}
        {isSample && others.length > 0 && (
          <p className="px-0.5 text-sm text-[#4E3F33]">
            You are {firstName(memberMap.get(meId))} in a made-up family. Open Notes, record one as{" "}
            {firstName(others[0])}, and see it change this page.
          </p>
        )}
        <h2 ref={heading} tabIndex={-1} id="radar-title" className="focus:outline-none px-0.5 font-display text-2xl font-semibold leading-tight text-[#231A14]">
          Who needs a call?
        </h2>

        {openCall && (
          <AfterCall
            key={openCall.id}
            meId={meId}
            kind={session.kind}
            call={openCall}
            member={memberMap.get(openCall.memberId)}
            onData={onData}
            onClose={() => setOpenCallId(null)}
            onSay={onSay}
          />
        )}

        {others.length === 0 ? (
          <div className="space-y-3 rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-4 text-center text-sm text-[#4E3F33]">
            <p>Add your family first. Then this shows who to call, and why.</p>
            <button type="button" onClick={onOpenFamily} className={`${BUTTON} w-full bg-[#2F6B55] text-white`}>
              Add family
            </button>
          </div>
        ) : (
          !needsCall &&
          !asking && (
            <p className="rounded-2xl border border-[#2F6B55]/40 bg-[#2F6B55]/10 px-3 py-3 text-sm text-[#225241]">
              {beingRead
                ? `Listening to ${beingRead.memberId === meId ? "your" : `${firstName(memberMap.get(beingRead.memberId))}'s`} new note.`
                : "Nobody needs a call right now. You can still say hello."}
            </p>
          )
        )}

        {cards.map((card) => {
          const member = memberMap.get(card.memberId)!;
          const followUp = reminders.find((r) => r.id === card.followUpId);
          const lastTry = callLogs.find((c) => c.memberId === member.id); // the newest is first
          return (
            <RadarCard
              key={member.id}
              card={card}
              member={member}
              notes={notes}
              followUp={followUp}
              followUpFrom={recapSource(followUp, meId, members)}
              missedAt={lastTry?.outcome === "no_answer" ? lastTry.calledAt : undefined}
              isSample={isSample}
              displayLang={displayLang}
              seniorMode={seniorMode}
              asking={member.id === askingId}
              inView={member.id === lookAt}
              paused={paused}
              onCall={() => ask(member.id)}
              onSkip={() => ask(null)}
              onLog={(outcome) => logCall(member.id, outcome)}
              onRetryNote={onRetryNote}
              onEditFamily={onOpenFamily}
            />
          );
        })}
      </section>

      {/* Primary Action: Drop a Voice Note */}
      <button
        type="button"
        onClick={onOpenDrop}
        className="flex w-full items-center justify-between rounded-2xl border border-[#C2522D]/25 bg-[#FFFBF4] p-4 text-left transition hover:border-[#C2522D]/50 active:scale-[0.99]"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#C2522D] text-white">
            <Mic className="h-5 w-5" />
          </span>
          <div>
            <p className={`font-semibold text-[#231A14] ${seniorMode ? "text-base" : "text-sm"}`}>
              Drop a voice note
            </p>
            <p className="text-xs text-[#6E5B4B]">
              Your family can hear it and see who to call
            </p>
          </div>
        </div>
      </button>

      {/* Calls that were made, so a recap can be added, heard or tried again later */}
      {othersWaiting(meId) && (
        <p className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3 text-sm text-[#231A14]">
          What someone else said about a call isn&apos;t saved yet. Open their link on this phone to save it.
        </p>
      )}
      {listedCalls.length > 0 && (
        <section className="space-y-2" aria-labelledby="calls-title">
          <h2 id="calls-title" className="px-0.5 font-display text-lg font-semibold text-[#231A14]">
            Recent calls
          </h2>
          {listedCalls.map((call) => {
            const caller = memberMap.get(call.callerId);
            const member = memberMap.get(call.memberId); // gone when they were removed, with something not saved
            const box = notSaved.find((b) => b.call.id === call.id);
            return (
              <div key={call.id} className="space-y-2 rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3">
                <p className="text-sm font-semibold text-[#231A14]">
                  {member
                    ? `${call.callerId === meId ? "You and" : caller ? `${firstName(caller)} and` : "A call with"} ${firstName(member)}`
                    : "A call with a person who was removed"}
                  <span className="block text-xs font-normal text-[#6E5B4B]">{whenWords(call.calledAt)}</span>
                </p>
                <Recaps meId={meId} call={call} onData={onData} />
                {box && (
                  <>
                    <p className="text-sm font-semibold text-[#8A3416]">
                      {box.saving
                        ? "Saving what you added."
                        : !member || box.refused === "no_member"
                          ? REMOVED
                          : `${box.refused ? "This call was undone. " : ""}What you added isn't saved yet.`}
                    </p>
                    <Unsaved box={box} items={unsavedIn(box)} next={() => heading.current} />
                  </>
                )}
                {(box || (call.callerId === meId && !call.note && call.recaps.length === 0)) && (
                  <button type="button" onClick={() => setOpenCallId(call.id)} className={QUIET}>
                    {box ? "Open it" : "Add what you talked about"}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Reminders */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="flex items-center gap-1.5 font-display text-lg font-semibold text-[#231A14]">
            <Bell className="h-4 w-4 text-[#8A5A10]" />
            Reminders
          </h2>
          {others.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => downloadFamilyScheduleIcs(members, meId)}
                aria-label="Export family call schedule to calendar"
                title="Add recurring call schedule & Sunday Radio to phone calendar"
                className={QUIET}
              >
                <CalendarPlus className="h-4 w-4" />
                Calendar
              </button>
              <button
                type="button"
                aria-expanded={showAddRem}
                onClick={() => setShowAddRem((v) => !v)}
                className={`${BUTTON} bg-[#231A14] text-[#FAF5EC]`}
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </div>
          )}
        </div>

        {showAddRem && remMember && (
          <div className="space-y-2 rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] p-3">
            <input
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              aria-label="What do you want to ask about?"
              placeholder="What do you want to ask about?"
              className={`${FIELD} w-full`}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={remMember.id}
                onChange={(e) => setRemMemberId(e.target.value)}
                aria-label="Who to call"
                className={FIELD}
              >
                {others.map((m) => (
                  <option key={m.id} value={m.id}>
                    {firstName(m)}
                  </option>
                ))}
              </select>
              <select
                value={remRecurrence}
                onChange={(e) => setRemRecurrence(e.target.value as CallReminder["recurrence"])}
                aria-label="How often"
                className={FIELD}
              >
                <option value="once">Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            {theirZone ? (
              <select
                value={remWhen}
                onChange={(e) => setRemWhen(e.target.value as typeof remWhen)}
                aria-label="When"
                className={`${FIELD} w-full`}
              >
                <option value="evening">{firstName(remMember)}&apos;s next evening</option>
                <option value="sunday">{firstName(remMember)}&apos;s Sunday evening</option>
                <option value="custom">Pick a time</option>
              </select>
            ) : (
              <p className="text-sm text-[#4E3F33]">
                {firstName(remMember)}&apos;s time zone is missing, so pick a time. It is in your own time.
              </p>
            )}
            {chosenWhen === "custom" && (
              <input
                type="datetime-local"
                value={remCustomAt}
                onChange={(e) => setRemCustomAt(e.target.value)}
                aria-label="Date and time, in your own time"
                className={`${FIELD} w-full`}
              />
            )}
            {dueAt && theirZone && (
              <p className="text-sm font-semibold text-[#225241]">
                {formatBoth(dueAt, theirZone, myZone, firstName(remMember))}
              </p>
            )}
            {remError && (
              <Problem key={tries}>{remError}</Problem>
            )}
            <button
              type="button"
              onClick={handleAddReminder}
              disabled={savingRem}
              className={`${BUTTON} w-full bg-[#2F6B55] text-white`}
            >
              {savingRem ? "Saving..." : "Save reminder"}
            </button>
          </div>
        )}

        {pendingReminders.length === 0 && (
          <p className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] px-3 py-3 text-center text-sm text-[#6E5B4B]">
            No reminders yet.
          </p>
        )}
        {pendingReminders.map((rem) => {
          const member = memberMap.get(rem.memberId);
          const from = recapSource(rem, meId, members);
          if (editingRemId === rem.id) {
            return (
              <div key={rem.id} className="space-y-2.5 rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#2F6B55]">Edit reminder</p>
                  <button
                    type="button"
                    onClick={() => setEditingRemId(null)}
                    aria-label="Cancel editing reminder"
                    className={QUIET}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={editMemberId}
                    onChange={(e) => setEditMemberId(e.target.value)}
                    aria-label="Who to call"
                    className={FIELD}
                  >
                    {others.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editRecurrence}
                    onChange={(e) => setEditRecurrence(e.target.value as CallReminder["recurrence"])}
                    aria-label="How often"
                    className={FIELD}
                  >
                    <option value="once">Once</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  maxLength={140}
                  placeholder="What to ask about"
                  aria-label="Reminder title"
                  className={`${FIELD} w-full`}
                />
                <input
                  type="datetime-local"
                  value={editWhen}
                  onChange={(e) => setEditWhen(e.target.value)}
                  aria-label="Date and time, in your own time"
                  className={`${FIELD} w-full`}
                />
                {editError && <Problem key={editTries}>{editError}</Problem>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveEditReminder(rem.id)}
                    disabled={savingEdit}
                    className={`${BUTTON} flex-1 bg-[#2F6B55] text-white`}
                  >
                    {savingEdit ? "Saving..." : "Save"}
                  </button>
                  <button type="button" onClick={() => setEditingRemId(null)} className={QUIET}>
                    Cancel
                  </button>
                </div>
              </div>
            );
          }
          return (
            <div key={rem.id} className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3">
              <p className="text-xs font-semibold text-[#2F6B55]">
                {rem.source === "auto" && "Sample · "}
                {firstName(member)} · {reminderWhen(rem)}
                {rem.recurrence !== "once" && ` · ${rem.recurrence}`}
                {from && ` · ${from}`}
              </p>
              <p className="mt-1 break-words text-sm font-medium text-[#231A14]">{rem.title}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleReminderAction(rem.id, "done")}
                  className={`${BUTTON} bg-[#2F6B55]/12 text-[#225241]`}
                >
                  <Check className="h-4 w-4" />
                  Done
                </button>
                <button type="button" onClick={() => handleReminderAction(rem.id, "snooze")} className={QUIET}>
                  In 3 hours
                </button>
                <button
                  type="button"
                  onClick={() => startEditReminder(rem)}
                  aria-label="Edit reminder"
                  title="Edit reminder"
                  className={QUIET}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => downloadReminderIcs(rem, firstName(member))}
                  aria-label="Add to phone calendar"
                  title="Add to phone calendar"
                  className={QUIET}
                >
                  <CalendarPlus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleReminderAction(rem.id, "delete")}
                  aria-label="Delete reminder"
                  title="Delete reminder"
                  className={QUIET}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}

        {doneReminders.length > 0 && (
          <div className="pt-1">
            <button
              type="button"
              aria-expanded={showCompleted}
              onClick={() => setShowCompleted((v) => !v)}
              className="flex min-h-11 w-full items-center justify-between rounded-xl px-2 text-xs font-semibold text-[#6E5B4B] hover:bg-[#E8DCCA]/40"
            >
              <span>Completed ({doneReminders.length})</span>
              <ChevronDown
                className={`h-4 w-4 transition-transform ${showCompleted ? "rotate-180" : ""}`}
              />
            </button>
            {showCompleted && (
              <div className="mt-1.5 space-y-2">
                {doneReminders.map((rem) => {
                  const member = memberMap.get(rem.memberId);
                  return (
                    <div
                      key={rem.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-[#E8DCCA]/80 bg-[#FAF6EE] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-[#6E5B4B]">
                          {firstName(member)} · {reminderWhen(rem)}
                        </p>
                        <p className="break-words text-sm text-[#6E5B4B] line-through">{rem.title}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleReminderAction(rem.id, "reopen")}
                          aria-label="Reopen reminder"
                          title="Reopen reminder"
                          className={QUIET}
                        >
                          <RotateCcw className="h-4 w-4" />
                          Reopen
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReminderAction(rem.id, "delete")}
                          aria-label="Delete completed reminder"
                          title="Delete reminder"
                          className={QUIET}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {others.length > 0 && (
      <div className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-[#2F6B55]">
              This week{isSample && " · Sample people"}
            </p>
            <p className="font-display text-base font-semibold text-[#231A14]">
              {reached} of {totalMembers} reached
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
            const overdue = m.lastCalledDaysAgo >= (m.targetEveryDays || 4);
            return (
              <span
                key={m.id}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${
                  recent
                    ? "border-[#2F6B55]/30 bg-[#2F6B55]/10 text-[#225241]"
                    : overdue
                      ? "border-[#C2522D]/30 bg-[#C2522D]/10 text-[#9F3E1E]"
                      : "border-[#E8DCCA] bg-[#FAF5EC] text-[#6E5B4B]"
                }`}
              >
                <span className="font-bold">{m.name.split(" ")[0]}</span>
                <span>
                  {m.neverCalled ? "no call yet" : `${daysWords(m.lastCalledDaysAgo)} ago`}
                </span>
              </span>
            );
          })}
        </div>
      </div>
      )}

      {/* Strictly WEEKLY Sunday Radio collecting pill */}
      {onJumpToRadio && (
        <button
          type="button"
          onClick={onJumpToRadio}
          className="group flex w-full items-center justify-between rounded-2xl border border-[#3B2E25] bg-[#241B15] px-4 py-3 text-left text-[#FAF5EC] transition hover:bg-[#2F241C]"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-[#EAB85E]">
              <Radio className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-[11px] font-medium text-[#EAB85E]">
                {isSample ? `Weekly ritual · ${notes.length} clips · ${uniqueCities || 1} cities` : "From the last 7 days"}
              </p>
              <p className="font-display text-sm font-medium">{isSample ? sundayLabel : "Your family's radio"}</p>
            </div>
          </div>
          <span className="rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-medium text-[#FCEFD5] transition group-hover:bg-white/20">
            {isSample ? "Preview →" : "Listen →"}
          </span>
        </button>
      )}

      {/* Ask Your Family (answers from this family's notes, recaps and memories, with sources) */}
      {canUse(session, "ask", "view") && (
        <AskFamilyBar meId={meId} members={members} notes={notes} reminders={reminders} displayLang={displayLang} seniorMode={seniorMode} />
      )}

      {/* Incoming Week's Voice Notes (strictly feeds Weekly Sunday Radio) */}
      <section className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="font-display text-lg font-semibold text-[#231A14]">
            {onJumpToRadio && isSample ? "Collected for Sunday Radio" : "Voice notes"}
          </h3>
          <span className="rounded-full bg-[#E8DCCA]/70 px-2 py-0.5 text-xs font-semibold text-[#4E3F33]">
            {notes.length}
          </span>
        </div>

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
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <MemberAvatar member={member} className="h-6 w-6 rounded-full" textClassName="text-[9px]" />
                    <span className="min-w-0 text-xs font-semibold wrap-anywhere text-[#231A14]">
                      {member?.name.split(" ")[0] || "Family"}
                    </span>
                    {isSample && <span className={SAMPLE_TAG}>Sample</span>}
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
                      <span className="text-xs text-[#6E5B4B]">{note.durationSec}s</span>
                    )}
                    {confirmNoteId === note.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmNoteId(null);
                          onDeleteNote(note.id);
                        }}
                        className={`${BUTTON} bg-[#9F3E1E] text-white`}
                      >
                        Delete?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmNoteId(note.id)}
                        aria-label="Delete voice note"
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-[#6E5B4B] hover:text-[#9F3E1E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <p lang={note.language} className={`leading-relaxed text-[#3A281A] ${seniorMode ? "text-base" : "text-sm"}`}>
                  {note.originalTranscript}
                </p>
                {note.status === "processing" && (
                  <p className="text-sm text-[#4E3F33]">Listening to it now</p>
                )}
                {note.status === "failed" && (
                  <div className="flex items-center justify-between gap-2 text-sm text-[#8A3416]">
                    <span>
                      {note.failReason === "too_long" ? TOO_LONG : "We couldn't read this one."}
                      {note.audioUrl && " Tap to listen."}
                    </span>
                    {note.failReason !== "too_long" && (
                      <button
                        type="button"
                        onClick={() => onRetryNote(note.id)}
                        className={`${BUTTON} shrink-0 bg-[#9F3E1E] text-white`}
                      >
                        Try again
                      </button>
                    )}
                  </div>
                )}
                {translated && (
                  <p className="mt-1 text-sm text-[#4E3F33]">
                    <strong className="text-xs text-[#2F6B55]">{LANGUAGES[displayLang].nativeLabel}: </strong>
                    {translated}
                  </p>
                )}
                {note.audioUrl && note.sourceMode === "demo" && (
                  <p className="mt-2 text-xs text-[#4E3F33]">{SAMPLE_VOICE}</p>
                )}
                {note.audioUrl && (
                  <audio
                    src={note.audioUrl}
                    controls
                    preload="metadata"
                    className="mt-2 h-11 w-full"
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
