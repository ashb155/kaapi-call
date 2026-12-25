import { NextResponse } from "next/server";
import { deleteReminder, getFullState, updateReminder } from "@/lib/db";
import { privateRoute } from "@/lib/session";
import type { CallReminder } from "@/lib/types";

export const PATCH = privateRoute({ body: "json" }, async ({ session, params: { id }, body: sent }) => {
  try {
    const body = sent as {
      status?: CallReminder["status"];
      snoozeHours?: number;
      dueAt?: string;
    };

    let dueAt = body.dueAt;
    if (body.snoozeHours && body.snoozeHours > 0) {
      dueAt = new Date(Date.now() + body.snoozeHours * 3600 * 1000).toISOString();
    }

    const updated = updateReminder(session.familyId, id, { status: body.status, dueAt });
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
    const message = err instanceof Error ? err.message : "Could not update reminder";
    return NextResponse.json({ error: message }, { status: 500 });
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
    const message = err instanceof Error ? err.message : "Could not delete reminder";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
