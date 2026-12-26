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

/** A failed Sarvam call. `short` is safe to log: an error body can repeat what was sent. */
class SarvamFailure extends Error {
  constructor(
    message: string,
    readonly short: string
  ) {
    super(message);
  }
}

async function httpFailure(label: string, res: Response): Promise<SarvamFailure> {
  const body = await res.text();
  let code: unknown;
  try {
    code = JSON.parse(body)?.error?.code;
  } catch {
    // not JSON: the status alone will do
  }
  const short = typeof code === "string" && /^\w{1,60}$/.test(code) ? `${res.status} ${code}` : `${res.status}`;
  return new SarvamFailure(`${label} (${res.status}): ${body.slice(0, 240)}`, short);
}

function warnFailed(task: string, model: string, err: unknown): void {
  const why = err instanceof SarvamFailure ? err.short : err instanceof Error ? err.name : "unknown";
  console.warn(`${task}: ${model} failed (${why})`);
}

/** Sarvam's quick route refused a recording over 30 seconds, and the caller doesn't want the batch job. */
export class TooLong extends Error {}

export interface SttResult {
  transcript: string;
  languageCode: string;
}

export async function transcribeAudio(
  file: Blob,
  filename: string,
  languageCode: SupportedLang | "unknown" = "unknown",
  mode: "codemix" | "transcribe" | "translate" = "codemix",
  shortOnly = false
): Promise<SttResult> {
  const model = process.env.SARVAM_STT_MODEL || "saaras:v4";
  const formData = new FormData();
  formData.append("file", file, filename);
  formData.append("model", model);
  formData.append("language_code", languageCode);
  formData.append("mode", mode);

  const deadline = Date.now() + TRANSCRIBE_LIMIT_MS;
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
    if (shortOnly) throw new TooLong();
    const jobParameters = { model, language_code: languageCode, mode };
    data = await transcribeLong(file, filename, jobParameters, deadline);
  }

  return {
    transcript: data.transcript?.trim() ?? "",
    languageCode: data.language_code ?? languageCode,
  };
}

// The app calls a note interrupted after 5 minutes (300 s). Worst case for one note:
// transcription 180 s (first request and batch job together) + 105 s for the longest of the jobs
// that follow it side by side = 285 s. process-note.ts adds them up.
const TRANSCRIBE_LIMIT_MS = 180_000;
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
  jobParameters: Record<string, string>,
  deadline: number
): Promise<{ transcript: string; language_code?: string | null }> {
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
  while (!["Completed", "PartiallyCompleted", "Failed"].includes(status.job_state ?? "")) {
    const wait = Math.max(0, Math.min(POLL_MS, deadline - Date.now()));
    await new Promise((r) => setTimeout(r, wait));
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

  const deadline = Date.now() + TRANSLATE_LIMIT_MS;
  let out = "";
  // One piece at a time, so a long note in several languages stays within 60 requests a minute
  for (const { piece, gap } of splitText(trimmed, PIECE_MAX)) {
    out += (await translatePiece(piece, sourceLang, targetLang, deadline)) + gap;
  }
  return out;
}

// mayura:v1 takes 1,000 characters at most, sarvam-translate:v1 takes 2,000
const PIECE_MAX = 1000;
const TRANSLATE_LIMIT_MS = 45_000;

/** Cuts after a sentence, else at a space, else between characters. Only spaces are dropped. */
function splitText(text: string, max: number): Array<{ piece: string; gap: string }> {
  const pieces: Array<{ piece: string; gap: string }> = [];
  let rest = text;
  while (rest.length > max) {
    const cut = cutPoint(rest, max);
    const piece = rest.slice(0, cut).trimEnd();
    const after = rest.slice(piece.length);
    const space = after.slice(0, after.length - after.trimStart().length);
    pieces.push({ piece, gap: space.includes("\n") ? space : " " });
    rest = after.trimStart();
  }
  pieces.push({ piece: rest, gap: "" });
  return pieces;
}

/** Where the next piece ends: above 0 and at most `max`. */
function cutPoint(text: string, max: number): number {
  const head = text.slice(0, max + 1);
  const lastEnd = (pattern: RegExp) => {
    let end = 0;
    for (const m of head.matchAll(pattern)) {
      const at = m.index + m[0].length;
      if (at <= max) end = at;
    }
    return end;
  };
  // A sentence end in the first half would make needlessly many pieces
  const sentence = lastEnd(/[.!?](?=\s)|[\u0964\u0965\n]/g);
  if (sentence > max / 2) return sentence;
  const space = lastEnd(/\s/g);
  if (space) return space;

  // No space at all: keep vowel signs and emoji whole, and never cut after a virama or joiner
  let whole = 0;
  for (const { index } of new Intl.Segmenter().segment(text.slice(0, max + 20))) {
    if (index > max) break;
    if (!/[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0bcd\u0c4d\u0ccd\u0d4d\u200c\u200d]$/.test(text.slice(0, index))) {
      whole = index;
    }
  }
  // Only a single "character" longer than a whole piece gets here
  return whole || (/[\ud800-\udbff]/.test(text[max - 1]) ? max - 1 : max);
}

/** One piece, on the first model and then the backup. */
async function translatePiece(
  input: string,
  sourceLang: SupportedLang | "auto",
  targetLang: SupportedLang,
  deadline: number
): Promise<string> {
  const ask = async (body: Record<string, unknown>): Promise<string> => {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error("Translate took too long");
    const res = await fetch(`${SARVAM_BASE}/translate`, {
      method: "POST",
      headers: getHeaders(true),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Math.min(left, 15000)),
    });
    if (!res.ok) throw await httpFailure("Translate failed", res);
    const data = (await res.json()) as { translated_text?: string };
    const out = data.translated_text?.trim();
    if (!out) throw new SarvamFailure("Translate returned no translated text", "empty answer");
    return out;
  };

  const model = process.env.SARVAM_TRANSLATE_MODEL || "mayura:v1";
  try {
    return await ask({
      input,
      source_language_code: sourceLang,
      target_language_code: targetLang,
      model,
      speaker_gender: "Female",
      mode: "formal",
      enable_preprocessing: true,
    });
  } catch (err) {
    warnFailed("Translate", model, err);
    // Fallback to sarvam-translate:v1 (supports all 22 Indic languages including od-IN)
    return ask({
      input,
      source_language_code: sourceLang === "auto" ? "en-IN" : sourceLang,
      target_language_code: targetLang,
      model: "sarvam-translate:v1",
    });
  }
}

/** The model asked first, then the backup. The first one is the quicker: it never spends its answer on thinking. */
export function chatModels(): [string, string] {
  const first = process.env.SARVAM_CHAT_MODEL || "sarvam-105b-conversations";
  return [first, first === "sarvam-105b-conversations" ? "sarvam-105b" : "sarvam-105b-conversations"];
}

export async function chatCompletionJson<T>(
  systemPrompt: string,
  userPrompt: string,
  temperature = 0.5
): Promise<T> {
  let lastError = "Sarvam chat returned empty content";

  for (const model of chatModels()) {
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

      if (!res.ok) throw await httpFailure("Sarvam chat failed", res);

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };

      const raw = data.choices?.[0]?.message?.content?.trim() ?? "";
      if (!raw) throw new SarvamFailure(`${model} returned empty content`, "empty answer");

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
      warnFailed("Chat", model, err);
      lastError =
        err instanceof SarvamFailure
          ? err.message
          : `${model} failed: ${err instanceof Error ? err.message : err}`;
    }
  }

  throw new Error(lastError);
}

/** The model and voice we ask for first. A clip from any other pair is the backup. */
export function firstVoice(lang: SupportedLang, gender: "female" | "male"): { model: string; speaker: string } {
  const meta = LANGUAGES[lang];
  const model = process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash";
  if (model.includes("v3")) return { model, speaker: gender === "male" ? meta.v3MaleSpeaker : meta.v3Speaker };
  return { model, speaker: gender === "male" ? meta.v4MaleSpeaker : meta.v4Speaker };
}

const SPEECH_MAX = 2500; // characters in one request, for both models

/** Joins base64 WAV clips made with the same settings into one. */
function joinWavs(clips: string[]): string {
  if (clips.length === 1) return clips[0];
  const samples: Buffer[] = [];
  let head: Buffer | undefined;
  for (const clip of clips) {
    const wav = Buffer.from(clip, "base64");
    const data = wav.indexOf("data", 12);
    if (wav.toString("latin1", 0, 4) !== "RIFF" || data < 0) throw new Error("Bulbul TTS returned no WAV");
    head ??= Buffer.from(wav.subarray(0, data + 8));
    samples.push(wav.subarray(data + 8, data + 8 + wav.readUInt32LE(data + 4)));
  }
  const size = samples.reduce((sum, s) => sum + s.length, 0);
  head!.writeUInt32LE(size, head!.length - 4);
  head!.writeUInt32LE(head!.length - 8 + size, 4);
  return Buffer.concat([head!, ...samples]).toString("base64");
}

/** The whole text as speech, with the model and voice that really made it. */
export async function synthesizeSpeechDetailed(
  text: string,
  targetLang: SupportedLang,
  pace = 0.96,
  gender: "female" | "male" = "female"
): Promise<{ audio: string; model: string; speaker: string }> {
  const meta = LANGUAGES[targetLang];
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Empty text for TTS");
  const pieces = splitText(trimmed, SPEECH_MAX).map(({ piece }) => piece);

  const speakPiece = async (piece: string, model: string, speaker: string) => {
    const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: "POST",
      headers: getHeaders(true),
      body: JSON.stringify({
        text: piece,
        language_code: targetLang,
        model,
        speaker,
        pace,
        speech_sample_rate: 24000,
      }),
      signal: AbortSignal.timeout(22000),
    });
    if (!res.ok) throw await httpFailure("Bulbul TTS failed", res);
    const data = (await res.json()) as { audios?: string[] };
    if (!data.audios?.[0]) throw new SarvamFailure("Bulbul TTS returned empty audio", "empty answer");
    return data.audios[0];
  };
  // One voice for the whole text, so the backup starts again from the beginning
  const speak = async (model: string, speaker: string) => ({
    audio: joinWavs(await Promise.all(pieces.map((piece) => speakPiece(piece, model, speaker)))),
    model,
    speaker,
  });

  const first = firstVoice(targetLang, gender);
  try {
    // Bulbul v4 Flash with native regional gender-matched speaker
    return await speak(first.model, first.speaker);
  } catch (err) {
    warnFailed("Speech", first.model, err);
    // Graceful fallback to Bulbul v3 with verified classic gender-matched speaker
    return speak("bulbul:v3", gender === "male" ? meta.v3MaleSpeaker : meta.v3Speaker);
  }
}

export interface DocParseResult {
  jobId: string;
  status: "parsed" | "no_text" | "timeout" | "failed"; // no_text: it was read, and there is no writing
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
    return { jobId: "", status: "failed", text: "" };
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
        return { jobId, status: "failed", text: "" };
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
      return { jobId, status: "failed", text: "" };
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
