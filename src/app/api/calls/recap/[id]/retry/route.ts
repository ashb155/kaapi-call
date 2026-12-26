import { after, NextResponse } from "next/server";
import { getFullState, getRecap, restartRecap } from "@/lib/db";
import { processRecap } from "@/lib/process-note";
import { overBudget } from "@/lib/sample-budget";
import { privateRoute } from "@/lib/session";

export const POST = privateRoute({}, async ({ session, params: { id } }) => {
  try {
    // Started here, not inside after(): a callback never runs if the phone has already hung up
    let over = null as NextResponse | null;
    const restarted = restartRecap(session.familyId, id, () => !(over = overBudget(session, "notes")));
    if (over) return over;
    if (restarted) after(processRecap(session.familyId, id));
    if (!getRecap(session.familyId, id)) {
      return NextResponse.json({ error: "Recap not found" }, { status: 404 });
    }
    const { callLogs, reminders } = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ callLogs, reminders });
  } catch (err) {
    console.error("Could not read a recap again:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  }
});
