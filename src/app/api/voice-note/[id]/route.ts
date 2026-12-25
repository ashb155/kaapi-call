import { NextRequest, NextResponse } from "next/server";
import { deleteVoiceNote, getFullState, getVoiceNote } from "@/lib/db";
import { deleteMediaByUrl } from "@/lib/storage";
import { requireSession } from "@/lib/session";

/** Was it saved, and has it been read? An elder can ask only about their own notes. */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = requireSession(req, "anyone");
  if (session instanceof NextResponse) return session;
  const { id } = await context.params;
  const note = getVoiceNote(session.familyId, id);
  if (!note || (session.role === "elder" && note.memberId !== session.memberId)) {
    return NextResponse.json({ error: "Voice note not found" }, { status: 404 });
  }
  return NextResponse.json(
    { note: { id: note.id, status: note.status } },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { id } = await context.params;
    const result = deleteVoiceNote(session.familyId, id);
    if (!result.deleted) {
      return NextResponse.json({ error: "Voice note not found" }, { status: 404 });
    }
    if (result.audioUrl) deleteMediaByUrl(result.audioUrl);

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      deleted: true,
      notes: state.notes,
      nudges: state.nudges,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not delete voice note";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
