import { NextRequest, NextResponse } from "next/server";
import { getFullState, updateFamilyName } from "@/lib/db";

export async function PATCH(req: NextRequest) {
  try {
    const { name } = (await req.json()) as { name?: string };
    if (!name?.trim()) {
      return NextResponse.json({ error: "Family name is required" }, { status: 400 });
    }
    const family = updateFamilyName(name);
    const state = getFullState();
    return NextResponse.json({ family, stats: state.stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not update family name";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
