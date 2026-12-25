import { NextResponse } from "next/server";
import { hasSarvamKey, translateText } from "@/lib/sarvam";
import { privateRoute } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export const POST = privateRoute({ body: "json" }, async ({ body }) => {
  try {
    const { text, sourceLang = "auto", targetLang = "en-IN" } = body as {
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
});
