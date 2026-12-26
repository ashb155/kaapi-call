// What "Ask" may read of a family, and what it may answer with. Pure: no database, network or clock.
import type { RadarCard } from "./radar";
import type { CallLogEntry, CallReminder, FamilyMember, MemoryItem, SupportedLang, VoiceNote } from "./types";

export interface AskState {
  members: FamilyMember[];
  notes: VoiceNote[]; // newest first, as are memories
  radar: RadarCard[];
  callLogs: CallLogEntry[];
  reminders: CallReminder[];
  memories: MemoryItem[];
}

/** One saved thing shown under an answer. The words in it are ours, never the model's. */
export interface AskSource {
  type: "member" | "radar" | "note" | "recap" | "reminder" | "memory";
  id: string;
  memberId: string;
  noteId?: string; // the note whose words these are
  name: string;
  at: string; // ISO string, "" when there is no date
  quote: string; // the saved words as they were said or written, "" when there are none
  language?: string;
  translations?: Partial<Record<SupportedLang, string>>; // of the quote
}

export interface AskLine extends AskSource {
  text: string; // what the model reads
}

const MOST = 400; // characters of one saved text

const WHY = { worry: "something they said sounds worrying", wants_call: "they sent a note that asks for a call", follow_up: "a follow-up is due", overdue: "it has been too long since the last call" };

const cut = (words: string) => words.slice(0, MOST);
const newest = <T extends { at: string }>(list: T[], most: number) => list.sort((a, b) => b.at.localeCompare(a.at)).slice(0, most);

/** Never a phone number or a private link, and nothing is filled in for what isn't known. */
export function familyLines(state: AskState, me: string, now: Date): AskLine[] {
  const names = new Map(state.members.map((m) => [m.id, m.name]));
  const name = (id: string) => names.get(id) ?? "";

  const people = state.members.map((m): AskLine => {
    const spoken = m.neverCalled
      ? "No call with them has been logged yet."
      : `Last spoken to ${m.lastCalledDaysAgo === 0 ? "today" : `${m.lastCalledDaysAgo} days ago`}.`;
    const who = `${m.name}${m.relation ? ` (${m.relation})` : ""}${m.city ? `, lives in ${m.city}` : ""}`;
    return { type: "member", id: m.id, memberId: m.id, name: m.name, at: "", quote: "", text: `${who}. ${m.id === me ? "This is the person asking." : spoken}` };
  });

  const radar = state.radar.filter((c) => c.group !== "good").map((c): AskLine => {
    const note = state.notes.find((n) => n.id === c.noteId);
    return {
      type: "radar", id: c.noteId ?? c.memberId, memberId: c.memberId, noteId: note?.id, name: name(c.memberId), at: note?.createdAt ?? "",
      quote: c.quote ?? "", language: note?.language, translations: note?.quoteTranslations,
      text: `${name(c.memberId)} needs a call today, because ${WHY[c.group as keyof typeof WHY]}.${c.quote ? ` They said: ${cut(c.quote)}` : ""}`,
    };
  });

  const notes = state.notes.filter((n) => n.status === "ready" && n.originalTranscript).slice(0, 40).map((n): AskLine => ({
    type: "note", id: n.id, memberId: n.memberId, noteId: n.id, name: name(n.memberId), at: n.createdAt,
    quote: n.originalTranscript, language: n.language, translations: n.translations,
    text: `Voice note from ${name(n.memberId)}: ${cut(n.translations["en-IN"] || n.originalTranscript)}`,
  }));

  const recaps = newest(
    state.callLogs.flatMap((c) =>
      c.recaps.filter((r) => r.status === "ready" && r.text).map((r): AskLine => ({
        type: "recap", id: r.id, memberId: c.memberId, name: name(c.memberId), at: r.createdAt, quote: r.text,
        text: `${name(c.callerId) || "Someone"} wrote after a call with ${name(c.memberId)}: ${cut(r.text)}`,
      }))
    ),
    15
  );

  const reminders = state.reminders.filter((r) => r.status === "pending").slice(0, 15).map((r): AskLine => ({
    type: "reminder", id: r.id, memberId: r.memberId, name: name(r.memberId), at: r.dueAt, quote: r.title,
    text: `Reminder about ${name(r.memberId)}, due on this date: ${cut(r.title)}`,
  }));

  const memories = state.memories.slice(0, 20).map((m): AskLine => {
    const story = m.storyTranscript ?? "";
    const english = m.storyTranslations?.["en-IN"] || story;
    const writing = m.docAiStatus === "parsed" ? (m.extractedText ?? "") : "";
    return {
      type: "memory", id: m.id, memberId: m.memberId, name: name(m.memberId), at: m.createdAt,
      quote: story ? `${m.title}: ${story}` : m.title, language: m.storyLanguage,
      translations: Object.fromEntries(Object.entries(m.storyTranslations ?? {}).map(([lang, words]) => [lang, `${m.title}: ${words}`])),
      text: [
        `Memory "${m.title}" of ${name(m.memberId)}`,
        [m.yearLabel, m.placeLabel].filter(Boolean).join(", "),
        english && `Story: ${cut(english)}`,
        writing && `Writing on it: ${cut(writing)}`,
      ].filter(Boolean).join(". "),
    };
  });

  return [...people, ...radar, ...notes, ...recaps, ...reminders, ...memories];
}

/** The model's answer, or null for "we don't know": it must point at lines that exist. */
export function answerFrom(result: unknown, lines: AskLine[]): { answer: string; sources: AskSource[] } | null {
  const { answer, used } = (result ?? {}) as { answer?: unknown; used?: unknown };
  if (typeof answer !== "string" || !answer.trim() || !Array.isArray(used)) return null;
  const numbers = [...new Set(used)].filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= lines.length).slice(0, 3);
  if (!numbers.length) return null;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return { answer: answer.trim(), sources: numbers.map((n) => (({ text, ...source }) => source)(lines[n - 1])) };
}

/** Mostly Latin letters. None of the other ten languages is written in them. */
export const isEnglish = (words: string): boolean =>
  (words.match(/\p{Script=Latin}/gu)?.length ?? 0) * 2 > (words.match(/\p{L}/gu)?.length ?? 0);
