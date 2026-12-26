"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  Clock,
  Ear,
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
import { oneAtATime } from "@/lib/drafts";
import { needsShowing, type NoteReason as Note, type RadarCard as Card } from "@/lib/radar";
import type { CallLogEntry, CallReminder, FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";
import { Problem } from "./Message";

export const BUTTON =
  "inline-flex min-h-11 min-w-0 max-w-full items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-center text-sm font-semibold wrap-anywhere disabled:opacity-60 [&>svg]:shrink-0";
export const QUIET = `${BUTTON} border border-[#CDBBA2] bg-[#FAF5EC] text-[#4E3F33]`;

// However long the card right under the heading is, Call waits just above the tab bar until you scroll down
// to it. From md up the tab bar is outside the part that scrolls. The scroll margins clear both bars.
const BLOCK = "z-10 space-y-2 bg-[#FFFBF4] pb-2 bottom-[4.25rem] scroll-mb-[4.25rem] scroll-mt-24 md:bottom-0 md:scroll-mb-0";
const IN_REACH = "in-[h2+article]:sticky";

/** Beside every recording that no person made. */
export const SAMPLE_VOICE = "Sample recording, AI voice";
/** On every note that came with the sample. */
export const SAMPLE_TAG = "rounded-md bg-[#D99429]/20 px-1.5 py-0.5 text-xs font-bold text-[#6B4212]";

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
  if (card.listening) return { label: "Listening", Icon: Ear, style: TERRACOTTA };
  if (card.unread) return { label: "Not read yet", Icon: Volume2, style: TERRACOTTA };
  if (card.group === "wants_call") {
    return { label: card.quote ? "Wants a call" : "New note", Icon: MessageCircle, style: TERRACOTTA };
  }
  if (card.group === "follow_up") return { label: "Follow-up due", Icon: Bell, style: TURMERIC };
  if (card.group === "overdue") return { label: "Time to call", Icon: Clock, style: TURMERIC };
  return { label: "All good", Icon: Check, style: SAGE };
}

/** Why this note asks for a call. */
function noteReason(reason: Note, name: string, note?: VoiceNote): string {
  if (reason.listening) return `Listening to ${name}'s new note.`;
  if (reason.unread) return `We couldn't read ${name}'s note.${note?.audioUrl ? " Please listen to it." : ""}`;
  const why =
    reason.group !== "worry"
      ? reason.quote && `This sounds like ${name} would like a call.`
      : reason.callNow
        ? `${name} said something that may be a worry now.`
        : `${name} mentioned a worry that sounds over.`;
  const noQuote = `We couldn't pick out one sentence. ${note?.audioUrl ? "Please listen to the note." : "Here is the whole note."}`;
  return [why, !reason.quote && noQuote].filter(Boolean).join(" ");
}

function reasonFor(card: Card, member: FamilyMember, followUp?: CallReminder): string {
  if (card.group === "follow_up") return followUp ? followUp.title : `A reminder about ${firstName(member)} is due.`;
  const goal = member.targetEveryDays === 1 ? "every day" : `every ${member.targetEveryDays} days`;
  return card.group === "overdue" ? `It's time for a call. Your goal is ${goal}.` : `Your goal is ${goal}.`;
}

/** Whose recap a follow-up came from. Undefined for a reminder that isn't from one. */
export function recapSource(reminder: CallReminder | undefined, meId: string, members: FamilyMember[]): string | undefined {
  if (reminder?.source !== "recap") return undefined;
  if (reminder.callerId === meId) return "from your recap";
  const caller = members.find((m) => m.id === reminder.callerId);
  return caller ? `from ${firstName(caller)}'s recap` : "from a call recap";
}

/** What else is waiting, said above the Call button. Null when there is only one note. */
function moreWords(card: Card): string | null {
  if (!card.noteId || card.more.length === 0) return null;
  const all: Note[] = [{ ...card, noteId: card.noteId }, ...card.more];
  const count = (n: number, one: string, many: string) => n > 0 && `${n} ${n === 1 ? one : many}`;
  const worries = all.filter((r) => r.group === "worry").length;
  const unread = all.filter((r) => r.unread).length;
  const listening = all.filter((r) => r.listening).length;
  const rest = all.length - worries - unread - listening;
  const other = rest < all.length ? "other " : "";
  const words = [
    count(worries, "worry", "worries"),
    count(unread, "note we couldn't read", "notes we couldn't read"),
    count(listening, "note being read", "notes being read"),
    count(rest, `${other}note`, `${other}notes`),
  ].filter(Boolean);
  return `${words.join(", ")}${card.daysSinceCall === null ? "" : " since the last call"}. More below.`;
}

/** What was said in the reader's language, or in English. Null when there is no real translation to show. */
function translationFor(reason: Note, note: VoiceNote, lang: SupportedLang): { label: string; text: string } | null {
  const isWholeNote = !reason.quote || reason.quote === note.originalTranscript.trim();
  for (const to of [lang, "en-IN" as const]) {
    if (to === note.language) return null; // they can read the original
    const quote = isWholeNote ? undefined : note.quoteTranslations?.[to];
    if (quote) return { label: `In ${languageName(to)}`, text: quote };
    const whole = note.translations[to];
    if (whole) return { label: `${isWholeNote ? "In" : "The whole note in"} ${languageName(to)}`, text: whole };
  }
  return { label: "", text: "" };
}

interface NoteWordsProps {
  reason: Note;
  note?: VoiceNote;
  name: string;
  displayLang: SupportedLang;
  seniorMode: boolean;
  onRetryNote: (noteId: string) => void;
}

/** One note on the card: why it matters, its own words, where they came from, and the recording. */
function NoteWords({ reason, note, name, displayLang, seniorMode, onRetryNote }: NoteWordsProps) {
  const words = reason.quote ?? (note?.status === "ready" ? note.originalTranscript.trim() : "");
  const translation = note && words ? translationFor(reason, note, displayLang) : null;
  const language = note ? languageName(note.language) : "";
  const small = seniorMode ? "text-base" : "text-sm";
  return (
    <div className="space-y-2.5">
      <p className={`break-words text-[#4E3F33] ${small}`}>{noteReason(reason, name, note)}</p>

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
          <p className="min-w-0 flex-1 basis-36 break-words text-xs text-[#6E5B4B]">
            From {name}&apos;s {note.sourceMode === "demo" ? "sample note" : note.audioUrl ? "voice note" : "typed note"}
            {language && ` in ${language}`}, {whenWords(note.createdAt)}
            {note.sourceMode === "demo" && !note.audioUrl && ". It has no recording."}
          </p>
          {note.audioUrl && (
            <Listen url={note.audioUrl} label={note.sourceMode === "demo" ? SAMPLE_VOICE : `Listen to ${name}`} />
          )}
          {reason.unread && (
            <button type="button" onClick={() => onRetryNote(note.id)} className={QUIET}>
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface RadarCardProps {
  card: Card;
  member: FamilyMember;
  notes: VoiceNote[]; // the family's
  followUp?: CallReminder;
  followUpFrom?: string; // from recapSource
  missedAt?: string; // when someone last tried, if nobody has got through since
  isSample: boolean;
  displayLang: SupportedLang;
  seniorMode: boolean;
  asking: boolean; // did they call? then how did it go?
  inView: boolean; // bring the button or the next step on screen
  paused: boolean; // the cards just moved, so a tap may be meant for someone else
  onCall: () => void;
  onSkip: () => void;
  onLog: (outcome: CallLogEntry["outcome"]) => Promise<void>;
  onRetryNote: (noteId: string) => void;
  onEditFamily: () => void;
}

/** One person on Radar: why they need a call, in their own words, and the button to call them. */
export function RadarCard({
  card,
  member,
  notes,
  followUp,
  followUpFrom,
  missedAt,
  isSample,
  displayLang,
  seniorMode,
  asking,
  inView,
  paused,
  onCall,
  onSkip,
  onLog,
  onRetryNote,
  onEditFamily,
}: RadarCardProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guard] = useState(oneAtATime);
  const block = useRef<HTMLDivElement | null>(null);
  const top = useRef<HTMLDivElement | null>(null);
  const [tall, setTall] = useState(false); // fixed in place, it would hide too much of the card

  function measure() {
    const height = block.current!.offsetHeight;
    const room = window.innerHeight - parseFloat(getComputedStyle(block.current!).bottom);
    // With the page at its top, the name, the badge and what else is waiting have to stay clear of it
    const topEnds = top.current!.getBoundingClientRect().bottom + window.scrollY;
    setTall(height > window.innerHeight / 3 || topEnds + height > room);
  }
  useLayoutEffect(measure); // each time, because something above the card may have come or gone
  useLayoutEffect(() => {
    const sizes = new ResizeObserver(measure); // larger text, or a font that arrives late
    sizes.observe(block.current!);
    sizes.observe(top.current!);
    window.addEventListener("resize", measure);
    return () => {
      sizes.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // The next step is on screen after tapping Call, and again on coming back from the phone's dialler.
  // Or someone else's Call, when their worry has come above it since. Not while something is being typed.
  useEffect(() => {
    if (!inView) return;
    const show = () => {
      if (asking || !document.activeElement?.matches("input, textarea, select")) {
        block.current?.scrollIntoView({ block: "nearest" });
      }
    };
    show();
    document.addEventListener("visibilitychange", show);
    return () => document.removeEventListener("visibilitychange", show);
  }, [asking, inView, tall]);

  const name = firstName(member);
  const badge = badgeFor(card);
  const noteWith = (id: string) => notes.find((n) => n.id === id);
  const shown = card.more.filter(needsShowing);
  const uncounted = card.more.length - shown.length;
  const waiting = moreWords(card);
  const wordsProps = { name, displayLang, seniorMode, onRetryNote };
  const emergency = card.callNow ? COUNTRIES.find((c) => c.code === member.country) : undefined;
  const number = normalisePhone(member.phone, member.country ?? "");
  const small = seniorMode ? "text-base" : "text-sm";
  const off = { "aria-disabled": paused || undefined };
  const dim = paused ? "opacity-60" : "";
  const callButton = `${BUTTON} ${dim} min-h-12 w-full text-base text-white ${card.callNow ? "bg-[#9F3E1E]" : "bg-[#2F6B55]"}`;
  const callLabel = (
    <>
      <Phone className="h-4 w-4" />
      {card.callNow ? `Call now: ${name}` : `Call ${name}`}
    </>
  );

  const log = (outcome: CallLogEntry["outcome"]) => guard(async () => {
    setSaving(true);
    setError(null);
    try {
      await onLog(outcome);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That wasn't saved. Please try again.");
    } finally {
      setSaving(false);
    }
  });

  return (
    <article
      aria-label={`${member.name}: ${badge.label}`}
      className={`space-y-2.5 rounded-2xl border bg-[#FFFBF4] p-4 ${
        card.callNow ? "border-[#9F3E1E]" : "border-[#E8DCCA]"
      }`}
    >
      <div ref={top} className="space-y-2.5">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div
            aria-hidden
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
            style={{ backgroundColor: member.accentColor }}
          >
            {member.avatarInitials}
          </div>
          <div className="min-w-0 flex-1 basis-24">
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

        {/* Up here and not by the button, so it is seen before calling however long the card is */}
        {waiting && <p className={`font-semibold text-[#8A3416] ${small}`}>{waiting}</p>}
      </div>

      {card.noteId ? (
        <NoteWords reason={{ ...card, noteId: card.noteId }} note={noteWith(card.noteId)} {...wordsProps} />
      ) : (
        <p className={`break-words text-[#4E3F33] ${small}`}>
          {reasonFor(card, member, followUp)}
          {followUpFrom && (
            <span className="block text-xs text-[#6E5B4B]">{followUpFrom.replace("from", "From")}</span>
          )}
        </p>
      )}

      {missedAt && (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#6B4212]">
          <PhoneMissed className="h-3.5 w-3.5" />
          No answer on {whenWords(missedAt)}
        </p>
      )}

      <div
        ref={block}
        className={`${BLOCK} ${tall ? "" : IN_REACH}`}
        onClickCapture={(e) => {
          if (!paused) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {card.group === "worry" && <p className="text-xs text-[#4E3F33]">This app can miss things.</p>}
        {emergency?.emergency && (
          <p className="text-sm font-bold text-[#8A3416]">
            Emergency number ({emergency.name}): {emergency.emergency}
          </p>
        )}
        {asking ? (
          <div role="group" aria-label={`How did the call with ${name} go?`} className="space-y-2">
            <p className="text-sm font-semibold text-[#231A14]">
              {isSample
                ? "This is a sample person, so nothing is dialled. In your own family, this opens your phone."
                : "How did it go?"}
            </p>
            <div className={`grid grid-cols-2 gap-2 ${dim}`}>
              <button
                type="button"
                disabled={saving}
                {...off}
                onClick={() => log("spoke")}
                className={`${BUTTON} border border-[#2F6B55] bg-[#2F6B55]/12 text-[#225241]`}
              >
                We spoke
              </button>
              <button type="button" disabled={saving} {...off} onClick={() => log("no_answer")} className={QUIET}>
                No answer
              </button>
              {!isSample && number && (
                <a href={`tel:${number}`} {...off} className={QUIET}>
                  <Phone className="h-4 w-4" />
                  Call again
                </a>
              )}
              <button
                type="button"
                disabled={saving}
                {...off}
                onClick={() => {
                  setError(null);
                  onSkip();
                }}
                className={`${QUIET} ${isSample || !number ? "col-span-2" : ""}`}
              >
                Skip
              </button>
            </div>
          </div>
        ) : isSample ? (
          <button type="button" {...off} onClick={onCall} className={callButton}>
            {callLabel}
          </button>
        ) : number ? (
          <a href={`tel:${number}`} {...off} onClick={onCall} className={callButton}>
            {callLabel}
          </a>
        ) : (
          <div className="space-y-2 rounded-xl bg-[#FAF5EC] p-3">
            <p className="text-sm text-[#4E3F33]">
              {member.phone
                ? `${name}'s number isn't complete. Edit it to start with + and the country code.`
                : `There is no phone number for ${name} yet.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onEditFamily} className={`${BUTTON} flex-1 bg-[#2F6B55] text-white`}>
                {member.phone ? "Edit number" : "Add number"}
              </button>
              <button type="button" onClick={onCall} className={`${QUIET} flex-1`}>
                I called already
              </button>
            </div>
          </div>
        )}
        {error && (
          <Problem>{error}</Problem>
        )}
      </div>

      {card.more.length > 0 && (
        <ul aria-label={`More from ${name}`} className="space-y-3">
          {shown.map((reason) => (
            <li key={reason.noteId} className="border-t border-[#E8DCCA] pt-3">
              <NoteWords reason={reason} note={noteWith(reason.noteId)} {...wordsProps} />
            </li>
          ))}
          {uncounted > 0 && (
            <li className={`border-t border-[#E8DCCA] pt-3 text-[#4E3F33] ${small}`}>
              {uncounted === 1
                ? `1 more note sounds like ${name} would like a call.`
                : `${uncounted} more notes sound like ${name} would like a call.`}
            </li>
          )}
        </ul>
      )}
    </article>
  );
}
