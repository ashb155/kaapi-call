import { NextResponse } from "next/server";
import { spendInSample } from "./db";
import type { Session } from "./session";
import { MAX_TYPED, typedTooLong } from "./types";

// In one request. A note is translated into every language of its family, so its words cost several times more.
const MAX_CHARACTERS = { notes: MAX_TYPED.sample, characters: 2000 };
// The 25 seconds that a sample records are 0.6 MB at most, on an iPhone. How long it is, Sarvam checks: see process-note.ts.
const MAX_BYTES = 2 * 1024 * 1024;

const USED_UP = {
  notes: {
    copy: "This sample has had its 10 new notes, recaps and retries.",
    day: "The samples have had all their new notes and recaps for today.",
  },
  characters: {
    copy: "This sample has had its share of reading aloud and translating.",
    day: "The samples have had all their reading aloud and translating for today.",
  },
};

/**
 * Every route that can make Sarvam do something asks this right before it does: `notes` for a note, a recap or a
 * retry of one, `characters` for speech or a translation. Gives the answer to send instead, or null to go on.
 * It counts at once, so requests sent at the same moment can't slip past. Real families always go on, uncounted.
 * sample.test.ts lists those routes, and fails when there is a new one.
 */
export function overBudget(
  session: Session,
  what: "notes" | "characters",
  { words = "", audio }: { words?: string; audio?: Blob } = {}
): NextResponse | null {
  if (session.kind !== "sample") return null;
  const most = MAX_CHARACTERS[what];
  if (words.length > most) {
    return NextResponse.json({ error: what === "notes" ? typedTooLong("sample") : `In a sample, a text can have ${most} characters at most.` }, { status: 413 });
  }
  // Its size, because the length the phone claims proves nothing
  if (audio && audio.size > MAX_BYTES) {
    return NextResponse.json({ error: "In a sample, a recording can have 2 MB at most." }, { status: 413 });
  }
  const over = spendInSample(session.familyId, what, what === "notes" ? 1 : words.length);
  return over && NextResponse.json({ error: `${USED_UP[what][over]} You can still look around.` }, { status: 429 });
}
