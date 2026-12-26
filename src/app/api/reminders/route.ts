import { NextResponse } from "next/server";
import { createReminder, getFullState, getMemberById } from "@/lib/db";
import { privateRoute } from "@/lib/session";
import type { CallReminder } from "@/lib/types";
import { reminderDate } from "@/lib/when";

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

    if (body.recurrence && !["once", "daily", "weekly"].includes(body.recurrence)) {
      return NextResponse.json({ error: "Choose once, daily or weekly." }, { status: 400 });
    }
    const due = reminderDate(body.dueAt || Date.now() + 2 * 60 * 60 * 1000);
    if (!due) {
      return NextResponse.json({ error: "Pick a date and time from the last year to 10 years ahead." }, { status: 400 });
    }
    const reminder = createReminder(session.familyId, {
      memberId: body.memberId,
      title: body.title,
      dueAt: due.toISOString(),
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
    console.error("Could not create a reminder:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "The reminder wasn't saved. Please try again." }, { status: 500 });
  }
});
