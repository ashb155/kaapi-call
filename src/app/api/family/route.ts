import { NextResponse } from "next/server";
import { checkText } from "@/lib/contact";
import { getFullState, updateFamilyName } from "@/lib/db";
import { privateRoute } from "@/lib/session";

export const PATCH = privateRoute({ body: "json", changesFamily: true }, async ({ session, body }) => {
  try {
    const { name } = body as { name?: string };
    const problem = checkText("A family name", name ?? "", 60) ?? (name?.trim() ? null : "Family name is required");
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    const family = updateFamilyName(session.familyId, name!);
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ family, stats: state.stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not update family name";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
