/**
 * Decides who needs a call, and why. The AI only reads a note; the order is decided here.
 * Everything comes from the input: no clock, network, database or environment.
 */
export type RadarGroup = "worry" | "wants_call" | "follow_up" | "overdue" | "good";

export interface NoteReading {
  worry: "none" | "past" | "now";
  wantsCall: boolean;
  quoteIndex: number | null; // position in splitSentences(transcript), from 0
}

export interface RadarNote {
  id: string;
  memberId: string;
  createdAt: string;
  status: "processing" | "ready" | "failed";
  transcript: string;
  reading: NoteReading | null;
}

export interface RadarInput {
  me: string;
  now: Date;
  members: { id: string; everyDays: number; addedAt: string }[];
  notes: RadarNote[];
  calls: { memberId: string; at: string; outcome: "spoke" | "no_answer" }[];
  followUps: { id: string; memberId: string; dueAt: string; done: boolean }[];
}

/** One note as a reason for a call. */
export interface NoteReason {
  noteId: string;
  group: RadarGroup;
  callNow: boolean;
  unread: boolean; // reading it failed
  listening: boolean; // it is being read now, for the first time or again
  quote: string | null;
}

export interface RadarCard extends Omit<NoteReason, "noteId"> {
  memberId: string;
  noteId: string | null;
  more: NoteReason[]; // their other notes that ask for a call. One "We spoke" clears these too, so show them.
  followUpId: string | null;
  daysSinceCall: number | null; // null when they were never called
  waitingSince: string; // the note, follow-up or last call that put them in this group
}

const ORDER: RadarGroup[] = ["worry", "wants_call", "follow_up", "overdue", "good"];
const DAY_MS = 86_400_000;

/** Milliseconds, or NaN. A date without a time and a time zone is NaN too, or the server's zone would decide it. */
const ms = (date: string): number => (/T\d\d:\d\d.*(Z|[+-]\d\d:?\d\d)$/.test(date) ? Date.parse(date) : NaN);

/** Exact pieces of the text, trimmed. The locale is fixed so that a saved quoteIndex keeps its meaning. */
export function splitSentences(text: string): string[] {
  return [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)]
    // The standard rules join "ಇದೆ. tablet": a small English letter after the full stop
    .flatMap(({ segment }) => segment.split(/(?<=[^\p{Script=Latin}\p{N}\p{P}\s]\.)\s+/u))
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/** A note whose words must be seen before calling anyone. The rest can wait, or be a count. */
export const needsShowing = (r: Omit<NoteReason, "noteId">) => r.group === "worry" || r.unread || r.listening || !r.quote;

/** Moves the person being called up, but never past a worry or a note nobody has read. Everyone else keeps their place. */
export function callingFirst(cards: RadarCard[], memberId: string | null): RadarCard[] {
  const at = cards.findIndex((c) => c.memberId === memberId);
  if (at < 0) return cards;
  const above = cards.slice(0, at);
  const to = above.findLastIndex((c) => (c.noteId !== null && needsShowing(c)) || c.more.some(needsShowing)) + 1;
  return [...above.slice(0, to), cards[at], ...above.slice(to), ...cards.slice(at + 1)];
}

/** One card per person except `me`, most urgent first. Notes about people not in `members` are ignored. */
export function decideRadar(input: RadarInput): RadarCard[] {
  const now = input.now.getTime();

  // Each person can have several reasons for a call. The same rule picks their top reason and sorts the family:
  // group, then happening now, then the longest wait. Ties keep the order they came in.
  const byUrgency = (a: RadarCard, b: RadarCard) =>
    ORDER.indexOf(a.group) - ORDER.indexOf(b.group) ||
    Number(b.callNow) - Number(a.callNow) ||
    ms(a.waitingSince) - ms(b.waitingSince);

  return input.members
    .filter((m) => m.id !== input.me)
    .map((member) => {
      // A call with a future or unreadable date proves nothing, so it clears nothing
      const lastSpoke = Math.max(
        ...input.calls
          .filter((c) => c.memberId === member.id && c.outcome === "spoke" && ms(c.at) <= now)
          .map((c) => ms(c.at))
      ); // -Infinity when they never spoke
      const called = lastSpoke > -Infinity;
      // Strictly later. At the same moment, or if the date can't be read, the reason stays.
      const cleared = (date: string) => lastSpoke > ms(date);

      const reason = (group: RadarGroup, since: string, over: Partial<RadarCard> = {}): RadarCard => ({
        memberId: member.id,
        group,
        callNow: false,
        unread: false,
        listening: false,
        noteId: null,
        quote: null,
        more: [],
        followUpId: null,
        // Full 24-hour days that have passed, not calendar dates, so no time zone is involved
        daysSinceCall: called ? Math.floor((now - lastSpoke) / DAY_MS) : null,
        // If the date can't be read, assume the longest wait: since they were added
        waitingSince: [since, member.addedAt].find((d) => !Number.isNaN(ms(d))) ?? input.now.toISOString(),
        ...over,
      });

      const reasons: RadarCard[] = [];

      for (const note of input.notes) {
        if (note.memberId !== member.id || cleared(note.createdAt)) continue;
        const reading = note.status === "ready" ? note.reading : null;
        if (!reading) {
          // Nobody knows what it says yet, so it asks for a call. It keeps this place while it is tried again.
          reasons.push(
            reason("wants_call", note.createdAt, {
              noteId: note.id,
              unread: note.status === "failed",
              listening: note.status === "processing",
            })
          );
        } else if (reading.worry !== "none" || reading.wantsCall) {
          reasons.push(
            reason(reading.worry !== "none" ? "worry" : "wants_call", note.createdAt, {
              noteId: note.id,
              callNow: reading.worry === "now",
              quote: splitSentences(note.transcript)[reading.quoteIndex ?? -1] ?? null,
            })
          );
        }
      }

      for (const f of input.followUps) {
        // An unreadable due date counts as due
        if (f.memberId !== member.id || f.done || ms(f.dueAt) > now || cleared(f.dueAt)) continue;
        reasons.push(reason("follow_up", f.dueAt, { followUpId: f.id }));
      }

      // Someone never called counts from the day they were added. An unreadable date counts as overdue.
      const since = called ? new Date(lastSpoke).toISOString() : member.addedAt;
      const withinGap = now - ms(since) < member.everyDays * DAY_MS;
      reasons.push(reason(withinGap ? "good" : "overdue", since));

      const [top, ...rest] = reasons.sort(byUrgency);
      // Worries, then notes nobody has read, then the rest. Sorting keeps the order they already have inside each.
      const rank = (r: NoteReason) => (r.group === "worry" ? 0 : r.unread || r.listening ? 1 : 2);
      top.more = rest
        .flatMap(({ noteId, group, callNow, unread, listening, quote }) =>
          noteId ? [{ noteId, group, callNow, unread, listening, quote }] : []
        )
        .sort((a, b) => rank(a) - rank(b));
      return top;
    })
    .sort(byUrgency);
}
