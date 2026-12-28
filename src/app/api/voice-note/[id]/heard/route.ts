import { NextResponse } from "next/server";
import { getFullState, toggleNoteHeard } from "@/lib/db";
import { privateRoute } from "@/lib/session";

export const POST = privateRoute({}, async ({ session, params: { id } }) => {
  try {
    const heardBy = toggleNoteHeard(session.familyId, id, session.memberId);
    if (!heardBy) {
      return NextResponse.json({ error: "Voice note not found" }, { status: 404 });
    }
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      heardBy,
      notes: state.notes,
    });
  } catch (err) {
    console.error("Could not update heard status:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "Couldn't update that right now. Please try again." }, { status: 500 });
  }
});
