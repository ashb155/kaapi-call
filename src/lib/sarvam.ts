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
  const model = process.env.SARVAM_STT_MODEL || "saaras:v4";
  const formData = new FormData();
  formData.append("file", file, filename);
  formData.append("model", model);
  formData.append("language_code", languageCode);
  formData.append("mode", mode);

  const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
    method: "POST",
    headers: getHeaders(false),
    body: formData,
    signal: AbortSignal.timeout(25000),
  });

  let data: { transcript?: string; language_code?: string | null };
  if (res.ok) {
    data = await res.json();
  } else {
    const errText = await res.text();
    if (res.status !== 400 || !errText.includes("exceeds the maximum limit of 30 seconds")) {
      throw new Error(`Saaras STT failed (${res.status}): ${errText.slice(0, 240)}`);
    }
    data = await transcribeLong(file, filename, { model, language_code: languageCode, mode });
  }

  return {
    transcript: data.transcript?.trim() ?? "",
    languageCode: data.language_code ?? languageCode,
  };
}

// The app calls a note interrupted after 5 minutes, and the AI step still has to run after this
const BATCH_LIMIT_MS = 210_000;
const POLL_MS = 5000;

interface BatchStatus {
  job_state?: string;
  error_message?: string | null;
  job_details?: Array<{
    state?: string;
    error_message?: string | null;
    outputs?: Array<{ file_name: string }>;
  }>;
}

type SignedUrls = Record<string, { file_url?: string }> | undefined;

/** Recordings over 30 seconds go through Sarvam's batch job: create, upload, start, wait, download. */
async function transcribeLong(
  file: Blob,
  filename: string,
  jobParameters: Record<string, string>
): Promise<{ transcript: string; language_code?: string | null }> {
  const deadline = Date.now() + BATCH_LIMIT_MS;
  const timeLeft = (max: number) => {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error("Saaras batch job took too long");
    return AbortSignal.timeout(Math.min(left, max));
  };

  const api = async <T>(step: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${SARVAM_BASE}/speech-to-text/job/v1${path}`, {
      method: "POST",
      headers: getHeaders(body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: timeLeft(20000),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Saaras batch ${step} failed (${res.status}): ${safe(errText)}`);
    }
    return (await res.json()) as T;
  };

  // Upload and download links point to outside storage: no key, and they are never repeated in errors
  const storage = async (step: string, urls: SignedUrls, init: RequestInit) => {
    const url = Object.values(urls ?? {})[0]?.file_url;
    if (!url?.startsWith("https://")) throw new Error(`Saaras batch ${step}: no https link`);
    const signal = timeLeft(60000);
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal });
    } catch {
      throw new Error(`Saaras batch ${step} failed: could not reach storage`);
    }
    if (!res.ok) throw new Error(`Saaras batch ${step} failed (${res.status})`);
    return res;
  };

  const { job_id: jobId } = await api<{ job_id?: string }>("create", "", {
    job_parameters: jobParameters,
  });
  if (!jobId) throw new Error("Saaras batch create returned no job id");

  const upload = await api<{ upload_urls?: SignedUrls }>("upload link", "/upload-files", {
    job_id: jobId,
    files: [filename],
  });
  await storage("upload", upload.upload_urls, {
    method: "PUT",
    headers: {
      "x-ms-blob-type": "BlockBlob",
      "Content-Type": file.type || "application/octet-stream",
    },
    body: file,
  });

  await api("start", `/${jobId}/start`);

  let status: BatchStatus = {};
  while (status.job_state !== "Completed" && status.job_state !== "Failed") {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const signal = timeLeft(15000);
    let res: Response;
    try {
      res = await fetch(`${SARVAM_BASE}/speech-to-text/job/v1/${jobId}/status`, {
        headers: getHeaders(false),
        signal,
      });
      if (res.ok) status = (await res.json()) as BatchStatus;
    } catch {
      continue; // one missed check doesn't lose the job
    }
    if (!res.ok && res.status !== 429 && res.status < 500) {
      throw new Error(`Saaras batch status failed (${res.status})`);
    }
  }

  const detail = status.job_details?.[0];
  const output = detail?.state === "Success" ? detail.outputs?.[0]?.file_name : undefined;
  if (status.job_state === "Failed" || !output) {
    const why = detail?.error_message || status.error_message || "no transcript file";
    throw new Error(`Saaras batch job failed: ${safe(why)}`);
  }

  const download = await api<{ download_urls?: SignedUrls }>("download link", "/download-files", {
    job_id: jobId,
    files: [output],
  });
  const result = await storage("download", download.download_urls, { method: "GET" });
  const data = (await result.json().catch(() => null)) as {
    transcript?: unknown;
    language_code?: string | null;
  } | null;
  if (typeof data?.transcript !== "string") {
    throw new Error("Saaras batch result has no transcript");
  }
  return { transcript: data.transcript, language_code: data.language_code };
}

/** Error text from outside, without links, which may carry a signature. */
function safe(message: string): string {
  return message.replace(/https?:\/\/[^\s"']+/g, "[link]").slice(0, 240);
}

export async function translateText(
  input: string,
  sourceLang: SupportedLang | "auto",
  targetLang: SupportedLang
): Promise<string> {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (sourceLang !== "auto" && sourceLang === targetLang) return trimmed;

  const text = trimmed.slice(0, 1900);
  const ask = async (body: Record<string, unknown>): Promise<string> => {
    const res = await fetch(`${SARVAM_BASE}/translate`, {
      method: "POST",
      headers: getHeaders(true),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Translate failed (${res.status}): ${errText.slice(0, 240)}`);
    }
    const data = (await res.json()) as { translated_text?: string };
    const out = data.translated_text?.trim();
    if (!out) throw new Error("Translate returned no translated text");
    return out;
  };

  try {
    return await ask({
      input: text,
      source_language_code: sourceLang,
      target_language_code: targetLang,
      model: process.env.SARVAM_TRANSLATE_MODEL || "mayura:v1",
      speaker_gender: "Female",
      mode: "formal",
      enable_preprocessing: true,
    });
  } catch {
    // Fallback to sarvam-translate:v1 (supports all 22 Indic languages including od-IN)
    return ask({
      input: text,
      source_language_code: sourceLang === "auto" ? "en-IN" : sourceLang,
      target_language_code: targetLang,
      model: "sarvam-translate:v1",
    });
  }
}

export async function chatCompletionJson<T>(
  systemPrompt: string,
  userPrompt: string,
  temperature = 0.5
): Promise<T> {
  const primaryModel = process.env.SARVAM_CHAT_MODEL || "sarvam-105b";
  const modelsToTry =
    primaryModel === "sarvam-105b-conversations"
      ? [primaryModel]
      : [primaryModel, "sarvam-105b-conversations"];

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
      // Reasoning is on by default and can use up all of max_tokens, leaving no answer
      payload.reasoning_effort = "none";
    }

    try {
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
        lastError = `${model} returned empty content`;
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
    } catch (err) {
      // A timeout, a network error or broken JSON also goes to the backup model
      lastError = `${model} failed: ${err instanceof Error ? err.message : err}`;
    }
  }

  throw new Error(lastError);
}

export async function synthesizeSpeech(
  text: string,
  targetLang: SupportedLang,
  pace = 0.96,
  gender: "female" | "male" = "female"
): Promise<string> {
  return (await synthesizeSpeechDetailed(text, targetLang, pace, gender)).audio;
}

/** The same speech, with the model and voice that really made it. */
export async function synthesizeSpeechDetailed(
  text: string,
  targetLang: SupportedLang,
  pace = 0.96,
  gender: "female" | "male" = "female"
): Promise<{ audio: string; model: string; speaker: string }> {
  const meta = LANGUAGES[targetLang];
  const clipped = text.trim().slice(0, 1800);
  if (!clipped) throw new Error("Empty text for TTS");

  const primaryModel = process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash";
  const v4Speaker = gender === "male" ? meta.v4MaleSpeaker : meta.v4Speaker;
  const v3Speaker = gender === "male" ? meta.v3MaleSpeaker : meta.v3Speaker;

  const speak = async (model: string, speaker: string) => {
    const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: "POST",
      headers: getHeaders(true),
      body: JSON.stringify({
        text: clipped,
        language_code: targetLang,
        model,
        speaker,
        pace,
        speech_sample_rate: 24000,
      }),
      signal: AbortSignal.timeout(22000),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Bulbul TTS failed (${res.status}): ${errText.slice(0, 240)}`);
    }
    const data = (await res.json()) as { audios?: string[] };
    if (!data.audios?.[0]) throw new Error("Bulbul TTS returned empty audio");
    return { audio: data.audios[0], model, speaker };
  };

  try {
    // Bulbul v4 Flash with native regional gender-matched speaker
    return await speak(primaryModel, primaryModel.includes("v3") ? v3Speaker : v4Speaker);
  } catch {
    // Graceful fallback to Bulbul v3 with verified classic gender-matched speaker
    return speak("bulbul:v3", v3Speaker);
  }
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
