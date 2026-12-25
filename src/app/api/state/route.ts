import { NextRequest, NextResponse } from "next/server";
import { getFullState } from "@/lib/db";
import { canUse } from "@/lib/features";
import { hasSarvamKey } from "@/lib/sarvam";
import { requireSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { episodes, memories, ...state } = getFullState(session.familyId, session.memberId);
    return NextResponse.json(
      {
        mode: hasSarvamKey() ? "live" : "demo",
        configured: hasSarvamKey(),
        session,
        ...state,
        ...(canUse(session, "radio", "view") && { episodes }),
        ...(canUse(session, "memories", "view") && { memories }),
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load backend state";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
