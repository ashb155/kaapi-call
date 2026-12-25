import { NextRequest, NextResponse } from "next/server";
import { deleteMember, getFullState, updateMember } from "@/lib/db";
import type { SupportedLang } from "@/lib/types";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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
    };

    const updated = updateMember(id, body);
    if (!updated) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const state = getFullState();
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
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const stateBefore = getFullState();
    if (stateBefore.members.length <= 1) {
      return NextResponse.json(
        { error: "Keep at least one family member in your circle." },
        { status: 400 }
      );
    }

    const ok = deleteMember(id);
    if (!ok) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const state = getFullState();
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
