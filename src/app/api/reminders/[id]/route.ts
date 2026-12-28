import { NextResponse } from "next/server";
import { deleteReminder, getFullState, getMemberById, updateReminder } from "@/lib/db";
import { privateRoute } from "@/lib/session";
import type { CallReminder } from "@/lib/types";
import { reminderDate } from "@/lib/when";

export const PATCH = privateRoute({ body: "json" }, async ({ session, params: { id }, body: sent }) => {
  try {
    const body = sent as {
      status?: CallReminder["status"];
      snoozeHours?: number;
      dueAt?: string;
      title?: string;
      recurrence?: CallReminder["recurrence"];
      memberId?: string;
    };

    const moveTo =
      body.snoozeHours && body.snoozeHours > 0 ? Date.now() + body.snoozeHours * 3600 * 1000 : body.dueAt;
    const due = moveTo ? reminderDate(moveTo) : undefined;
    if (due === null) {
      return NextResponse.json({ error: "Pick a date and time from the last year to 10 years ahead." }, { status: 400 });
    }

    if (body.status && !["pending", "done"].includes(body.status)) {
      return NextResponse.json({ error: "A reminder is either waiting or done." }, { status: 400 });
    }
    if (body.recurrence && !["once", "daily", "weekly"].includes(body.recurrence)) {
      return NextResponse.json({ error: "Choose once, daily or weekly." }, { status: 400 });
    }
    if (body.title !== undefined && !String(body.title).trim()) {
      return NextResponse.json({ error: "Reminder title is required." }, { status: 400 });
    }
    if (body.memberId !== undefined && !getMemberById(session.familyId, String(body.memberId))) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }

    const updated = updateReminder(session.familyId, id, {
      status: body.status,
      dueAt: due?.toISOString(),
      title: body.title,
      recurrence: body.recurrence,
      memberId: body.memberId,
    });
    if (!updated) {
      return NextResponse.json({ error: "Reminder not found" }, { status: 404 });
    }
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      reminder: updated,
      reminders: state.reminders,
      stats: state.stats,
    });
  } catch (err) {
    console.error("Could not change a reminder:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "The reminder wasn't changed. Please try again." }, { status: 500 });
  }
});

export const DELETE = privateRoute({}, async ({ session, params: { id } }) => {
  try {
    const ok = deleteReminder(session.familyId, id);
    if (!ok) {
      return NextResponse.json({ error: "Reminder not found" }, { status: 404 });
    }
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      deleted: true,
      reminders: state.reminders,
      stats: state.stats,
    });
  } catch (err) {
    console.error("Could not delete a reminder:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "The reminder wasn't deleted. Please try again." }, { status: 500 });
  }
});
