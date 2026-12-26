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
    result.urls.forEach(deleteMediaByUrl);

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      deleted: true,
      notes: state.notes,
      radar: state.radar,
      stats: state.stats,
    });
  } catch (err) {
    console.error("Could not delete voice note:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "The note wasn't deleted. Please try again." }, { status: 500 });
  }
});
