import { NextResponse } from "next/server";
import { getFullState, updateFamilyName } from "@/lib/db";
import { privateRoute } from "@/lib/session";

export const PATCH = privateRoute({ body: "json" }, async ({ session, body }) => {
  try {
    const { name } = body as { name?: string };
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
});
