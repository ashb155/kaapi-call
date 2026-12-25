import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getFullState, getMemberById, insertMemoryRecord } from "@/lib/db";
import {
  chatCompletionJson,
  hasSarvamKey,
  parseDocumentWithVision,
  translateText,
} from "@/lib/sarvam";
import { saveUploadedMedia } from "@/lib/storage";
import { requireFeature } from "@/lib/session";
import type { MemoryItem, SupportedLang } from "@/lib/types";

interface PromptResult {
  promptEn: string;
}

export async function POST(req: NextRequest) {
  const session = requireFeature(req, "memories", "change");
  if (session instanceof NextResponse) return session;
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const title = String(formData.get("title") || "Untitled Family Memory").trim();
    const yearLabel = String(formData.get("yearLabel") || "Old Photo").trim();
    const placeLabel = String(formData.get("placeLabel") || "Family Archive").trim();
    const memberId = String(formData.get("memberId") || "");
    const dbMember = getMemberById(session.familyId, memberId);
    if (!dbMember) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const memberName = dbMember.name.split(" ")[0];
    const language = (String(formData.get("language") || dbMember.preferredLang) as SupportedLang);
    const hasImageTextHint = String(formData.get("hasTextHint") || "true") === "true";

    let savedImageUrl: string | undefined;
    if (file instanceof Blob && file.size > 0) {
      const filename = file instanceof File ? file.name : "memory.jpg";
      const saved = await saveUploadedMedia("memories", file, filename);
      savedImageUrl = saved.url;
    }

    if (!hasSarvamKey()) {
      const memory: MemoryItem = {
        id: crypto.randomUUID(),
        title,
        yearLabel,
        placeLabel,
        memberId,
        imageUrl: savedImageUrl,
        extractedText: "",
        docAiStatus: "demo",
        interviewPrompt: {
          "en-IN": `${memberName}, what's the one tiny detail you remember from "${title}" that nobody else knows?`,
          "hi-IN": `${memberName}, "${title}" से जुड़ी कोई ऐसी प्यारी बात बताइए जो घर में बाकी किसी को नहीं पता?`,
          "kn-IN": `${memberName}, "${title}" ಬಗ್ಗೆ ಮನೆಯಲ್ಲಿ ಬೇರೆ ಯಾರಿಗೂ ಗೊತ್ತಿಲ್ಲದ ಒಂದು ಸಿಹಿ ನೆನಪು ಹೇಳಿ!`,
        },
        createdAt: new Date().toISOString(),
        sourceMode: "demo",
      };
      insertMemoryRecord(session.familyId, memory);
      const state = getFullState(session.familyId, session.memberId);
      return NextResponse.json({
        mode: "demo",
        memory,
        memories: state.memories,
        stats: state.stats,
      });
    }

    let extractedText = "";
    let docAiStatus: MemoryItem["docAiStatus"] = "skipped";

    if (file instanceof Blob && file.size > 0 && hasImageTextHint) {
      try {
        const filename = file instanceof File ? file.name : "memory.jpg";
        const parsed = await parseDocumentWithVision(file, filename, language);
        extractedText = parsed.text;
        docAiStatus = parsed.status === "parsed" ? "parsed" : "no_text";
      } catch {
        docAiStatus = "no_text";
      }
    } else if (file instanceof Blob && !hasImageTextHint) {
      docAiStatus = "no_text";
    }

    let promptEn = `What is the favorite little story behind "${title}" (${yearLabel}, ${placeLabel}) that you want the younger generation to remember?`;

    try {
      const sys = `You are a gentle Indian family biographer for Kaapi & Call. Write ONE warm, specific interview question (max 22 words) to ask an elder about an uploaded family photo or letter. Return STRICT JSON ONLY: { "promptEn": "..." }`;
      const usr = `Memory title: ${title}\nYear: ${yearLabel}\nPlace: ${placeLabel}\nAsking: ${memberName}\nText read by Sarvam Vision OCR (may be empty if plain photo): "${extractedText}"`;
      const out = await chatCompletionJson<PromptResult>(sys, usr, 0.55);
      if (out.promptEn) promptEn = out.promptEn;
    } catch {
      // keep default warm question
    }

    const [promptHi, promptKn] = await Promise.all([
      translateText(promptEn, "en-IN", "hi-IN").catch(() => promptEn),
      translateText(promptEn, "en-IN", "kn-IN").catch(() => promptEn),
    ]);

    const memory: MemoryItem = {
      id: crypto.randomUUID(),
      title,
      yearLabel,
      placeLabel,
      memberId,
      imageUrl: savedImageUrl,
      extractedText: extractedText || undefined,
      docAiStatus,
      interviewPrompt: {
        "en-IN": promptEn,
        "hi-IN": promptHi,
        "kn-IN": promptKn,
      },
      createdAt: new Date().toISOString(),
      sourceMode: "live",
    };

    insertMemoryRecord(session.familyId, memory);
    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      mode: "live",
      memory,
      memories: state.memories,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save memory";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
