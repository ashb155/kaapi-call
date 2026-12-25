import { NextResponse } from "next/server";
import { createReminder, getFullState, getMemberById } from "@/lib/db";
import { privateRoute } from "@/lib/session";
import type { CallReminder } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = privateRoute({}, async ({ session }) => {
  const state = getFullState(session.familyId, session.memberId);
  return NextResponse.json({ reminders: state.reminders, stats: state.stats });
});

export const POST = privateRoute({ body: "json" }, async ({ session, body: sent }) => {
  try {
    const body = sent as {
      memberId?: string;
      title?: string;
      dueAt?: string;
      recurrence?: CallReminder["recurrence"];
    };

    if (!body.memberId || !body.title?.trim()) {
      return NextResponse.json(
        { error: "Family member and reminder title are required." },
        { status: 400 }
      );
    }

    if (!getMemberById(session.familyId, body.memberId)) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }

    const dueAt = body.dueAt || new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const reminder = createReminder(session.familyId, {
      memberId: body.memberId,
      title: body.title,
      dueAt,
      recurrence: body.recurrence || "once",
      source: "manual",
    });

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      reminder,
      reminders: state.reminders,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not create reminder";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
