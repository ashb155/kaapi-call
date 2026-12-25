import { after, NextRequest, NextResponse } from "next/server";
import { getFullState, getVoiceNote, restartVoiceNote } from "@/lib/db";
import { processNote } from "@/lib/process-note";
import { requireSession } from "@/lib/session";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { id } = await context.params;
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
}
