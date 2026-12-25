import { NextRequest, NextResponse } from "next/server";
import { deleteReminder, getFullState, updateReminder } from "@/lib/db";
import { requireSession } from "@/lib/session";
import type { CallReminder } from "@/lib/types";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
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
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { id } = await context.params;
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
}
