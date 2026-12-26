import { LANGUAGES } from "./languages";
import type { SupportedLang } from "./types";

const SARVAM_BASE = "https://api.sarvam.ai";

export function getSarvamApiKey(): string | null {
  const key = process.env.SARVAM_API_KEY?.trim();
  return key && key.length > 5 ? key : null;
}

export function hasSarvamKey(): boolean {
  return getSarvamApiKey() !== null;
}

function getHeaders(isJson = true): Record<string, string> {
  const key = getSarvamApiKey();
  if (!key) throw new Error("SARVAM_API_KEY is not configured");
  const headers: Record<string, string> = {
    "api-subscription-key": key,
  };
  if (isJson) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

export interface SttResult {
  transcript: string;
  languageCode: string;
}

export async function transcribeAudio(
  file: Blob,
  filename: string,
  languageCode: SupportedLang | "unknown" = "unknown",
  mode: "codemix" | "transcribe" | "translate" = "codemix"
): Promise<SttResult> {
  const formData = new FormData();
  formData.append("file", file, filename);
  formData.append("model", process.env.SARVAM_STT_MODEL || "saaras:v4");
  formData.append("language_code", languageCode);
  formData.append("mode", mode);

  const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
    method: "POST",
    headers: getHeaders(false),
    body: formData,
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Saaras STT failed (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    transcript?: string;
    language_code?: string;
  };

  return {
    transcript: data.transcript?.trim() ?? "",
    languageCode: data.language_code ?? languageCode,
  };
}

export async function translateText(
  input: string,
  sourceLang: SupportedLang | "auto",
  targetLang: SupportedLang
): Promise<string> {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (sourceLang !== "auto" && sourceLang === targetLang) return trimmed;

  const model = process.env.SARVAM_TRANSLATE_MODEL || "mayura:v1";
  const body = {
    input: trimmed.slice(0, 1900),
    source_language_code: sourceLang,
    target_language_code: targetLang,
    model,
    speaker_gender: "Female",
    mode: "formal",
    enable_preprocessing: true,
  };

  const res = await fetch(`${SARVAM_BASE}/translate`, {
    method: "POST",
    headers: getHeaders(true),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    // Fallback to sarvam-translate:v1 (supports all 22 Indic languages including od-IN)
    const fallbackRes = await fetch(`${SARVAM_BASE}/translate`, {
      method: "POST",
      headers: getHeaders(true),
      body: JSON.stringify({
        input: trimmed.slice(0, 1900),
        source_language_code: sourceLang === "auto" ? "en-IN" : sourceLang,
        target_language_code: targetLang,
        model: "sarvam-translate:v1",
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!fallbackRes.ok) {
      const errText = await fallbackRes.text();
      throw new Error(`Translate failed (${fallbackRes.status}): ${errText.slice(0, 240)}`);
    }
    const fallbackData = (await fallbackRes.json()) as { translated_text?: string };
    return fallbackData.translated_text?.trim() ?? trimmed;
  }

  const data = (await res.json()) as { translated_text?: string };
  return data.translated_text?.trim() ?? trimmed;
}

export async function chatCompletionJson<T>(
  systemPrompt: string,
  userPrompt: string,
  temperature = 0.5
): Promise<T> {
  // Default to the direct non-reasoning model: faster (~3.5s vs 9s+), cheaper,
  // and reliably returns strict JSON without exhausting tokens in reasoning_content.
  const primaryModel = process.env.SARVAM_CHAT_MODEL || "sarvam-105b-conversations";
  const fallbackModel =
    primaryModel === "sarvam-105b-conversations"
      ? "sarvam-105b"
      : "sarvam-105b-conversations";
  const modelsToTry = [primaryModel, fallbackModel];

  let lastError = "Sarvam chat returned empty content";

  for (const model of modelsToTry) {
    const payload: Record<string, unknown> = {
      model,
      temperature,
      max_tokens: 1800,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };
    if (model === "sarvam-105b") {
      payload.reasoning_effort = "low";
    }

    const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
      method: "POST",
      headers: getHeaders(true),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const errText = await res.text();
      lastError = `Sarvam chat failed (${res.status}): ${errText.slice(0, 240)}`;
      continue;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };

    const raw = data.choices?.[0]?.message?.content?.trim() ?? "";
    if (!raw) {
      lastError = `${model} returned empty content (reasoning tokens exhausted)`;
      continue;
    }

    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();

    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    const jsonSlice =
      firstBrace !== -1 && lastBrace > firstBrace
        ? cleaned.slice(firstBrace, lastBrace + 1)
        : cleaned;

    return JSON.parse(jsonSlice) as T;
  }

  throw new Error(lastError);
}

export function resolveTtsVoice(
  targetLang: SupportedLang,
  gender: "female" | "male" = "female"
): { model: string; speaker: string; fallbackSpeaker: string } {
  const meta = LANGUAGES[targetLang];
  const primaryModel = process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash";
  const v4Speaker = gender === "male" ? meta.v4MaleSpeaker : meta.v4Speaker;
  const v3Speaker = gender === "male" ? meta.v3MaleSpeaker : meta.v3Speaker;
  return {
    model: primaryModel,
    speaker: primaryModel.includes("v3") ? v3Speaker : v4Speaker,
    fallbackSpeaker: v3Speaker,
  };
}

export async function synthesizeSpeechDetailed(
  text: string,
  targetLang: SupportedLang,
  pace = 0.96,
  gender: "female" | "male" = "female"
): Promise<{ audioBase64: string; model: string; speaker: string }> {
  const clipped = text.trim().slice(0, 1800);
  if (!clipped) throw new Error("Empty text for TTS");

  const voice = resolveTtsVoice(targetLang, gender);

  // Try Bulbul v4 Flash with native regional gender-matched speaker
  const primaryRes = await fetch(`${SARVAM_BASE}/text-to-speech`, {
    method: "POST",
    headers: getHeaders(true),
    body: JSON.stringify({
      text: clipped,
      language_code: targetLang,
      model: voice.model,
      speaker: voice.speaker,
      pace,
      speech_sample_rate: 24000,
    }),
    signal: AbortSignal.timeout(22000),
  });

  if (primaryRes.ok) {
    const data = (await primaryRes.json()) as { audios?: string[] };
    if (data.audios?.[0]) {
      return {
        audioBase64: data.audios[0],
        model: voice.model,
        speaker: voice.speaker,
      };
    }
  }

  // Graceful fallback to Bulbul v3 with verified classic gender-matched speaker
  const fallbackRes = await fetch(`${SARVAM_BASE}/text-to-speech`, {
    method: "POST",
    headers: getHeaders(true),
    body: JSON.stringify({
      text: clipped,
      language_code: targetLang,
      model: "bulbul:v3",
      speaker: voice.fallbackSpeaker,
      pace,
      speech_sample_rate: 24000,
    }),
    signal: AbortSignal.timeout(22000),
  });

  if (!fallbackRes.ok) {
    const errText = await fallbackRes.text();
    throw new Error(`Bulbul TTS failed (${fallbackRes.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await fallbackRes.json()) as { audios?: string[] };
  if (!data.audios?.[0]) throw new Error("Bulbul TTS returned empty audio");
  return {
    audioBase64: data.audios[0],
    model: "bulbul:v3",
    speaker: voice.fallbackSpeaker,
  };
}

export async function synthesizeSpeech(
  text: string,
  targetLang: SupportedLang,
  pace = 0.96,
  gender: "female" | "male" = "female"
): Promise<string> {
  const res = await synthesizeSpeechDetailed(text, targetLang, pace, gender);
  return res.audioBase64;
}

export interface DocParseResult {
  jobId: string;
  status: "parsed" | "no_text" | "timeout";
  text: string;
}

export async function parseDocumentWithVision(
  file: Blob,
  filename: string,
  languageCode: SupportedLang = "en-IN"
): Promise<DocParseResult> {
  const formData = new FormData();
  formData.append("file", file, filename);
  formData.append("language", languageCode);
  formData.append("output_format", "md");

  const startRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/parse`, {
    method: "POST",
    headers: getHeaders(false),
    body: formData,
    signal: AbortSignal.timeout(20000),
  });

  if (!startRes.ok) {
    const errText = await startRes.text();
    throw new Error(`Doc AI parse failed (${startRes.status}): ${errText.slice(0, 240)}`);
  }

  const started = (await startRes.json()) as { job_id?: string };
  const jobId = started.job_id;
  if (!jobId) {
    return { jobId: "", status: "no_text", text: "" };
  }

  // Poll up to ~20s for quick image OCR
  for (let attempt = 0; attempt < 10; attempt++) {
    await new Promise((r) => setTimeout(r, 2000));
    const statusRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/${jobId}/status`, {
      method: "GET",
      headers: getHeaders(false),
    });
    if (!statusRes.ok) continue;

    const statusData = (await statusRes.json()) as { status?: string };
    const st = (statusData.status || "").toLowerCase();

    if (st === "completed" || st === "partially_completed") {
      const resultsRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/${jobId}/results`, {
        method: "GET",
        headers: getHeaders(false),
      });
      if (!resultsRes.ok) {
        return { jobId, status: "no_text", text: "" };
      }
      const resultsData = await resultsRes.json();
      const extracted = extractTextRecursively(resultsData).trim();
      return {
        jobId,
        status: extracted.length > 2 ? "parsed" : "no_text",
        text: extracted.slice(0, 1200),
      };
    }

    if (st === "failed" || st === "rejected") {
      return { jobId, status: "no_text", text: "" };
    }
  }

  return { jobId, status: "timeout", text: "" };
}

function extractTextRecursively(node: unknown): string {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    return node.map(extractTextRecursively).filter(Boolean).join("\n");
  }
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    const preferredKeys = ["markdown", "md", "text", "content", "pages", "blocks", "results", "data"];
    const chunks: string[] = [];
    for (const k of preferredKeys) {
      if (k in obj) {
        const val = extractTextRecursively(obj[k]);
        if (val) chunks.push(val);
      }
    }
    return chunks.join("\n").trim();
  }
  return "";
}
