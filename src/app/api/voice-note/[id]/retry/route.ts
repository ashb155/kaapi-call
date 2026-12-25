import { after, NextResponse } from "next/server";
import { getFullState, getVoiceNote, restartVoiceNote } from "@/lib/db";
import { processNote } from "@/lib/process-note";
import { privateRoute } from "@/lib/session";

export const POST = privateRoute({}, async ({ session, params: { id } }) => {
  try {
    // Started here, not inside after(): a callback never runs if the phone has already hung up
    if (restartVoiceNote(session.familyId, id)) after(processNote(session.familyId, id));

    const note = getVoiceNote(session.familyId, id);
    if (!note) {
      return NextResponse.json({ error: "Voice note not found" }, { status: 404 });
    }
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      note,
      notes: state.notes,
      nudges: state.nudges,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not try again";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
