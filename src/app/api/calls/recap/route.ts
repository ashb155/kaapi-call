import { NextRequest, NextResponse } from "next/server";
import { attachRecapFollowup, getFullState, getMemberById } from "@/lib/db";
import {
  chatCompletionJson,
  hasSarvamKey,
  transcribeAudio,
  translateText,
} from "@/lib/sarvam";
import type { SupportedLang } from "@/lib/types";

interface RecapJson {
  nextHeadline: string;
  nextStarterEn: string;
  followUpDays: number;
  reminderTitle: string;
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const memberId = String(formData.get("memberId") || "ajji");
    const file = formData.get("file");
    const textInput = String(formData.get("text") || "").trim();
    const member = getMemberById(memberId);
    const memberName = member?.name || "Family";

    let recapText = textInput;
    if (!recapText && file instanceof Blob && file.size > 0 && hasSarvamKey()) {
      const filename = file instanceof File ? file.name : "recap.webm";
      const stt = await transcribeAudio(file, filename, "unknown", "codemix");
      recapText = stt.transcript;
    }

    if (!recapText) {
      return NextResponse.json(
        { error: "Record a short recap or type what happened first." },
        { status: 400 }
      );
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

    attachRecapFollowup({
      memberId,
      recapText,
      nextHeadline: parsed.nextHeadline,
      nextStarterEn: parsed.nextStarterEn,
      nextStarterHi: starterHi,
      nextStarterKn: starterKn,
      followUpDays: parsed.followUpDays || 3,
      reminderTitle: parsed.reminderTitle,
    });

    const state = getFullState();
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
