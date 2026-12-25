import { NextRequest, NextResponse } from "next/server";
import { getFullState, insertMember } from "@/lib/db";
import type { SupportedLang } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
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

    if (!body.name?.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }

    const member = insertMember({
      name: body.name,
      relation: body.relation || "Family",
      city: body.city || "India",
      phone: body.phone || "+91",
      preferredLang: body.preferredLang || "en-IN",
      targetEveryDays: body.targetEveryDays,
      voiceGender: body.voiceGender,
      bio: body.bio,
    });

    const state = getFullState();
    return NextResponse.json({ member, members: state.members, stats: state.stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not add family member";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
