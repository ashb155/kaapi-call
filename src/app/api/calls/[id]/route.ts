import { NextResponse } from "next/server";
import { getFullState, undoCall } from "@/lib/db";
import { privateRoute } from "@/lib/session";

/** Undo, for whoever logged the call. */
export const DELETE = privateRoute({}, async ({ session, params: { id } }) => {
  try {
    const result = undoCall(session.familyId, session.memberId, id);
    if (result === "missing") {
      return NextResponse.json({ error: "That call isn't there any more." }, { status: 404 });
    }
    if (result === "has_recap") {
      return NextResponse.json({ error: "This call has a recap now, so it stays." }, { status: 409 });
    }
    const { members, radar, callLogs, stats } = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ members, radar, callLogs, stats });
  } catch (err) {
    console.error("Could not undo a call:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  }
});
