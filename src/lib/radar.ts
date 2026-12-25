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

export interface RadarCard {
  memberId: string;
  group: RadarGroup;
  callNow: boolean;
  unread: boolean;
  noteId: string | null;
  quote: string | null;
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
        noteId: null,
        quote: null,
        followUpId: null,
        // Full 24-hour days that have passed, not calendar dates, so no time zone is involved
        daysSinceCall: called ? Math.floor((now - lastSpoke) / DAY_MS) : null,
        // If the date can't be read, assume the longest wait: since they were added
        waitingSince: [since, member.addedAt].find((d) => !Number.isNaN(ms(d))) ?? input.now.toISOString(),
        ...over,
      });

      const reasons: RadarCard[] = [];

      for (const note of input.notes) {
        // A note still being read has nothing to say yet
        if (note.memberId !== member.id || note.status === "processing" || cleared(note.createdAt)) continue;
        const reading = note.status === "ready" ? note.reading : null;
        if (!reading) {
          reasons.push(reason("wants_call", note.createdAt, { noteId: note.id, unread: note.status === "failed" }));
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

      return reasons.sort(byUrgency)[0];
    })
    .sort(byUrgency);
}
