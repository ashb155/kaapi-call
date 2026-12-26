import { NextRequest, NextResponse } from "next/server";
import { getCachedTtsUrl, getMemberById, setCachedTtsUrl } from "@/lib/db";
import { hasSarvamKey, resolveTtsVoice, synthesizeSpeechDetailed } from "@/lib/sarvam";
import { hashTtsKey, saveCachedTtsWav } from "@/lib/storage";
import type { SupportedLang } from "@/lib/types";

export async function POST(req: NextRequest) {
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

    const member = memberId ? getMemberById(memberId) : null;
    const resolvedGender: "female" | "male" =
      gender === "male" || gender === "female"
        ? gender
        : member?.voiceGender || "female";

    // Cache key includes model + speaker + gender so voice changes never serve stale clips
    const voice = resolveTtsVoice(language, resolvedGender);
    const primaryHash = hashTtsKey(
      trimmed,
      language,
      pace,
      resolvedGender,
      voice.model,
      voice.speaker
    );
    const cachedUrl = getCachedTtsUrl(primaryHash);
    if (cachedUrl) {
      return NextResponse.json({
        mode: hasSarvamKey() ? "live" : "demo",
        cached: true,
        gender: resolvedGender,
        model: voice.model,
        speaker: voice.speaker,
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

    const result = await synthesizeSpeechDetailed(trimmed, language, pace, resolvedGender);
    const actualHash = hashTtsKey(
      trimmed,
      language,
      pace,
      resolvedGender,
      result.model,
      result.speaker
    );
    const saved = saveCachedTtsWav(actualHash, result.audioBase64);
    setCachedTtsUrl(actualHash, language, trimmed, saved.url);

    return NextResponse.json({
      mode: "live",
      cached: false,
      gender: resolvedGender,
      model: result.model,
      speaker: result.speaker,
      audioUrl: saved.url,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "TTS failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
