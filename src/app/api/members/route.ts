import { NextResponse } from "next/server";
import { checkContact } from "@/lib/contact";
import { getFullState, getMembers, insertMember } from "@/lib/db";
import { privateRoute } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

const MOST_PEOPLE = 30;

export const POST = privateRoute({ body: "json", changesFamily: true }, async ({ session, body: sent }) => {
  try {
    const body = sent as {
      name?: string;
      relation?: string;
      city?: string;
      preferredLang?: SupportedLang;
      targetEveryDays?: number;
      voiceGender?: "female" | "male";
      bio?: string;
      role?: "caller" | "elder";
    };

    const contact = checkContact(sent);
    if (typeof contact === "string") return NextResponse.json({ error: contact }, { status: 400 });
    if (!body.name?.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    if (body.role && body.role !== "caller" && body.role !== "elder") {
      return NextResponse.json({ error: "Choose what this person can do." }, { status: 400 });
    }
    if (getMembers(session.familyId).length >= MOST_PEOPLE) {
      return NextResponse.json({ error: `A family can have ${MOST_PEOPLE} people at most.` }, { status: 400 });
    }

    const member = insertMember(session.familyId, {
      ...contact,
      name: body.name,
      relation: body.relation,
      city: body.city,
      preferredLang: body.preferredLang || "en-IN",
      targetEveryDays: body.targetEveryDays,
      voiceGender: body.voiceGender,
      bio: body.bio,
      role: body.role,
    });

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ member, members: state.members, radar: state.radar, stats: state.stats });
  } catch (err) {
    console.error("Could not add family member:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "They weren't added. Please try again." }, { status: 500 });
  }
});
