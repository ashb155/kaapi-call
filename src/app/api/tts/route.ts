import { NextRequest, NextResponse } from "next/server";
import { getCachedTtsUrl, setCachedTtsUrl } from "@/lib/db";
import { hasSarvamKey, synthesizeSpeech } from "@/lib/sarvam";
import { hashTtsKey, saveCachedTtsWav } from "@/lib/storage";
import type { SupportedLang } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const { text, language = "en-IN", pace = 0.96 } = (await req.json()) as {
      text?: string;
      language?: SupportedLang;
      pace?: number;
    };

    const trimmed = text?.trim() || "";
    if (!trimmed) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 });
    }

    // Check persistent SQLite + disk WAV cache first (0 Sarvam credits!)
    const hash = hashTtsKey(trimmed, language, pace);
    const cachedUrl = getCachedTtsUrl(hash);
    if (cachedUrl) {
      return NextResponse.json({
        mode: hasSarvamKey() ? "live" : "demo",
        cached: true,
        audioUrl: cachedUrl,
      });
    }

    if (!hasSarvamKey()) {
      return NextResponse.json({
        mode: "demo",
        cached: false,
        audioUrl: null,
        message: "Demo Mode — add SARVAM_API_KEY in .env.local for cached Bulbul voices.",
      });
    }

    const base64Wav = await synthesizeSpeech(trimmed, language, pace);
    const saved = saveCachedTtsWav(hash, base64Wav);
    setCachedTtsUrl(hash, language, trimmed, saved.url);

    return NextResponse.json({
      mode: "live",
      cached: false,
      audioUrl: saved.url,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "TTS failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
