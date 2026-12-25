import { NextRequest, NextResponse } from "next/server";
import { getFullState, insertMember } from "@/lib/db";
import { requireSession } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export async function POST(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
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
      role?: "caller" | "elder";
    };

    if (!body.name?.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    if (body.role && body.role !== "caller" && body.role !== "elder") {
      return NextResponse.json({ error: "Choose what this person can do." }, { status: 400 });
    }

    const member = insertMember(session.familyId, {
      name: body.name,
      relation: body.relation,
      city: body.city,
      phone: body.phone,
      preferredLang: body.preferredLang || "en-IN",
      targetEveryDays: body.targetEveryDays,
      voiceGender: body.voiceGender,
      bio: body.bio,
      role: body.role,
    });

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ member, members: state.members, stats: state.stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not add family member";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
