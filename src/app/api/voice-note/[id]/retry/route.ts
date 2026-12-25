import { after, NextRequest, NextResponse } from "next/server";
import { getFullState, getVoiceNote, restartVoiceNote } from "@/lib/db";
import { processNote } from "@/lib/process-note";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    // Started here, not inside after(): a callback never runs if the phone has already hung up
    if (restartVoiceNote(id)) after(processNote(id));

    const note = getVoiceNote(id);
    if (!note) {
      return NextResponse.json({ error: "Voice note not found" }, { status: 404 });
    }
    const state = getFullState();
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
