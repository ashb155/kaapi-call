import { NextRequest, NextResponse } from "next/server";
import { getCachedTtsUrl, getMemberById, setCachedTtsUrl } from "@/lib/db";
import { hasSarvamKey, synthesizeSpeech } from "@/lib/sarvam";
import { hashTtsKey, saveCachedTtsWav } from "@/lib/storage";
import { requireSession } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export async function POST(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const {
      text,
      language = "en-IN",
      pace = 0.96,
      gender,
      memberId,
    } = (await req.json()) as {
      text?: string;
      language?: SupportedLang;
      pace?: number;
      gender?: "female" | "male";
      memberId?: string;
    };

    const trimmed = text?.trim() || "";
    if (!trimmed) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 });
    }

    // Resolve voice gender from explicit param or member profile in SQLite
    const member = memberId ? getMemberById(session.familyId, memberId) : null;
    if (memberId && !member) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const resolvedGender: "female" | "male" =
      gender === "male" || gender === "female"
        ? gender
        : member?.voiceGender || "female";

    // Cache key includes gender so male & female WAVs never collide
    const hash = hashTtsKey(session.familyId, trimmed, language, pace, resolvedGender);
    const cachedUrl = getCachedTtsUrl(session.familyId, hash);
    if (cachedUrl) {
      return NextResponse.json({
        mode: hasSarvamKey() ? "live" : "demo",
        cached: true,
        gender: resolvedGender,
        audioUrl: cachedUrl,
      });
    }

    if (!hasSarvamKey()) {
      return NextResponse.json({
        mode: "demo",
        cached: false,
        gender: resolvedGender,
        audioUrl: null,
        message: "Demo Mode — add SARVAM_API_KEY in .env.local for cached Bulbul voices.",
      });
    }

    const base64Wav = await synthesizeSpeech(trimmed, language, pace, resolvedGender);
    const saved = saveCachedTtsWav(hash, base64Wav);
    setCachedTtsUrl(session.familyId, hash, language, trimmed, saved.url);

    return NextResponse.json({
      mode: "live",
      cached: false,
      gender: resolvedGender,
      audioUrl: saved.url,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "TTS failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
