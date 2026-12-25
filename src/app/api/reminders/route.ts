import { NextRequest, NextResponse } from "next/server";
import { createReminder, getFullState, getMemberById } from "@/lib/db";
import { requireSession } from "@/lib/session";
import type { CallReminder } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  const state = getFullState(session.familyId, session.memberId);
  return NextResponse.json({ reminders: state.reminders, stats: state.stats });
}

export async function POST(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const body = (await req.json()) as {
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
}
