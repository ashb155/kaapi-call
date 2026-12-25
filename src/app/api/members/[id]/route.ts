import { NextResponse } from "next/server";
import { deleteMember, getFullState, updateMember } from "@/lib/db";
import { privateRoute } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export const PATCH = privateRoute({ body: "json" }, async ({ session, params: { id }, body: sent }) => {
  try {
    const body = sent as {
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
});

export const DELETE = privateRoute({}, async ({ session, params: { id } }) => {
  try {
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
});
