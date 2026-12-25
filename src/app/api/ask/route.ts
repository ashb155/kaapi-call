import { NextRequest, NextResponse } from "next/server";
import { getFullState } from "@/lib/db";
import { isSupportedLang, LANGUAGES } from "@/lib/languages";
import {
  chatCompletionJson,
  hasSarvamKey,
  transcribeAudio,
  translateText,
} from "@/lib/sarvam";
import { requireFeature } from "@/lib/session";
import type { SupportedLang } from "@/lib/types";

interface AskResultJson {
  answer: string;
  sources: Array<{
    type: "note" | "memory" | "recap" | "reminder" | "member";
    label: string;
    snippet: string;
  }>;
}

export async function POST(req: NextRequest) {
  const session = requireFeature(req, "ask", "change");
  if (session instanceof NextResponse) return session;
  try {
    const contentType = req.headers.get("content-type") || "";
    let question = "";
    let language: SupportedLang = "en-IN";

    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      question = String(fd.get("question") || "").trim();
      const langParam = String(fd.get("language") || "en-IN");
      if (isSupportedLang(langParam)) {
        language = langParam;
      }
      const file = fd.get("file");
      if (!question && file instanceof Blob && file.size > 0 && hasSarvamKey()) {
        const filename = file instanceof File ? file.name : "ask.webm";
        const stt = await transcribeAudio(file, filename, "unknown", "codemix");
        question = stt.transcript;
      }
    } else {
      const body = (await req.json()) as { question?: string; language?: SupportedLang };
      question = body.question?.trim() || "";
      if (body.language) language = body.language;
    }

    if (!question) {
      return NextResponse.json({ error: "Ask a question about your family!" }, { status: 400 });
    }

    const state = getFullState(session.familyId, session.memberId);
    const memberMap = new Map(state.members.map((m) => [m.id, m]));

    // Build rich grounded context from live SQLite tables
    const contextLines: string[] = [];
    for (const m of state.members) {
      contextLines.push(
        `[MEMBER] ${m.name} (${m.relation}, ${m.city}, last called ${m.lastCalledDaysAgo} days ago, prefers ${m.preferredLang}): ${m.bio}`
      );
    }
    for (const n of state.notes.filter((n) => n.status === "ready").slice(0, 15)) {
      const m = memberMap.get(n.memberId);
      contextLines.push(
        `[VOICE NOTE · ${m?.name || "Family"} · ${n.language}] ${n.englishSummary} | Original: ${n.originalTranscript.slice(0, 140)}`
      );
    }
    for (const c of state.callLogs.slice(0, 10)) {
      if (!c.note) continue;
      const m = memberMap.get(c.memberId);
      contextLines.push(`[CALL RECAP · ${m?.name || "Family"}] ${c.note}`);
    }
    for (const r of state.reminders.slice(0, 10)) {
      const m = memberMap.get(r.memberId);
      contextLines.push(
        `[REMINDER · ${m?.name || "Family"} · ${r.status}] ${r.title} (due ${r.dueAt})`
      );
    }
    for (const mem of state.memories.slice(0, 10)) {
      const m = memberMap.get(mem.memberId);
      contextLines.push(
        `[MEMORY · ${mem.title} (${mem.yearLabel}, ${mem.placeLabel}) · ${m?.name || "Family"}] OCR: "${(mem.extractedText || "").replace(/\n/g, " ")}" | Story: "${mem.storyTranslations?.["en-IN"] || mem.storyTranscript || "No story recorded yet"}"`
      );
    }

    if (!hasSarvamKey()) {
      const q = question.toLowerCase();
      const matched = contextLines
        .filter((l) => q.split(/\s+/).some((w) => w.length > 2 && l.toLowerCase().includes(w)))
        .slice(0, 2);

      return NextResponse.json({
        mode: "demo",
        question,
        answer: matched[0]
          ? `Here's what I found in your family archive: ${matched[0].replace(/^\[[^\]]+\]\s*/, "")}`
          : "I checked your notes, recaps, and Memory Wall — add SARVAM_API_KEY for full Sarvam 105B answers!",
        sources: matched.map((line) => ({
          type: line.includes("MEMORY") ? "memory" : line.includes("REMINDER") ? "reminder" : "note",
          label: line.match(/^\[([^\]]+)\]/)?.[1]?.split("·")[0]?.trim() || "Family Archive",
          snippet: line.replace(/^\[[^\]]+\]\s*/, "").slice(0, 95),
        })),
      });
    }

    const meta = LANGUAGES[language];
    const sys = `You are the warm family memory assistant inside "Kaapi & Call".
Answer the user's question strictly using the provided family archive (members, voice notes, call recaps, reminders, and Memory Wall photos/OCR/stories).
Write the answer in warm, natural ${meta.label} (${language}), max 2–3 concise sentences.
Return STRICT JSON ONLY:
{
  "answer": "warm grounded answer in ${meta.label}",
  "sources": [
    { "type": "note" | "memory" | "recap" | "reminder" | "member", "label": "short label e.g. Ajji · Mysuru Note", "snippet": "short quote/fact under 14 words" }
  ]
}`;

    const usr = `Question: "${question}"\n\nFamily Archive:\n${contextLines.join("\n")}`;
    const result = await chatCompletionJson<AskResultJson>(sys, usr, 0.35);

    let finalAnswer = result.answer || "";
    if (language !== "en-IN" && /^[A-Za-z0-9\s.,!?'"’\-:;()]+$/.test(finalAnswer)) {
      try {
        finalAnswer = await translateText(finalAnswer, "en-IN", language);
      } catch {
        // keep original
      }
    }

    return NextResponse.json({
      mode: "live",
      question,
      answer: finalAnswer,
      sources: (result.sources || []).slice(0, 3),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not search family archive";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
