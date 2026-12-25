import { NextResponse } from "next/server";
import { getFullState } from "@/lib/db";
import { hasSarvamKey } from "@/lib/sarvam";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = getFullState();
    return NextResponse.json({
      mode: hasSarvamKey() ? "live" : "demo",
      configured: hasSarvamKey(),
      ...state,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load backend state";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
