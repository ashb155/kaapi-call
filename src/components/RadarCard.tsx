"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  Clock,
  MessageCircle,
  Phone,
  PhoneMissed,
  Square,
  TriangleAlert,
  Volume2,
  VolumeX,
} from "lucide-react";
import { playAudioUrl } from "@/lib/audio";
import { COUNTRIES, normalisePhone } from "@/lib/countries";
import { LANGUAGES } from "@/lib/languages";
import type { RadarCard as Card } from "@/lib/radar";
import type { CallLogEntry, CallReminder, FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";

export const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold disabled:opacity-60";
export const QUIET = `${BUTTON} border border-[#CDBBA2] bg-[#FAF5EC] text-[#4E3F33]`;

/** In this phone's own time zone. */
export const whenWords = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

export const firstName = (member?: FamilyMember) => member?.name.split(" ")[0] || "Someone";

/** Full 24-hour days, so 0 may still have been yesterday. Never call it "today". */
export const daysWords = (days: number) => (days === 0 ? "less than a day" : days === 1 ? "1 day" : `${days} days`);

function languageName(code: string): string {
  const ours = LANGUAGES[code as SupportedLang];
  if (ours) return ours.label.split(" / ")[0];
  return code === "unknown" ? "" : (new Intl.DisplayNames("en", { type: "language" }).of(code.split("-")[0]) ?? "");
}

/** Three lines at most, with a way to see the rest. Someone who speaks without pauses makes one long sentence. */
function Clamp({ children, className, lang }: { children: string; className: string; lang?: string }) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    if (!open && ref.current) setCut(ref.current.scrollHeight > ref.current.clientHeight + 1);
  }, [open, children, className]);
  return (
    <>
      <p ref={ref} lang={lang} className={`${className} break-words ${open ? "" : "line-clamp-3"}`}>
        {children}
      </p>
      {(cut || open) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="min-h-11 text-sm font-semibold text-[#2F6B55] underline"
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </>
  );
}

/** The person's own recording, never an AI voice. */
export function Listen({ url, label }: { url: string; label: string }) {
  const [state, setState] = useState<"idle" | "playing" | "failed">("idle");
  const audio = useRef<HTMLAudioElement | null>(null);
  useLayoutEffect(() => () => audio.current?.pause(), []);
  function toggle() {
    if (state === "playing") {
      audio.current?.pause();
      setState("idle");
      return;
    }
    setState("playing");
    const clip = playAudioUrl(url, () => setState(clip?.error ? "failed" : "idle"));
    audio.current = clip;
  }
  return (
    <button type="button" onClick={toggle} className={QUIET}>
      {state === "playing" ? (
        <Square className="h-3.5 w-3.5 fill-current" />
      ) : state === "failed" ? (
        <VolumeX className="h-4 w-4" />
      ) : (
        <Volume2 className="h-4 w-4" />
      )}
      {state === "playing" ? "Stop" : state === "failed" ? "This phone couldn't play it. Try again" : label}
    </button>
  );
}

const TERRACOTTA = "bg-[#C2522D]/12 text-[#8A3416]";
const TURMERIC = "bg-[#D99429]/20 text-[#6B4212]";
const SAGE = "bg-[#2F6B55]/12 text-[#225241]";

function badgeFor(card: Card): { label: string; Icon: typeof Bell; style: string } {
  if (card.callNow) return { label: "Call now", Icon: TriangleAlert, style: "bg-[#9F3E1E] text-white" };
  if (card.group === "worry") return { label: "Ask about this", Icon: MessageCircle, style: TERRACOTTA };
  if (card.unread) return { label: "Not read yet", Icon: Volume2, style: TERRACOTTA };
  if (card.group === "wants_call") {
    return { label: card.quote ? "Wants a call" : "New note", Icon: MessageCircle, style: TERRACOTTA };
  }
  if (card.group === "follow_up") return { label: "Follow-up due", Icon: Bell, style: TURMERIC };
  if (card.group === "overdue") return { label: "Time to call", Icon: Clock, style: TURMERIC };
  return { label: "All good", Icon: Check, style: SAGE };
}

function reasonFor(card: Card, member: FamilyMember, note?: VoiceNote, followUp?: CallReminder): string {
  const name = firstName(member);
  if (card.unread) return `We couldn't read ${name}'s note.${note?.audioUrl ? " Please listen to it." : ""}`;
  if (card.noteId) {
    const why =
      card.group !== "worry"
        ? card.quote && `This sounds like ${name} would like a call.`
        : card.callNow
          ? `${name} said something that may be a worry now.`
          : `${name} mentioned a worry that sounds over.`;
    const noQuote = `We couldn't pick out one sentence. ${note?.audioUrl ? "Please listen to the note." : "Here is the whole note."}`;
    return [why, !card.quote && noQuote].filter(Boolean).join(" ");
  }
  if (card.group === "follow_up") return followUp ? followUp.title : `A reminder about ${name} is due.`;
  const goal = member.targetEveryDays === 1 ? "every day" : `every ${member.targetEveryDays} days`;
  return card.group === "overdue" ? `It's time for a call. Your goal is ${goal}.` : `Your goal is ${goal}.`;
}

/** What was said in the reader's language, or in English. Null when there is no real translation to show. */
function translationFor(card: Card, note: VoiceNote, lang: SupportedLang): { label: string; text: string } | null {
  const isWholeNote = !card.quote || card.quote === note.originalTranscript.trim();
  for (const to of [lang, "en-IN" as const]) {
    if (to === note.language) return null; // they can read the original
    const quote = isWholeNote ? undefined : note.quoteTranslations?.[to];
    if (quote) return { label: `In ${languageName(to)}`, text: quote };
    const whole = note.translations[to];
    if (whole) return { label: `${isWholeNote ? "In" : "The whole note in"} ${languageName(to)}`, text: whole };
  }
  return { label: "", text: "" };
}

interface RadarCardProps {
  card: Card;
  member: FamilyMember;
  note?: VoiceNote;
  followUp?: CallReminder;
  missedAt?: string; // when someone last tried, if nobody has got through since
  isSample: boolean;
  displayLang: SupportedLang;
  seniorMode: boolean;
  onLog: (outcome: CallLogEntry["outcome"]) => Promise<void>;
  onRetryNote: (noteId: string) => void;
  onEditFamily: () => void;
}

/** One person on Radar: why they need a call, in their own words, and the button to call them. */
export function RadarCard({
  card,
  member,
  note,
  followUp,
  missedAt,
  isSample,
  displayLang,
  seniorMode,
  onLog,
  onRetryNote,
  onEditFamily,
}: RadarCardProps) {
  const [asking, setAsking] = useState(false); // did they call? then how did it go?
  const [sampleNotice, setSampleNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false); // two quick taps can both arrive before the buttons are drawn as disabled

  const name = firstName(member);
  const badge = badgeFor(card);
  const words = card.quote ?? (note?.status === "ready" ? note.originalTranscript.trim() : "");
  const translation = note && words ? translationFor(card, note, displayLang) : null;
  const language = note ? languageName(note.language) : "";
  const emergency = card.callNow ? COUNTRIES.find((c) => c.code === member.country) : undefined;
  const number = normalisePhone(member.phone, member.country ?? "");
  const small = seniorMode ? "text-base" : "text-sm";
  const callButton = `${BUTTON} min-h-12 w-full text-base text-white ${card.callNow ? "bg-[#9F3E1E]" : "bg-[#2F6B55]"}`;
  const callLabel = (
    <>
      <Phone className="h-4 w-4" />
      {card.callNow ? `Call now: ${name}` : `Call ${name}`}
    </>
  );

  async function log(outcome: CallLogEntry["outcome"]) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      await onLog(outcome);
      setAsking(false);
      setSampleNotice(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That wasn't saved. Please try again.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <article
      aria-label={`${member.name}: ${badge.label}`}
      className={`space-y-2.5 rounded-3xl border bg-[#FFFBF4] p-4 shadow-sm ${
        card.callNow ? "border-[#9F3E1E]" : "border-[#E8DCCA]"
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          aria-hidden
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white"
          style={{ backgroundColor: member.accentColor }}
        >
          {member.avatarInitials}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className={`break-words font-semibold text-[#231A14] ${seniorMode ? "text-xl" : "text-base"}`}>
            {member.name}
          </h3>
          <p className="text-xs text-[#6E5B4B]">
            {isSample && <strong className="text-[#6B4212]">Sample · </strong>}
            {card.daysSinceCall === null ? "No call saved yet" : `Last call: ${daysWords(card.daysSinceCall)} ago`}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${badge.style}`}
        >
          <badge.Icon className="h-3.5 w-3.5" />
          {badge.label}
        </span>
      </div>

      <p className={`break-words text-[#4E3F33] ${small}`}>{reasonFor(card, member, note, followUp)}</p>

      {words && (
        <blockquote className="border-l-4 border-[#D99429] pl-3">
          <Clamp
            lang={note?.language}
            className={`font-display font-medium leading-snug text-[#231A14] ${seniorMode ? "text-2xl" : "text-lg"}`}
          >
            {`“${words}”`}
          </Clamp>
          {translation && (
            <div className="mt-1">
              {translation.text ? (
                <>
                  <p className="text-xs font-bold text-[#2F6B55]">{translation.label}</p>
                  <Clamp className={`leading-snug text-[#4E3F33] ${small}`}>{translation.text}</Clamp>
                </>
              ) : (
                <p className="text-xs text-[#6E5B4B]">We couldn&apos;t translate this.</p>
              )}
            </div>
          )}
        </blockquote>
      )}

      {note && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-36 text-xs text-[#6E5B4B]">
            From {name}&apos;s {note.sourceMode === "demo" ? "sample note" : note.audioUrl ? "voice note" : "typed note"}
            {language && ` in ${language}`}, {whenWords(note.createdAt)}
            {note.sourceMode === "demo" && ". It has no recording."}
          </p>
          {note.audioUrl && <Listen url={note.audioUrl} label={`Listen to ${name}`} />}
          {card.unread && (
            <button type="button" onClick={() => onRetryNote(note.id)} className={QUIET}>
              Try again
            </button>
          )}
        </div>
      )}

      {card.group === "worry" && (
        <p className="text-xs text-[#4E3F33]">
          {emergency?.emergency && (
            <strong className="block text-sm text-[#8A3416]">
              {emergency.name}&apos;s emergency number: {emergency.emergency}
            </strong>
          )}
          This app can miss things.
        </p>
      )}

      {missedAt && (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#6B4212]">
          <PhoneMissed className="h-3.5 w-3.5" />
          No answer on {whenWords(missedAt)}
        </p>
      )}

      {isSample ? (
        <button
          type="button"
          onClick={() => {
            setSampleNotice(true);
            setAsking(true);
          }}
          className={callButton}
        >
          {callLabel}
        </button>
      ) : number ? (
        <a href={`tel:${number}`} onClick={() => setAsking(true)} className={callButton}>
          {callLabel}
        </a>
      ) : (
        <div className="space-y-2 rounded-2xl bg-[#FAF5EC] p-3">
          <p className="text-sm text-[#4E3F33]">
            {member.phone
              ? `${name}'s number isn't complete. Edit it to start with + and the country code.`
              : `There is no phone number for ${name} yet.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onEditFamily} className={`${BUTTON} flex-1 bg-[#2F6B55] text-white`}>
              {member.phone ? "Edit number" : "Add number"}
            </button>
            {!asking && (
              <button type="button" onClick={() => setAsking(true)} className={`${QUIET} flex-1`}>
                I called already
              </button>
            )}
          </div>
        </div>
      )}
      {sampleNotice && (
        <p role="status" className="text-sm text-[#4E3F33]">
          This is a sample person, so nothing is dialled. In your own family, this opens your phone.
        </p>
      )}

      {asking && (
        <div role="group" aria-label={`How did the call with ${name} go?`} className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => log("spoke")}
            className={`${BUTTON} border border-[#2F6B55] bg-[#2F6B55]/12 text-[#225241]`}
          >
            We spoke
          </button>
          <button type="button" disabled={saving} onClick={() => log("no_answer")} className={QUIET}>
            No answer
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setAsking(false);
              setSampleNotice(false);
              setError(null);
            }}
            className={QUIET}
          >
            Skip
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-[#8A3416]">
          {error}
        </p>
      )}
    </article>
  );
}
