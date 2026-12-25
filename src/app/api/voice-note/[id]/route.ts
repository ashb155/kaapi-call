import { NextResponse } from "next/server";
import { deleteVoiceNote, getFullState, getVoiceNote } from "@/lib/db";
import { deleteMediaByUrl } from "@/lib/storage";
import { privateRoute } from "@/lib/session";

/** Was it saved, and has it been read? An elder can ask only about their own notes. */
export const GET = privateRoute({ who: "anyone" }, async ({ session, params: { id } }) => {
  const note = getVoiceNote(session.familyId, id);
  if (!note || (session.role === "elder" && note.memberId !== session.memberId)) {
    return NextResponse.json({ error: "Voice note not found" }, { status: 404 });
  }
  return NextResponse.json({ note: { id: note.id, status: note.status } });
});

export const DELETE = privateRoute({}, async ({ session, params: { id } }) => {
  try {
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
});
