import { NextResponse } from "next/server";
import { hasSarvamKey } from "@/lib/sarvam";

export async function GET() {
  const configured = hasSarvamKey();
  return NextResponse.json({
    mode: configured ? "live" : "demo",
    configured,
    models: {
      stt: process.env.SARVAM_STT_MODEL || "saaras:v4",
      tts: process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash",
      chat: process.env.SARVAM_CHAT_MODEL || "sarvam-105b",
      translate: process.env.SARVAM_TRANSLATE_MODEL || "mayura:v1",
      docAi: "sarvam-vision (doc-ai/v1)",
    },
  });
}
