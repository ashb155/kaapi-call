import { NextResponse } from "next/server";
import { isSupportedLang } from "@/lib/languages";
import { overBudget } from "@/lib/sample-budget";
import { hasSarvamKey, translateText } from "@/lib/sarvam";
import { privateRoute } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });

/** Gives a translation or an error, never the original words as if they were translated. */
export const POST = privateRoute({ body: "json" }, async ({ session, body }) => {
  const { text, sourceLang = "auto", targetLang = "en-IN" } = body;
  if (typeof text !== "string" || !text.trim()) return refuse(400, "There is nothing to translate.");
  if (text.length > 10_000) return refuse(413, "This is too long to translate."); // over 10 minutes of speech, as in api/tts
  if (typeof sourceLang !== "string" || typeof targetLang !== "string" || !isSupportedLang(targetLang)) {
    return refuse(400, "We can't translate into that language.");
  }
  if (sourceLang === targetLang) return NextResponse.json({ translatedText: text });
  if (!hasSarvamKey()) return refuse(503, "Translation isn't set up yet.");
  const over = overBudget(session, "characters", { words: text });
  if (over) return over;

  const translatedText = await translateText(text, sourceLang as SupportedLang | "auto", targetLang).catch(() => "");
  if (!translatedText || translatedText === text.trim()) {
    return refuse(502, "We couldn't translate this. Please try again.");
  }
  return NextResponse.json({ translatedText });
});
