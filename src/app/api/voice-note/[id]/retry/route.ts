import { after, NextResponse } from "next/server";
import { getFullState, getVoiceNote, restartVoiceNote } from "@/lib/db";
import { processNote } from "@/lib/process-note";
import { overBudget } from "@/lib/sample-budget";
import { privateRoute } from "@/lib/session";

export const POST = privateRoute({}, async ({ session, params: { id } }) => {
  try {
    // Started here, not inside after(): a callback never runs if the phone has already hung up
    let over = null as NextResponse | null;
    const restarted = restartVoiceNote(session.familyId, id, () => !(over = overBudget(session, "notes")));
    if (over) return over;
    if (restarted) after(processNote(session.familyId, id));

    const note = getVoiceNote(session.familyId, id);
    if (!note) {
      return NextResponse.json({ error: "Voice note not found" }, { status: 404 });
    }
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      note,
      notes: state.notes,
      radar: state.radar,
      stats: state.stats,
    });
  } catch (err) {
    console.error("Could not try again:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  }
});
