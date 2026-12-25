import { NextRequest, NextResponse } from "next/server";
import { deleteMember, getFullState, updateMember } from "@/lib/db";
import { requireSession } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      name?: string;
      relation?: string;
      city?: string;
      phone?: string;
      preferredLang?: SupportedLang;
      targetEveryDays?: number;
      voiceGender?: "female" | "male";
      bio?: string;
      role?: "caller" | "elder";
    };

    if (body.role !== undefined) {
      if (session.kind === "sample") {
        return NextResponse.json({ error: "The sample family has no private links." }, { status: 403 });
      }
      if (body.role !== "caller" && body.role !== "elder") {
        return NextResponse.json({ error: "Choose what this person can do." }, { status: 400 });
      }
      if (id === session.memberId && body.role !== "caller") {
        return NextResponse.json({ error: "You can't change what your own link does." }, { status: 400 });
      }
    }

    const updated = updateMember(session.familyId, id, body);
    if (!updated) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      member: updated,
      members: state.members,
      nudges: state.nudges,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not update member";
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
    // So a family always has someone left who can open it
    if (id === session.memberId) {
      return NextResponse.json({ error: "You can't remove yourself." }, { status: 400 });
    }

    const ok = deleteMember(session.familyId, id);
    if (!ok) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      deleted: true,
      members: state.members,
      nudges: state.nudges,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not delete member";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
