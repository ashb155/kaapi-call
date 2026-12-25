import { NextRequest, NextResponse } from "next/server";
import { getFullState, updateFamilyName } from "@/lib/db";
import { requireSession } from "@/lib/session";

export async function PATCH(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { name } = (await req.json()) as { name?: string };
    if (!name?.trim()) {
      return NextResponse.json({ error: "Family name is required" }, { status: 400 });
    }
    const family = updateFamilyName(session.familyId, name);
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ family, stats: state.stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not update family name";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
