import { NextRequest, NextResponse } from "next/server";
import { hasSarvamKey, translateText } from "@/lib/sarvam";
import { requireSession } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export async function POST(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  try {
    const { text, sourceLang = "auto", targetLang = "en-IN" } = (await req.json()) as {
      text?: string;
      sourceLang?: SupportedLang | "auto";
      targetLang?: SupportedLang;
    };

    if (!text?.trim()) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 });
    }

    if (!hasSarvamKey()) {
      return NextResponse.json({ mode: "demo", translatedText: text });
    }

    const translatedText = await translateText(text, sourceLang, targetLang);
    return NextResponse.json({ mode: "live", translatedText });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Translation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
