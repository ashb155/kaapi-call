import { NextResponse } from "next/server";
import { attachMemoryStoryRecord, getFullState, hasMemory } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { hasSarvamKey, transcribeAudio, translateText } from "@/lib/sarvam";
import { saveUploadedMedia } from "@/lib/storage";
import { privateRoute } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export const POST = privateRoute({ feature: ["memories", "change"], body: "form" }, async ({ session, body: formData }) => {
  try {
    const memoryId = String(formData.get("memoryId") || "").trim();
    const file = formData.get("file");
    const language = (String(formData.get("language") || "unknown") as SupportedLang | "unknown");

    if (!hasMemory(session.familyId, memoryId)) {
      return NextResponse.json({ error: "Memory not found" }, { status: 404 });
    }

    // A story is only ever what somebody said
    if (!(file instanceof Blob) || file.size === 0) {
      return NextResponse.json({ error: "There was no recording. Nothing was saved." }, { status: 400 });
    }
    if (!hasSarvamKey()) {
      return NextResponse.json({ error: "We can't read recordings right now. Nothing was saved." }, { status: 503 });
    }

    const filename = file instanceof File ? file.name : "story.webm";
    const { url: storyAudioUrl } = await saveUploadedMedia("stories", file, filename);
    const stt = await transcribeAudio(file, filename, language, "codemix");
    const transcript = stt.transcript;
    if (!transcript) {
      return NextResponse.json({ error: "We couldn't hear any words. Please record it again." }, { status: 400 });
    }
    const detectedLang: SupportedLang = isSupportedLang(stt.languageCode)
      ? stt.languageCode
      : language === "unknown" ? "en-IN" : language;

    const targets: SupportedLang[] = ["en-IN", "hi-IN", "kn-IN"];
    const storyTranslations: Partial<Record<SupportedLang, string>> = {};
    await Promise.all(
      targets.map(async (target) => {
        try {
          storyTranslations[target] =
            target === detectedLang
              ? transcript
              : await translateText(transcript, detectedLang, target);
        } catch {
          storyTranslations[target] = transcript;
        }
      })
    );

    attachMemoryStoryRecord(session.familyId, memoryId, {
      storyLanguage: detectedLang,
      storyTranscript: transcript,
      storyTranslations,
      storyAudioUrl,
      sourceMode: "live",
    });

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      mode: "live",
      storyLanguage: detectedLang,
      storyTranscript: transcript,
      storyTranslations,
      storyAudioUrl,
      memories: state.memories,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save voice story";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
