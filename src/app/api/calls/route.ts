import { NextResponse } from "next/server";
import { getFullState, getMemberById, logCall } from "@/lib/db";
import { phoneId, privateRoute } from "@/lib/session";

/** One tap on "We spoke" or "No answer". */
export const POST = privateRoute({ body: "json" }, async ({ session, body }) => {
  try {
    const { memberId, outcome } = body;
    if (typeof memberId !== "string" || !getMemberById(session.familyId, memberId)) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    if (outcome !== "spoke" && outcome !== "no_answer") {
      return NextResponse.json({ error: "Choose We spoke or No answer." }, { status: 400 });
    }
    const callId = logCall(session.familyId, session.memberId, memberId, outcome, phoneId(body.id));
    const { members, radar, callLogs, stats } = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ callId, members, radar, callLogs, stats });
  } catch (err) {
    console.error("Could not log a call:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "That wasn't saved. Please try again." }, { status: 500 });
  }
});
