import { NextRequest, NextResponse } from "next/server";
import { getFullState, logFamilyCall } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      memberId?: string;
      nudgeId?: string;
      called?: boolean;
      note?: string;
    };

    if (!body.memberId) {
      return NextResponse.json({ error: "memberId is required" }, { status: 400 });
    }

    logFamilyCall({
      memberId: body.memberId,
      nudgeId: body.nudgeId,
      called: body.called !== false,
      note: body.note,
    });

    const state = getFullState();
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
}
