import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  failVoiceNote,
  finishVoiceNote,
  getFullState,
  getMemberById,
  getVoiceNote,
  insertPendingNote,
  newNoteHeadline,
} from "./db";
import { isSupportedLang } from "./languages";
import { chatCompletionJson, hasSarvamKey, transcribeAudio, translateText } from "./sarvam";
import { resolveMediaUrl, saveUploadedMedia } from "./storage";
import type { CallNudge, MoodTag, SupportedLang, UrgencyLevel, VoiceNote } from "./types";

const MOODS: MoodTag[] = ["warm", "tired", "celebrating", "worried", "nostalgic"];
const URGENCIES: UrgencyLevel[] = ["today", "soon", "calm"];

const SYSTEM_PROMPT = `You are the warm, empathetic producer of "Kaapi & Call", a private Indian family radio and Call Radar app.
Analyze a family member's voice note and respond with STRICT JSON ONLY (no markdown, no explanation):
{
  "englishSummary": "1 concise warm sentence summarizing ONLY what the transcript actually says",
  "mood": "warm" | "tired" | "celebrating" | "worried" | "nostalgic",
  "urgency": "today" | "soon" | "calm",
  "nudgeHeadline": "short affectionate reason to call based strictly on the note (max 10 words)",
  "nudgeReason": "1 brief sentence grounded only in the transcript (never invent naps, tea, weather, events, or timing not mentioned)",
  "bestWindow": "timing implied by the note (e.g. 'Today · Right away' or 'This evening'), or empty string if no timing is mentioned",
  "startersEn": ["natural non-awkward conversation starter grounded in the note", "natural starter 2"]
}
Rules:
- NEVER invent details, routines, health issues, naps, tea, or plans that are not explicitly in the transcript.
- Use the sender's name/relation accurately and keep tone warm and simple.`;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * Saves a note to disk and to the database, and only then starts reading it.
 * `done` settles when the reading ends and never rejects.
 */
export async function receiveNote(input: {
  audio?: Blob;
  filename?: string;
  memberId: string;
  language: string;
  durationSec: number;
  typedText: string;
  sourceLabel: VoiceNote["sourceLabel"];
}): Promise<{ note: VoiceNote; done: Promise<void> }> {
  const note: VoiceNote = {
    id: crypto.randomUUID(),
    memberId: input.memberId,
    createdAt: new Date().toISOString(),
    durationSec: Number.isFinite(input.durationSec) ? Math.max(0, Math.round(input.durationSec)) : 0,
    language: (isSupportedLang(input.language) ? input.language : "unknown") as SupportedLang,
    originalTranscript: input.typedText,
    englishSummary: "",
    translations: {},
    mood: "",
    urgency: "soon",
    sourceLabel: input.sourceLabel,
    audioUrl: input.audio && (await saveUploadedMedia("notes", input.audio, input.filename)).url,
    sourceMode: "live",
    status: "processing",
  };
  insertPendingNote(note);
  return { note, done: processNote(note.id) };
}

/** Reads a saved note through Sarvam and writes its card. Never throws: a problem marks the note failed. */
export async function processNote(noteId: string): Promise<void> {
  let startedAt: string | undefined;
  try {
    const note = getVoiceNote(noteId);
    if (note?.status !== "processing") return;
    startedAt = note.processingStartedAt;

    if (note.audioUrl) {
      if (!hasSarvamKey()) return failVoiceNote(noteId, "no_key", startedAt);
      const media = resolveMediaUrl(note.audioUrl);
      if (!media) throw new Error("The recording is missing from disk");
      const stt = await transcribeAudio(
        new Blob([fs.readFileSync(media.absPath)], { type: media.contentType }),
        path.basename(media.absPath),
        isSupportedLang(note.language) ? note.language : "unknown",
        "codemix"
      );
      if (!stt.transcript) return failVoiceNote(noteId, "no_speech", startedAt);
      // Words typed alongside a recording are kept too
      note.originalTranscript = [note.originalTranscript, stt.transcript].filter(Boolean).join("\n");
      note.language = stt.languageCode as SupportedLang;
    }

    const analysis = await analyse(note.memberId, note.language, note.originalTranscript);
    const startersEn = (Array.isArray(analysis.startersEn) ? analysis.startersEn : [])
      .map(text)
      .filter(Boolean)
      .slice(0, 2);
    const starters: CallNudge["starters"] = { "en-IN": startersEn, "hi-IN": [], "kn-IN": [] };

    const targets = new Set<SupportedLang>(["en-IN"]);
    for (const m of getFullState().members) targets.add(m.preferredLang);
    await Promise.all(
      [...targets].flatMap((target) => [
        translate(note.originalTranscript, note.language, target).then((t) => {
          if (t) note.translations[target] = t;
        }),
        target !== "en-IN" &&
          Promise.all(startersEn.map((s) => translate(s, "en-IN", target))).then((lines) => {
            if (lines.every(Boolean)) starters[target] = lines as string[];
          }),
      ])
    );

    note.englishSummary = text(analysis.englishSummary);
    note.mood = MOODS.find((m) => m === analysis.mood) ?? "";
    note.urgency = URGENCIES.find((u) => u === analysis.urgency) ?? "today";

    finishVoiceNote(note, {
      id: crypto.randomUUID(),
      memberId: note.memberId,
      urgency: note.urgency,
      headline: text(analysis.nudgeHeadline) || newNoteHeadline(note.memberId),
      reason: text(analysis.nudgeReason),
      bestWindow: text(analysis.bestWindow),
      linkedNoteId: note.id,
      starters,
      sourceMode: note.sourceMode,
    });
  } catch (err) {
    console.error(`Voice note ${noteId} could not be read:`, err instanceof Error ? err.message : err);
    try {
      failVoiceNote(noteId, "service", startedAt);
    } catch (dbErr) {
      // Still marked processing, so it turns into "interrupted" with a retry after 5 minutes
      console.error(`Voice note ${noteId} could not be marked failed:`, dbErr);
    }
  }
}

/** What the AI made of the words, or nothing at all if it failed. The caller checks every field. */
async function analyse(
  memberId: string,
  language: string,
  transcript: string
): Promise<Record<string, unknown>> {
  const member = getMemberById(memberId);
  const userPrompt = `Family member: ${member?.name || "Family Member"} (${member?.relation || "Relative"}, ${member?.city || "city unknown"})
Language spoken: ${language}
Voice note transcript: "${transcript}"`;
  try {
    return (await chatCompletionJson<Record<string, unknown> | null>(SYSTEM_PROMPT, userPrompt, 0.4)) ?? {};
  } catch {
    return {};
  }
}

/** The translation, or null if there isn't a real one. */
async function translate(
  input: string,
  from: SupportedLang,
  to: SupportedLang
): Promise<string | null> {
  if (from === to) return input;
  try {
    const out = await translateText(input, (from as string) === "unknown" ? "auto" : from, to);
    // translateText hands back its input when Sarvam sends no translation
    return out && out !== input.trim() ? out : null;
  } catch {
    return null;
  }
}
