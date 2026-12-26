import { NextResponse } from "next/server";
import { dismissRecap, getFullState, getRecap } from "@/lib/db";
import { privateRoute } from "@/lib/session";

/** For a recap with no words in it, which can never be read. The recording stays. */
export const POST = privateRoute({}, async ({ session, params: { id } }) => {
  try {
    dismissRecap(session.familyId, id);
    if (!getRecap(session.familyId, id)) {
      return NextResponse.json({ error: "Recap not found" }, { status: 404 });
    }
    const { callLogs } = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ callLogs });
  } catch (err) {
    console.error("Could not dismiss a recap:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  }
});
