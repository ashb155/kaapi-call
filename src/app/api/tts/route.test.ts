import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, beforeEach, mock, test } from "node:test";
import { call } from "@/lib/call-route.fixture";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-tts-"));
let db: typeof import("@/lib/db");
let cookie: string;
let me: string;
let familyId: string;
let sent: { model: string; speaker: string; text: string }[];
let down: string[]; // models that don't answer

/** A real WAV holding these samples. */
function wav(samples: string): string {
  const data = Buffer.from(samples);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]).toString("base64");
}

before(async () => {
  process.env.DATA_DIR = dataDir;
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  db = await import("@/lib/db");
  ({ familyId, memberId: me } = db.createFamily({ name: "F", memberName: "Asha", preferredLang: "en-IN", timezone: "" }));
  cookie = db.createLink(familyId, me, "caller");
});

beforeEach(() => {
  mock.method(console, "error", () => {});
  mock.method(console, "warn", () => {});
  delete process.env.SARVAM_TTS_MODEL;
  sent = [];
  down = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    sent.push(body);
    if (down.includes(body.model)) return new Response("secret words", { status: 500 });
    return Response.json({ audios: [wav(`${body.text.length};`)] });
  }) as typeof fetch;
});

const clips = () => fs.readdirSync(path.join(dataDir, "media", "tts")).length;
const say = async (json: object) => {
  const res = await call("api/tts", { cookie, json });
  return { status: res.status, ...(await res.json()) };
};

test("a clip is reused only for the same model and voice", async () => {
  const first = await say({ text: "Hello", language: "kn-IN" });
  assert.match(first.audioUrl, /^\/api\/media\/tts\//);
  assert.equal((await say({ text: "Hello", language: "kn-IN" })).audioUrl, first.audioUrl);
  assert.equal(sent.length, 1);
  assert.notEqual((await say({ text: "Hello", language: "kn-IN", gender: "male" })).audioUrl, first.audioUrl);
  process.env.SARVAM_TTS_MODEL = "bulbul:v5";
  assert.notEqual((await say({ text: "Hello", language: "kn-IN" })).audioUrl, first.audioUrl);
  assert.equal(sent.length, 3);
});

test("a clip from the backup voice is played but not saved", async () => {
  down = ["bulbul:v4-flash"];
  const saved = clips();
  const backup = await say({ text: "Backup", language: "kn-IN" });
  assert.match(backup.audioUrl, /^data:audio\/wav;base64,/);
  assert.equal(clips(), saved);
  down = [];
  assert.match((await say({ text: "Backup", language: "kn-IN" })).audioUrl, /^\/api\/media\/tts\//);
});

test("a long note is read out in full, as one clip", async () => {
  const text = Array.from({ length: 400 }, (_, i) => `Sentence number ${i}.`).join(" ");
  assert.ok(text.length > 5000);
  const { audioUrl } = await say({ text, language: "en-IN" });
  assert.equal(sent.map((s) => s.text).join(" "), text);
  assert.ok(sent.every((s) => s.text.length <= 2500));
  const file = fs.readFileSync(path.join(dataDir, "media", "tts", path.basename(audioUrl)));
  assert.equal(file.subarray(44).toString(), sent.map((s) => `${s.text.length};`).join(""));
  assert.equal(file.readUInt32LE(40), file.length - 44);
  assert.equal(file.readUInt32LE(4), file.length - 8);
});

test("what can't be read aloud gets a plain answer and costs nothing", async () => {
  for (const bad of [{ text: " " }, { text: "x".repeat(10_001) }, { text: "x", language: "ur-IN" }, { text: 5 }]) {
    const res = await say(bad);
    assert.equal(res.status, 400);
    assert.match(res.error, /^[A-Z].*\.$/);
  }
  assert.equal(sent.length, 0);
  down = ["bulbul:v4-flash", "bulbul:v3"];
  const res = await say({ text: "x", language: "en-IN" });
  assert.equal(res.status, 500);
  assert.doesNotMatch(res.error, /secret|Bulbul|500/);
});

test("deleting a note deletes its AI voice, in every language it was heard in", async () => {
  const id = "note-with-voice";
  const note = {
    id, memberId: me, createdAt: new Date().toISOString(), durationSec: 0, language: "en-IN" as const,
    originalTranscript: "I am fine today", englishSummary: "", translations: { "hi-IN": "मैं ठीक हूँ" }, mood: "" as const,
    urgency: "soon" as const, sourceLabel: "mic" as const, sourceMode: "live" as const, status: "processing" as const,
  };
  db.insertPendingNote(familyId, note);
  const own = await say({ text: note.originalTranscript, language: "en-IN" });
  const hindi = await say({ text: "मैं ठीक हूँ", language: "hi-IN" });
  const other = await say({ text: "Something else", language: "en-IN" });
  assert.equal((await call("api/voice-note/[id]", { cookie, method: "DELETE", params: { id } })).status, 200);
  const there = (url: string) => fs.existsSync(path.join(dataDir, "media", "tts", path.basename(url)));
  assert.deepEqual([own, hindi, other].map((s) => there(s.audioUrl)), [false, false, true]);
  assert.equal(db.mediaBelongsTo(familyId, own.audioUrl), false);
});
