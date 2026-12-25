import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  getCachedTtsUrl,
  getFullState,
  saveEpisodeRecord,
  setCachedTtsUrl,
} from "@/lib/db";
import { LANGUAGES } from "@/lib/languages";
import {
  chatCompletionJson,
  firstVoice,
  hasSarvamKey,
  synthesizeSpeechDetailed,
  translateText,
} from "@/lib/sarvam";
import { hashTtsKey, saveCachedTtsWav } from "@/lib/storage";
import { privateRoute } from "@/lib/session";
import type { EpisodeSegment, SupportedLang, VoiceNote, WeeklyEpisode } from "@/lib/types";

interface EpisodeScriptJson {
  title: string;
  subtitle: string;
  segments: Array<{
    speakerLabel: string;
    role: "host" | "update" | "call_radar" | "memory" | "outro";
    text: string;
    englishCaption: string;
  }>;
}

export const POST = privateRoute({ feature: ["radio", "change"], body: "json" }, async ({ session, body: sent }) => {
  try {
    const body = sent as {
      language?: SupportedLang;
      synthesizeAudio?: boolean;
    };

    const dbState = getFullState(session.familyId, session.memberId);
    const language: SupportedLang = body.language || "en-IN";
    const meta = LANGUAGES[language];
    const membersMap = new Map(dbState.members.map((m) => [m.id, m]));
    // A note's words in the show's language, or "" when there is no real translation
    const wordsOf = (n: VoiceNote) =>
      n.language === language
        ? n.originalTranscript
        : n.translations[language] || (language === "en-IN" ? n.englishSummary : "");
    // Only as many as get read out, so the counts below are true
    const notes = dbState.notes
      .filter((n) => n.status === "ready" && (hasSarvamKey() ? n.englishSummary || n.originalTranscript : wordsOf(n)))
      .slice(0, hasSarvamKey() ? 5 : 3);
    if (notes.length === 0) {
      return NextResponse.json(
        { error: "There are no notes to read out yet. Send one first." },
        { status: 400 }
      );
    }
    const picks = dbState.radar
      .filter((card) => card.group !== "good" && !card.listening)
      .slice(0, 2)
      .map((card) => ({ name: membersMap.get(card.memberId)?.name || "Family", quote: card.quote }));
    const memories = dbState.memories;

    if (!hasSarvamKey()) {
      const langMeta = LANGUAGES[language];
      const demoTitle =
        language === "hi-IN"
          ? "मैसूर की बारिश और मुंबई की चाय"
          : language === "kn-IN"
            ? "ಮೈಸೂರಿನ ಮಳೆ ಮತ್ತು ಮುಂಬೈ ಚಾಯ್"
            : language === "en-IN"
              ? "Rain in Mysuru, Chai in Mumbai"
              : `${langMeta.nativeLabel} · Sunday Edition`;

      const demoSubtitle =
        language === "hi-IN"
          ? `${notes.length} पारिवारिक संदेश · हिन्दी संस्करण`
          : language === "kn-IN"
            ? `${notes.length} ಕುಟುಂಬದ ವಾಯ್ಸ್ ನೋಟ್‌ಗಳು · ಕನ್ನಡ ಆವೃತ್ತಿ`
            : `${notes.length} family updates · ${langMeta.label}`;

      const demoSegments: EpisodeSegment[] = [
        {
          id: crypto.randomUUID(),
          speakerLabel: `Kaapi & Call · ${meta.hostName}`,
          role: "host",
          text:
            language === "hi-IN"
              ? `सुप्रभात परिवार! कापी एंड कॉल के साप्ताहिक रविवार संस्करण में आपका स्वागत है। इस हफ़्ते ${notes.length} प्यारे संदेश आए हैं — चाय या कॉफ़ी लेकर आराम से सुनिए।`
              : language === "kn-IN"
                ? `ಶುಭೋದಯ ಕುಟುಂಬದವರೇ! ಕಾಫಿ & ಕಾಲ್‌ನ ಈ ವಾರದ ಭಾನುವಾರದ ಆವೃತ್ತಿಗೆ ಸ್ವಾಗತ. ಈ ವಾರ ${notes.length} ಪ್ರೀತಿಯ ಸಂದೇಶಗಳು ಬಂದಿವೆ — ಕಾಫಿ ತಗೊಂಡು ಕೇಳಿ.`
                : `Good morning family! Welcome to this week's Sunday Edition of Kaapi & Call. We gathered ${notes.length} updates across your cities — grab your morning chai or kaapi and let's catch up.`,
          englishCaption: "Weekly Sunday intro — cozy catch-up across every city.",
          durationHintSec: 11,
        },
        ...notes.map((n) => {
          const m = membersMap.get(n.memberId);
          const localized = wordsOf(n);
          return {
            id: crypto.randomUUID(),
            speakerLabel: `${m?.name || "Family"} · ${m?.city || ""}`,
            role: "update" as const,
            memberId: n.memberId,
            text:
              language === "hi-IN"
                ? `${m?.name || "परिवार"} ने ${m?.city || ""} से कहा: ${localized}`
                : language === "kn-IN"
                  ? `${m?.name || "ಕುಟುಂಬ"} ${m?.city || ""} ನಿಂದ ಹೇಳಿದ್ದಾರೆ: ${localized}`
                  : `From ${m?.city || "home"}, ${m?.name || "family"} checked in: ${localized}`,
            englishCaption: n.englishSummary,
            durationHintSec: 12,
          };
        }),
        ...(picks.length > 0
          ? [
              {
                id: crypto.randomUUID(),
                speakerLabel: "Call Radar Highlight",
                role: "call_radar" as const,
                text:
                  language === "hi-IN"
                    ? `आज जिन्हें कॉल करने से दिन बन जाएगा: ${picks.map((p) => p.name).join(" और ")}। बस 5 मिनट बात कर लीजिए!`
                    : language === "kn-IN"
                      ? `ಇವತ್ತು ಪ್ರೀತಿಯಿಂದ ಕಾಲ್ ಮಾಡಬೇಕಾದವರು: ${picks.map((p) => p.name).join(" ಮತ್ತು ")}. ಕೇವಲ 5 ನಿಮಿಷ ಮಾತಾಡಿ!`
                      : `Today's Call Radar picks: ${picks.map((p) => p.name).join(" and ")}. Even five warm minutes makes the whole week brighter.`,
                englishCaption: "Who to call today, from Call Radar.",
                durationHintSec: 10,
              },
            ]
          : []),
      ];

      const episode: WeeklyEpisode = {
        id: crypto.randomUUID(),
        editionLabel: `Sunday Edition · #${dbState.episodes.length + 1}`,
        title: demoTitle,
        subtitle: demoSubtitle,
        dateLabel: "This Week",
        language,
        hostName: meta.hostName,
        segments: demoSegments,
        sourceMode: "demo",
        createdAt: new Date().toISOString(),
      };

      saveEpisodeRecord(session.familyId, episode);
      const updated = getFullState(session.familyId, session.memberId);
      return NextResponse.json({
        mode: "demo",
        episode,
        episodes: updated.episodes,
        stats: updated.stats,
      });
    }

    const digestLines = notes
      .map((n) => {
        const m = membersMap.get(n.memberId);
        return `- ${m?.name || "Family"} (${m?.relation || ""}, ${m?.city || ""}, spoke ${n.language}, mood=${n.mood || "unknown"}): ${n.englishSummary || n.originalTranscript}`;
      })
      .join("\n");

    const pickLines = picks.map((p) => `- ${p.name}${p.quote ? `, who said: "${p.quote}"` : ""}`).join("\n");

    const topMemory = memories[0];
    const memoryLine = topMemory
      ? `"${topMemory.title}" (${topMemory.yearLabel}, ${topMemory.placeLabel})`
      : "a treasured family photo waiting for a story";

    const systemPrompt = `You are ${meta.hostName}, the affectionate, witty radio host of "Kaapi & Call", a weekly Sunday morning radio show for a close Indian family.
Write a warm, crisp weekly episode script in ${meta.label} (${language}).
Keep it tight (5 segments total, each 2 short spoken sentences so TTS sounds crisp and saves credits).
Use natural spoken phrasing, zero emojis, zero markdown. Return STRICT JSON ONLY:
{
  "title": "poetic short episode title in ${meta.label}",
  "subtitle": "brief 5-8 word subtitle in ${meta.label}",
  "segments": [
    { "speakerLabel": "Kaapi & Call Host · ${meta.hostName}", "role": "host", "text": "...", "englishCaption": "1-line English caption" },
    { "speakerLabel": "Family Updates", "role": "update", "text": "...", "englishCaption": "..." },
    { "speakerLabel": "More From the Week", "role": "update", "text": "...", "englishCaption": "..." },
    { "speakerLabel": "Call Radar", "role": "call_radar", "text": "...", "englishCaption": "..." },
    { "speakerLabel": "Memory of the Week", "role": "memory", "text": "...", "englishCaption": "..." }
  ]
}`;

    const userPrompt = `Weekly family notes:\n${digestLines}\n\nToday's Call Radar:\n${pickLines}\n\nMemory Wall highlight:\n${memoryLine}`;
    const script = await chatCompletionJson<EpisodeScriptJson>(systemPrompt, userPrompt, 0.65);

    const voice = firstVoice(language, "female");
    const segmentsWithAudio: EpisodeSegment[] = await Promise.all(
      (script.segments || []).slice(0, 5).map(async (seg) => {
        let finalText = seg.text;
        if (language !== "en-IN" && /^[A-Za-z0-9\s.,!?'"’\-:;()]+$/.test(finalText)) {
          // If this fails there is no show, rather than one part in the wrong language
          finalText = await translateText(finalText, "en-IN", language);
        }

        let audioUrl: string | undefined;
        if (body.synthesizeAudio !== false) {
          const hash = hashTtsKey(session.familyId, finalText, language, 0.96, voice);
          const existing = getCachedTtsUrl(session.familyId, hash);
          if (existing) {
            audioUrl = existing;
          } else {
            try {
              const spoken = await synthesizeSpeechDetailed(finalText, language, 0.96);
              // The backup voice is never saved. That part is read out when the show is played.
              if (spoken.model === voice.model && spoken.speaker === voice.speaker) {
                audioUrl = saveCachedTtsWav(hash, spoken.audio).url;
                setCachedTtsUrl(session.familyId, hash, language, finalText, audioUrl);
              }
            } catch {
              audioUrl = undefined;
            }
          }
        }

        return {
          id: crypto.randomUUID(),
          speakerLabel: seg.speakerLabel || meta.hostName,
          role: seg.role || "host",
          text: finalText,
          englishCaption: seg.englishCaption || seg.text.slice(0, 90),
          durationHintSec: Math.max(7, Math.round(finalText.split(/\s+/).length / 2.2)),
          audioUrl,
        };
      })
    );

    const episode: WeeklyEpisode = {
      id: crypto.randomUUID(),
      editionLabel: `Sunday Edition · #${dbState.episodes.length + 1}`,
      title: script.title || "This Week on Kaapi & Call",
      subtitle: script.subtitle || `${notes.length} voices · ${meta.nativeLabel}`,
      dateLabel: "This Week",
      language,
      hostName: meta.hostName,
      segments: segmentsWithAudio,
      sourceMode: "live",
      createdAt: new Date().toISOString(),
    };

    saveEpisodeRecord(session.familyId, episode);
    const updated = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      mode: "live",
      episode,
      episodes: updated.episodes,
      stats: updated.stats,
    });
  } catch (err) {
    console.error("Failed to generate weekly episode:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "We couldn't make the show. Please try again." }, { status: 500 });
  }
});
