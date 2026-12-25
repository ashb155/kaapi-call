import { NextResponse } from "next/server";
import { getFullState, getMemberById, isCardFor, logFamilyCall } from "@/lib/db";
import { privateRoute } from "@/lib/session";

export const POST = privateRoute({ body: "json" }, async ({ session, body: sent }) => {
  try {
    const body = sent as {
      memberId?: string;
      nudgeId?: string;
      called?: boolean;
      note?: string;
    };

    if (!body.memberId) {
      return NextResponse.json({ error: "memberId is required" }, { status: 400 });
    }

    if (!getMemberById(session.familyId, body.memberId)) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    if (body.nudgeId && !isCardFor(session.familyId, body.memberId, body.nudgeId)) {
      return NextResponse.json({ error: "That card has changed. Please try again." }, { status: 404 });
    }

    logFamilyCall(session.familyId, {
      memberId: body.memberId,
      nudgeId: body.nudgeId,
      called: body.called !== false,
      note: body.note,
    });

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      members: state.members,
      nudges: state.nudges,
      callLogs: state.callLogs,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to log call";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
