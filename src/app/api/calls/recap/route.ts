import { NextRequest, NextResponse } from "next/server";
import { attachRecapFollowup, getFullState, getMemberById } from "@/lib/db";
import {
  chatCompletionJson,
  hasSarvamKey,
  transcribeAudio,
  translateText,
} from "@/lib/sarvam";
import { requireSession } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

interface RecapJson {
  nextHeadline: string;
  nextStarterEn: string;
  followUpDays: number;
  reminderTitle: string;
}

export async function POST(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const formData = await req.formData();
    const memberId = String(formData.get("memberId") || "");
    const file = formData.get("file");
    const textInput = String(formData.get("text") || "").trim();
    const member = getMemberById(session.familyId, memberId);
    if (!member) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const memberName = member.name;

    let recapText = textInput;
    if (!recapText && file instanceof Blob && file.size > 0 && hasSarvamKey()) {
      const filename = file instanceof File ? file.name : "recap.webm";
      const stt = await transcribeAudio(file, filename, "unknown", "codemix");
      recapText = stt.transcript;
    }

    if (!recapText) {
      recapText = `Caught up warmly with ${memberName} — schedule a friendly follow-up check-in.`;
    }

    let parsed: RecapJson = {
      nextHeadline: `Follow up with ${memberName} on your last chat`,
      nextStarterEn: `Last time you mentioned: "${recapText.slice(0, 65)}" — how did that go?`,
      followUpDays: 3,
      reminderTitle: `Follow up with ${memberName}: ${recapText.slice(0, 60)}`,
    };

    if (hasSarvamKey()) {
      try {
        const sys = `You extract a warm follow-up plan from a short post-call recap in an Indian family app ("Kaapi & Call").
Respond with STRICT JSON ONLY:
{
  "nextHeadline": "short headline for next call (max 9 words)",
  "nextStarterEn": "1 affectionate follow-up question referencing what happened",
  "followUpDays": integer between 1 and 7,
  "reminderTitle": "short reminder title (max 10 words)"
}`;
        const usr = `Person called: ${memberName}\nRecap spoken/typed after hanging up: "${recapText}"`;
        const out = await chatCompletionJson<RecapJson>(sys, usr, 0.4);
        if (out.nextStarterEn && out.reminderTitle) parsed = out;
      } catch {
        // keep clean fallback
      }
    }

    let starterHi = parsed.nextStarterEn;
    let starterKn = parsed.nextStarterEn;
    if (hasSarvamKey()) {
      [starterHi, starterKn] = await Promise.all([
        translateText(parsed.nextStarterEn, "en-IN", "hi-IN").catch(() => parsed.nextStarterEn),
        translateText(parsed.nextStarterEn, "en-IN", "kn-IN").catch(() => parsed.nextStarterEn),
      ]);
    }

    attachRecapFollowup(session.familyId, {
      memberId,
      recapText,
      nextHeadline: parsed.nextHeadline,
      nextStarterEn: parsed.nextStarterEn,
      nextStarterHi: starterHi,
      nextStarterKn: starterKn,
      followUpDays: parsed.followUpDays || 3,
      reminderTitle: parsed.reminderTitle,
    });

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      mode: hasSarvamKey() ? "live" : "demo",
      recapText,
      reminderTitle: parsed.reminderTitle,
      followUpDays: parsed.followUpDays || 3,
      members: state.members,
      nudges: state.nudges,
      reminders: state.reminders,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not save recap";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
