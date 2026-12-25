import { NextRequest, NextResponse } from "next/server";
import { attachMemoryStoryRecord, getFullState, hasMemory } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { hasSarvamKey, transcribeAudio, translateText } from "@/lib/sarvam";
import { saveUploadedMedia } from "@/lib/storage";
import { requireFeature } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

export async function POST(req: NextRequest) {
  const session = requireFeature(req, "memories", "change");
  if (session instanceof NextResponse) return session;
  try {
    const formData = await req.formData();
    const memoryId = String(formData.get("memoryId") || "").trim();
    const file = formData.get("file");
    const language = (String(formData.get("language") || "unknown") as SupportedLang | "unknown");
    const demoText = String(formData.get("demoText") || "").trim();

    if (!hasMemory(session.familyId, memoryId)) {
      return NextResponse.json({ error: "Memory not found" }, { status: 404 });
    }

    let savedStoryAudioUrl: string | undefined;
    if (file instanceof Blob && file.size > 0) {
      const filename = file instanceof File ? file.name : "story.webm";
      const saved = await saveUploadedMedia("stories", file, filename);
      savedStoryAudioUrl = saved.url;
    }

    if (!hasSarvamKey()) {
      const langResolved: SupportedLang = language === "unknown" ? "kn-IN" : language;
      const sample =
        demoText ||
        (langResolved === "hi-IN"
          ? "उस दिन सब लोग छत पर बैठकर गर्म मूंगफली खा रहे थे और पुरानी बातें याद कर रहे थे।"
          : langResolved === "kn-IN"
            ? "ಆ ದಿನ ಮನೆಯವರೆಲ್ಲರೂ ಸೇರಿ ನಕ್ಕು ಮಾತಾಡಿದ್ದು ಇವತ್ತಿಗೂ ಚೆನ್ನಾಗಿ ನೆನಪಿದೆ!"
            : "We laughed the whole evening on the verandah until the streetlights came on.");

      const storyTranslations: Partial<Record<SupportedLang, string>> = {
        "en-IN":
          "We all sat together laughing until the streetlights came on — I still remember that evening vividly.",
        "hi-IN":
          "हम सब मिलकर शाम को बत्तियाँ जलने तक हँसते-बतियाते रहे — वो शाम आज भी साफ़ याद है।",
        "kn-IN":
          "ಆ ದಿನ ಬೀದಿ ದೀಪ ಹಚ್ಚುವವರೆಗೂ ಎಲ್ಲರೂ ಸೇರಿ ನಕ್ಕು ಮಾತಾಡಿದ್ದು ಇವತ್ತಿಗೂ ಚೆನ್ನಾಗಿ ನೆನಪಿದೆ!",
      };

      attachMemoryStoryRecord(session.familyId, memoryId, {
        storyLanguage: langResolved,
        storyTranscript: sample,
        storyTranslations,
        storyAudioUrl: savedStoryAudioUrl,
        sourceMode: "demo",
      });

      const state = getFullState(session.familyId, session.memberId);
      return NextResponse.json({
        mode: "demo",
        storyLanguage: langResolved,
        storyTranscript: sample,
        storyTranslations,
        storyAudioUrl: savedStoryAudioUrl,
        memories: state.memories,
        stats: state.stats,
      });
    }

    let transcript = demoText;
    let detectedLang: SupportedLang = language === "unknown" ? "en-IN" : language;

    if (file instanceof Blob && file.size > 0) {
      const filename = file instanceof File ? file.name : "story.webm";
      const stt = await transcribeAudio(file, filename, language, "codemix");
      transcript = stt.transcript || demoText;
      if (isSupportedLang(stt.languageCode)) {
        detectedLang = stt.languageCode;
      }
    }

    if (!transcript) {
      return NextResponse.json({ error: "No speech detected in recording." }, { status: 400 });
    }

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
      storyAudioUrl: savedStoryAudioUrl,
      sourceMode: "live",
    });

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      mode: "live",
      storyLanguage: detectedLang,
      storyTranscript: transcript,
      storyTranslations,
      storyAudioUrl: savedStoryAudioUrl,
      memories: state.memories,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save voice story";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
