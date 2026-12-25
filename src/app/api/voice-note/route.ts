import { NextRequest, NextResponse } from "next/server";
import { getFullState, getMemberById, saveVoiceNoteAndNudge } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import {
  chatCompletionJson,
  hasSarvamKey,
  transcribeAudio,
  translateText,
} from "@/lib/sarvam";
import { saveUploadedMedia } from "@/lib/storage";
import type { CallNudge, MoodTag, SupportedLang, UrgencyLevel, VoiceNote } from "@/lib/types";

interface AnalysisPayload {
  englishSummary: string;
  mood: MoodTag;
  urgency: UrgencyLevel;
  nudgeHeadline: string;
  nudgeReason: string;
  bestWindow: string;
  startersEn: string[];
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const memberId = String(formData.get("memberId") || "ajji");
    const dbMember = getMemberById(memberId);
    const memberName = dbMember?.name || String(formData.get("memberName") || "Family Member");
    const relation = dbMember?.relation || String(formData.get("relation") || "Relative");
    const city = dbMember?.city || String(formData.get("city") || "India");
    const language = (String(formData.get("language") || "unknown") as SupportedLang | "unknown");
    const durationSec = Math.max(4, Number(formData.get("durationSec") || 15));
    const sourceLabel = String(formData.get("sourceLabel") || "mic") === "whatsapp" ? "whatsapp" : "mic";
    const demoText = String(formData.get("demoText") || "").trim();

    // Persist uploaded/recorded audio permanently on disk
    let savedAudioUrl: string | undefined;
    if (file instanceof Blob && file.size > 0) {
      const filename = file instanceof File ? file.name : "voice-note.webm";
      const saved = await saveUploadedMedia("notes", file, filename);
      savedAudioUrl = saved.url;
    }

    if (!hasSarvamKey()) {
      const langResolved: SupportedLang = language === "unknown" ? "en-IN" : language;
      const sampleTranscript =
        demoText ||
        (langResolved === "kn-IN"
          ? "ಇವತ್ತು ಸ್ವಲ್ಪ ಸುಸ್ತು ಆಗ್ತಿದೆ, ಆದರೆ ನಿನ್ನ ಧ್ವನಿ ಕೇಳಿ ಖುಷಿಯಾಗುತ್ತೆ. ಸಂಜೆ ಫ್ರೀ ಇದ್ದಾಗ ಕಾಲ್ ಮಾಡು."
          : langResolved === "hi-IN"
            ? "आज थोड़ी थकान लग रही है, पर तुमसे बात करके अच्छा लगेगा। शाम को 5 मिनट कॉल कर लेना।"
            : `Long week here in ${city}! Missing home-cooked food — call me tonight when you're free?`);

      const note: VoiceNote = {
        id: `note-${Date.now()}`,
        memberId,
        createdAt: new Date().toISOString(),
        durationSec,
        language: langResolved,
        originalTranscript: sampleTranscript,
        englishSummary: `${memberName} shared a quick voice update from ${city} and would love a short catch-up call.`,
        translations: {
          "en-IN": `${memberName} checked in from ${city}: feeling a little tired after a long week and hoping for a quick call tonight.`,
          "hi-IN": `${memberName} ने ${city} से छोटा सा वॉइस नोट भेजा है: थोड़ी थकान है, आज शाम 5 मिनट बात करके अच्छा लगेगा।`,
          "kn-IN": `${memberName} ${city} ನಿಂದ ವಾಯ್ಸ್ ನೋಟ್ ಕಳಿಸಿದ್ದಾರೆ: ಸ್ವಲ್ಪ ಸುಸ್ತಾಗಿದೆ, ಇವತ್ತು ಸಂಜೆ 5 ನಿಮಿಷ ಕಾಲ್ ಮಾಡಿ ಮಾತಾಡಿ.`,
        },
        mood: "warm",
        urgency: "today",
        sourceLabel,
        audioUrl: savedAudioUrl,
        sourceMode: "demo",
      };

      const nudge: CallNudge = {
        id: `nudge-${Date.now()}`,
        memberId,
        urgency: "today",
        headline: `${memberName} dropped a new note — worth a 5-min call`,
        reason: `New ${sourceLabel === "whatsapp" ? "WhatsApp" : "voice"} update saved from ${city}.`,
        bestWindow: "Today · 7:30 PM (after evening tea)",
        linkedNoteId: note.id,
        starters: {
          "en-IN": [
            `Just heard your voice note from ${city} — how is your week really going?`,
            "Got 5 minutes? Let's skip the 'had food?' script and actually catch up.",
          ],
          "hi-IN": [
            `${city} से आपका वॉइस नोट सुना — सच बताओ, ये हफ़्ता कैसा जा रहा है?`,
            "5 मिनट हैं क्या? बस आवाज़ सुनने का मन किया।",
          ],
          "kn-IN": [
            `${city} ನಿಂದ ನಿಮ್ಮ ವಾಯ್ಸ್ ನೋಟ್ ಕೇಳಿದೆ — ಈ ವಾರ ಹೇಗಿತ್ತು ನಿಜ ಹೇಳಿ?`,
            "5 ನಿಮಿಷ ಫ್ರೀ ಇದ್ದೀರಾ? ಸುಮ್ಮನೆ ಮಾತಾಡೋಣ ಅನ್ನಿಸ್ತು.",
          ],
        },
        sourceMode: "demo",
      };

      saveVoiceNoteAndNudge(note, nudge);
      const state = getFullState();
      return NextResponse.json({
        mode: "demo",
        note,
        nudge,
        notes: state.notes,
        nudges: state.nudges,
        stats: state.stats,
      });
    }

    let transcript = demoText;
    let detectedLang: SupportedLang = language === "unknown" ? "en-IN" : language;

    if (file instanceof Blob && file.size > 0) {
      const filename = file instanceof File ? file.name : "voice-note.webm";
      const stt = await transcribeAudio(file, filename, language, "codemix");
      transcript = stt.transcript || demoText;
      if (isSupportedLang(stt.languageCode)) {
        detectedLang = stt.languageCode;
      }
    }

    if (!transcript) {
      return NextResponse.json(
        { error: "Could not transcribe audio. Try speaking a bit louder." },
        { status: 400 }
      );
    }

    const systemPrompt = `You are the warm, empathetic producer of "Kaapi & Call", a private Indian family radio and Call Radar app.
Analyze a family member's voice note and respond with STRICT JSON ONLY (no markdown, no explanation):
{
  "englishSummary": "1 concise warm sentence summarizing what they shared",
  "mood": "warm" | "tired" | "celebrating" | "worried" | "nostalgic",
  "urgency": "today" | "soon" | "calm",
  "nudgeHeadline": "short affectionate reason to call (max 10 words)",
  "nudgeReason": "1 brief sentence explaining why a call helps right now",
  "bestWindow": "e.g. Today · 7:00 PM (after evening walk)",
  "startersEn": ["natural non-awkward conversation starter 1", "natural starter 2"]
}`;

    const userPrompt = `Family member: ${memberName} (${relation}, ${city})
Language spoken: ${detectedLang}
Voice note transcript: "${transcript}"`;

    let analysis: AnalysisPayload;
    try {
      analysis = await chatCompletionJson<AnalysisPayload>(systemPrompt, userPrompt, 0.4);
    } catch {
      analysis = {
        englishSummary: `${memberName} shared a quick voice update from ${city}.`,
        mood: "warm",
        urgency: "soon",
        nudgeHeadline: `Check in with ${memberName} from ${city}`,
        nudgeReason: "A fresh voice note just landed on Kaapi & Call.",
        bestWindow: "Today · 7:30 PM",
        startersEn: [
          `Just heard your voice note from ${city} — how are you doing today?`,
          "What was the best small moment of your week?",
        ],
      };
    }

    const targetLangs: SupportedLang[] = ["en-IN", "hi-IN", "kn-IN"];
    const translations: Partial<Record<SupportedLang, string>> = {};
    const starterTranslations: Partial<Record<SupportedLang, string[]>> & {
      "en-IN": string[];
      "hi-IN": string[];
      "kn-IN": string[];
    } = {
      "en-IN": analysis.startersEn?.slice(0, 2) || [],
      "hi-IN": [],
      "kn-IN": [],
    };

    await Promise.all([
      ...targetLangs.map(async (target) => {
        try {
          translations[target] =
            target === detectedLang
              ? transcript
              : await translateText(transcript, detectedLang, target);
        } catch {
          translations[target] = target === "en-IN" ? analysis.englishSummary : transcript;
        }
      }),
      ...(["hi-IN", "kn-IN"] as SupportedLang[]).map(async (target) => {
        const mapped = await Promise.all(
          (analysis.startersEn?.slice(0, 2) || []).map(async (s) => {
            try {
              return await translateText(s, "en-IN", target);
            } catch {
              return s;
            }
          })
        );
        starterTranslations[target] = mapped;
      }),
    ]);

    const note: VoiceNote = {
      id: `note-${Date.now()}`,
      memberId,
      createdAt: new Date().toISOString(),
      durationSec,
      language: detectedLang,
      originalTranscript: transcript,
      englishSummary: analysis.englishSummary,
      translations,
      mood: analysis.mood || "warm",
      urgency: analysis.urgency || "soon",
      sourceLabel,
      audioUrl: savedAudioUrl,
      sourceMode: "live",
    };

    const nudge: CallNudge = {
      id: `nudge-${Date.now()}`,
      memberId,
      urgency: analysis.urgency || "soon",
      headline: analysis.nudgeHeadline,
      reason: analysis.nudgeReason,
      bestWindow: analysis.bestWindow || "Today · 7:30 PM",
      linkedNoteId: note.id,
      starters: starterTranslations,
      sourceMode: "live",
    };

    saveVoiceNoteAndNudge(note, nudge);
    const state = getFullState();
    return NextResponse.json({
      mode: "live",
      note,
      nudge,
      notes: state.notes,
      nudges: state.nudges,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to process voice note";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
