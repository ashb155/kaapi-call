import { NextResponse } from "next/server";
import { getFullState } from "@/lib/db";
import { canUse } from "@/lib/features";
import { hasSarvamKey } from "@/lib/sarvam";
import { privateRoute } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = privateRoute({}, async ({ session }) => {
  try {
    const { episodes, memories, ...state } = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      mode: hasSarvamKey() ? "live" : "demo",
      configured: hasSarvamKey(),
      session,
      ...state,
      ...(canUse(session, "radio", "view") && { episodes }),
      ...(canUse(session, "memories", "view") && { memories }),
    });
  } catch (err) {
    console.error("Failed to load backend state:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "We couldn't load your family. Please try again." }, { status: 500 });
  }
});
