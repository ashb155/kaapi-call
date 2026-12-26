import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type MediaCategory = "notes" | "recaps" | "memories" | "stories" | "tts";

export const ALLOWED_CATEGORIES: readonly MediaCategory[] = [
  "notes",
  "recaps",
  "memories",
  "stories",
  "tts",
];

const DATA_ROOT = path.resolve(process.env.DATA_DIR || "data");
const MEDIA_ROOT = path.join(DATA_ROOT, "media");

export function getDataRoot(): string {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  return DATA_ROOT;
}

export function getMediaDir(category: MediaCategory): string {
  const dir = path.join(MEDIA_ROOT, category);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const MIME_EXT_MAP: Record<string, string> = {
  "audio/webm": ".webm",
  "audio/ogg": ".ogg",
  "audio/opus": ".ogg",
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/mp4": ".m4a",
  "audio/x-m4a": ".m4a",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/aac": ".aac",
  "audio/amr": ".amr",
  "audio/flac": ".flac",
  "audio/x-flac": ".flac",
  "audio/3gpp": ".3gp",
  "video/3gpp": ".3gp",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

const OTHER_AUDIO_TYPES: Record<string, string> = {
  ".aac": "audio/aac",
  ".amr": "audio/amr",
  ".flac": "audio/flac",
  ".3gp": "audio/3gpp",
  ".mp4": "audio/mp4",
};

export function inferExtension(blob: Blob, filename?: string): string {
  // The type wins over the name: iPhones record mp4, but our forms name every recording .webm
  const baseType = (blob.type || "").split(";")[0].trim().toLowerCase();
  if (MIME_EXT_MAP[baseType]) return MIME_EXT_MAP[baseType];
  if (filename) {
    const ext = path.extname(filename).toLowerCase();
    if (/^\.(webm|ogg|opus|mp3|m4a|wav|aac|amr|flac|3gp|mp4|jpg|jpeg|png|webp|pdf)$/.test(ext)) {
      return ext === ".opus" ? ".ogg" : ext === ".jpeg" ? ".jpg" : ext;
    }
  }
  return ".bin";
}

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const TOO_BIG = "That recording is too big. Send one under 15 MB.";

export async function saveUploadedMedia(
  category: Exclude<MediaCategory, "tts">,
  blob: Blob,
  filename?: string,
  maxBytes = MAX_UPLOAD_BYTES
): Promise<{ url: string; relativePath: string; sizeBytes: number }> {
  if (blob.size <= 0) {
    throw new Error("Uploaded file is empty");
  }
  if (blob.size > maxBytes) {
    throw new Error(`File exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit`);
  }

  const ext = inferExtension(blob, filename);
  const id = `${crypto.randomUUID()}${ext}`;
  const dir = getMediaDir(category);
  const absPath = path.join(dir, id);

  const arrayBuffer = await blob.arrayBuffer();
  fs.writeFileSync(absPath, Buffer.from(arrayBuffer));

  return {
    url: `/api/media/${category}/${id}`,
    relativePath: `${category}/${id}`,
    sizeBytes: blob.size,
  };
}

/**
 * Includes the family, so two families never share a clip even for the same words, and the model and
 * voice, so changing either makes new clips.
 */
export function hashTtsKey(
  familyId: string,
  text: string,
  language: string,
  pace: number,
  voice: { model: string; speaker: string }
): string {
  return crypto
    .createHash("sha256")
    .update(`${familyId}|${language}|${voice.model}|${voice.speaker}|${pace.toFixed(2)}|${text.trim()}`)
    .digest("hex")
    .slice(0, 24);
}

export function saveCachedTtsWav(
  hash: string,
  base64Wav: string
): { url: string; relativePath: string } {
  const safeHash = hash.replace(/[^a-f0-9]/gi, "");
  const filename = `${safeHash}.wav`;
  const absPath = path.join(getMediaDir("tts"), filename);
  fs.writeFileSync(absPath, Buffer.from(base64Wav, "base64"));
  return {
    url: `/api/media/tts/${filename}`,
    relativePath: `tts/${filename}`,
  };
}

export function resolveSafeMediaPath(
  category: string,
  filename: string
): { absPath: string; contentType: string } | null {
  if (!ALLOWED_CATEGORIES.includes(category as MediaCategory)) return null;
  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return null;
  }

  const dir = getMediaDir(category as MediaCategory);
  const absPath = path.join(dir, path.basename(filename));
  if (!absPath.startsWith(dir) || !fs.existsSync(absPath)) {
    return null;
  }

  const ext = path.extname(absPath).toLowerCase();
  const contentType =
    ext === ".wav"
      ? "audio/wav"
      : ext === ".mp3"
        ? "audio/mpeg"
        : ext === ".ogg"
          ? "audio/ogg"
          : ext === ".m4a"
            ? "audio/mp4"
            : ext === ".webm"
              ? "audio/webm"
              : ext === ".png"
                ? "image/png"
                : ext === ".webp"
                  ? "image/webp"
                  : ext === ".jpg" || ext === ".jpeg"
                    ? "image/jpeg"
                    : ext === ".pdf"
                      ? "application/pdf"
                      : OTHER_AUDIO_TYPES[ext] || "application/octet-stream";

  return { absPath, contentType };
}

export function resolveMediaUrl(url?: string | null): ReturnType<typeof resolveSafeMediaPath> {
  if (!url || !url.startsWith("/api/media/")) return null;
  const parts = url.replace("/api/media/", "").split("/");
  if (parts.length !== 2) return null;
  return resolveSafeMediaPath(parts[0], parts[1]);
}

export function deleteMediaByUrl(url?: string | null): void {
  const resolved = resolveMediaUrl(url);
  if (resolved) {
    try {
      fs.unlinkSync(resolved.absPath);
    } catch {
      // ignore missing file
    }
  }
}
