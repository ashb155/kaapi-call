import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { before, beforeEach, mock, test } from "node:test";
import type { CallNudge, SupportedLang, VoiceNote } from "./types";

// Sarvam is never called: every request goes to these fakes.
const HEARD = "ನಿನ್ನೆ ಸ್ವಲ್ಪ ಎದೆ ನೋವಿತ್ತು, ಈಗ ಪರವಾಗಿಲ್ಲ.";
const ANALYSIS = {
  englishSummary: "Her chest hurt a little yesterday.",
  mood: "worried",
  urgency: "today",
  nudgeHeadline: "Ask Ajji about her chest",
  nudgeReason: "She said it hurt yesterday.",
  bestWindow: "Today, 7 PM",
  startersEn: ["How is your chest today?", "Did you rest?"],
};
type Fake = (body: Record<string, string>) => Response | Promise<Response>;
let stt: Fake;
let chat: Fake;
let translate: Fake;
let calls: string[];
const chatSays = (value: unknown) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-test-"));
let db: typeof import("./db");
let storage: typeof import("./storage");
let processNote: typeof import("./process-note").processNote;

before(async () => {
  // Set before loading, because storage.ts reads it once.
  process.env.DATA_DIR = dataDir;
  db = await import("./db");
  storage = await import("./storage");
  ({ processNote } = await import("./process-note"));
});

beforeEach(() => {
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  mock.method(console, "error", () => {}); // failures are expected here
  calls = [];
  stt = () => Response.json({ transcript: HEARD, language_code: "kn-IN" });
  chat = () => chatSays(ANALYSIS);
  translate = (b) => Response.json({ translated_text: `[${b.target_language_code}] ${b.input}` });
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith("/speech-to-text")) return stt({});
    const body = JSON.parse(String(init?.body));
    if (u.endsWith("/chat/completions")) return chat(body);
    if (u.endsWith("/translate")) return translate(body);
    throw new Error(`Unexpected request to ${u}`);
  }) as typeof fetch;
});

function pendingNote(over: Partial<VoiceNote> = {}): VoiceNote {
  return {
    id: crypto.randomUUID(),
    memberId: "ajji",
    createdAt: new Date().toISOString(),
    durationSec: 0,
    language: "unknown" as SupportedLang,
    originalTranscript: "",
    englishSummary: "",
    translations: {},
    mood: "",
    urgency: "soon",
    sourceLabel: "mic",
    sourceMode: "live",
    status: "processing",
    ...over,
  };
}

async function saveRecording(): Promise<VoiceNote> {
  const audio = new Blob(["fake audio"], { type: "audio/mp4" });
  const { url } = await storage.saveUploadedMedia("notes", audio, "voice-note.webm");
  const note = pendingNote({ audioUrl: url });
  db.insertPendingNote(note);
  return note;
}

const cardsFor = (memberId: string) =>
  db.getFullState().nudges.filter((n) => n.memberId === memberId);
const audioFile = (note: VoiceNote) =>
  path.join(dataDir, "media", "notes", path.basename(note.audioUrl!));

test("note is on disk and in the database before Sarvam is called", async () => {
  const note = await saveRecording();
  let seen: unknown;
  stt = () => {
    // A second connection only sees what is really committed.
    const other = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"), { readOnly: true });
    seen = other.prepare("SELECT status, audio_url FROM voice_notes WHERE id = ?").get(note.id);
    other.close();
    assert.equal(fs.readFileSync(audioFile(note), "utf8"), "fake audio");
    return Response.json({ transcript: HEARD, language_code: "kn-IN" });
  };
  await processNote(note.id);
  assert.deepEqual({ ...(seen as object) }, { status: "processing", audio_url: note.audioUrl });
  const done = db.getVoiceNote(note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.originalTranscript, HEARD);
  assert.equal(done.englishSummary, ANALYSIS.englishSummary);
  // An iPhone recording is mp4 whatever the form calls it.
  assert.match(note.audioUrl!, /\.m4a$/);
});

test("no key: status failed, reason no_key, audio kept, transcript empty", async () => {
  delete process.env.SARVAM_API_KEY;
  const note = await saveRecording();
  await processNote(note.id);
  const failed = db.getVoiceNote(note.id)!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.failReason, "no_key");
  assert.equal(failed.originalTranscript, "");
  assert.ok(fs.existsSync(audioFile(note)));
  assert.deepEqual(calls, []);
});

test('speech to text returns 503: status failed, reason service, card says "We couldn\'t read it. Tap to listen."', async () => {
  stt = () => new Response("down", { status: 503 });
  const note = await saveRecording();
  await processNote(note.id);
  const failed = db.getVoiceNote(note.id)!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.failReason, "service");
  const [card, ...rest] = cardsFor("ajji");
  assert.equal(rest.length, 0);
  assert.equal(card.linkedNoteId, note.id);
  assert.equal(card.headline, "New note from Ajji");
  assert.equal(card.reason, "We couldn't read it. Tap to listen.");
  assert.equal(card.urgency, "today");
  assert.deepEqual(Object.values(card.starters).flat(), []);
});

test("empty transcript: status failed, reason no_speech", async () => {
  stt = () => Response.json({ transcript: "  ", language_code: "kn-IN" });
  const note = await saveRecording();
  await processNote(note.id);
  const failed = db.getVoiceNote(note.id)!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.failReason, "no_speech");
});

test('AI fails after speech works: status ready, transcript is exactly what Sarvam returned, summary "", no opening lines', async () => {
  chat = () => new Response("down", { status: 500 });
  const note = await saveRecording();
  await processNote(note.id);
  const done = db.getVoiceNote(note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.originalTranscript, HEARD);
  assert.equal(done.englishSummary, "");
  assert.equal(done.mood, "");
  const [card] = cardsFor("ajji");
  assert.equal(card.headline, "New note from Ajji");
  assert.equal(card.reason, "");
  assert.equal(card.bestWindow, "");
  assert.equal(card.urgency, "today");
  assert.deepEqual(Object.values(card.starters).flat(), []);
});

test("Hindi translation fails: translations has no hi-IN key", async () => {
  translate = (b) =>
    b.target_language_code === "hi-IN"
      ? new Response("down", { status: 500 })
      : Response.json({ translated_text: `[${b.target_language_code}] ${b.input}` });
  const note = await saveRecording();
  await processNote(note.id);
  const done = db.getVoiceNote(note.id)!;
  assert.equal(done.status, "ready");
  assert.ok(!("hi-IN" in done.translations));
  assert.equal(done.translations["en-IN"], `[en-IN] ${HEARD}`);
  assert.deepEqual(cardsFor("ajji")[0].starters["hi-IN"], []);
});

test("Sarvam answers without a translation: the original is not passed off as one", async () => {
  translate = () => Response.json({});
  const note = await saveRecording();
  await processNote(note.id);
  const done = db.getVoiceNote(note.id)!;
  assert.ok(!("en-IN" in done.translations));
  assert.ok(!("hi-IN" in done.translations));
  assert.equal(done.translations["kn-IN"], HEARD); // her own language, so not a translation
});

test("only English and the family's languages are translated into", async () => {
  const wanted = new Set<string>(["en-IN", ...db.getFullState().members.map((m) => m.preferredLang)]);
  const asked = new Set<string>();
  translate = (b) => {
    asked.add(b.target_language_code);
    return Response.json({ translated_text: `[${b.target_language_code}] ${b.input}` });
  };
  await processNote((await saveRecording()).id);
  wanted.delete("kn-IN"); // already in Kannada; opening lines still need it
  asked.delete("kn-IN");
  assert.deepEqual([...asked].sort(), [...wanted].sort());
});

test("a language outside our 11 keeps its code", async () => {
  stt = () => Response.json({ transcript: "میں ٹھیک ہوں", language_code: "ur-IN" });
  const note = await saveRecording();
  await processNote(note.id);
  const done = db.getVoiceNote(note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.language, "ur-IN");
});

test("retry after a failure: status ready and one card, not two", async () => {
  stt = () => new Response("down", { status: 503 });
  const note = await saveRecording();
  await processNote(note.id);
  assert.equal(db.getVoiceNote(note.id)!.status, "failed");

  stt = () => Response.json({ transcript: HEARD, language_code: "kn-IN" });
  assert.equal(db.restartVoiceNote(note.id), true);
  assert.equal(db.restartVoiceNote(note.id), false); // a double tap starts it once
  await processNote(note.id);
  const done = db.getVoiceNote(note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.failReason, undefined);
  const cards = cardsFor("ajji");
  assert.equal(cards.length, 1);
  assert.equal(cards[0].headline, ANALYSIS.nudgeHeadline);
});

test("AI leaves out the headline: the note and card are still saved together", async () => {
  const { nudgeHeadline: _left, ...rest } = ANALYSIS;
  chat = () => chatSays(rest);
  const note = await saveRecording();
  await processNote(note.id);
  assert.equal(db.getVoiceNote(note.id)!.status, "ready");
  const [card] = cardsFor("ajji");
  assert.equal(card.linkedNoteId, note.id);
  assert.equal(card.headline, "New note from Ajji");
  assert.equal(card.reason, ANALYSIS.nudgeReason);
});

test("a card that can't be saved leaves the note untouched and the database usable", async () => {
  const note = await saveRecording();
  const before = cardsFor("ajji");
  const broken = { id: "broken", memberId: "ajji", starters: {} } as unknown as CallNudge;
  assert.throws(() => db.finishVoiceNote({ ...note, status: "ready", originalTranscript: "x" }, broken));
  assert.equal(db.getVoiceNote(note.id)!.status, "processing");
  assert.deepEqual(cardsFor("ajji"), before);
  await processNote(note.id);
  assert.equal(db.getVoiceNote(note.id)!.status, "ready");
});

test("typed text with no key: ready with the typed words and nothing else added", async () => {
  delete process.env.SARVAM_API_KEY;
  const note = pendingNote({ originalTranscript: "Call me tonight", language: "en-IN" });
  db.insertPendingNote(note);
  await processNote(note.id);
  const done = db.getVoiceNote(note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.originalTranscript, "Call me tonight");
  assert.equal(done.englishSummary, "");
  assert.deepEqual(Object.values(done.translations).filter((t) => t !== "Call me tonight"), []);
  assert.equal(cardsFor("ajji")[0].headline, "New note from Ajji");
  assert.deepEqual(calls, []);
});

test("deleting a note while it is processing: no crash, no note, no card for it", async () => {
  for (const answer of [
    () => Response.json({ transcript: HEARD, language_code: "kn-IN" }),
    () => new Response("down", { status: 503 }),
  ]) {
    const note = await saveRecording();
    stt = () => {
      db.deleteVoiceNote(note.id);
      return answer();
    };
    await processNote(note.id);
    assert.equal(db.getVoiceNote(note.id), null);
    assert.ok(!cardsFor("ajji").some((c) => c.linkedNoteId === note.id));
  }
});

// These two need a fresh process, because the check runs once when the database is first opened.
function inNewProcess(dir: string, code: string): string {
  return execFileSync(
    process.execPath,
    ["--import", "tsx", "-e", `const db = require("./src/lib/db.ts"); ${code}`],
    { env: { ...process.env, DATA_DIR: dir }, encoding: "utf8" }
  );
}

test("row left processing by a crash becomes failed with reason interrupted", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-crash-"));
  const note = pendingNote();
  inNewProcess(dir, `db.insertPendingNote(${JSON.stringify(note)});`);
  const out = inNewProcess(
    dir,
    `const s = db.getFullState();
     console.log(JSON.stringify({
       note: s.notes.find((n) => n.id === "${note.id}"),
       card: s.nudges.find((n) => n.linkedNoteId === "${note.id}"),
     }));`
  );
  const after = JSON.parse(out);
  assert.equal(after.note.status, "failed");
  assert.equal(after.note.failReason, "interrupted");
  assert.equal(after.card.reason, "We couldn't read it. Tap to listen.");
});

test("a database from before this change opens with every note ready", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-old-"));
  inNewProcess(dir, "db.getFullState();");
  const old = new DatabaseSync(path.join(dir, "kaapi-and-call.db"));
  old.exec("ALTER TABLE voice_notes DROP COLUMN status; ALTER TABLE voice_notes DROP COLUMN fail_reason;");
  old.close();
  const out = inNewProcess(
    dir,
    "console.log(JSON.stringify(db.getFullState().notes.map((n) => n.status)));"
  );
  const statuses = JSON.parse(out) as string[];
  assert.ok(statuses.length > 0);
  assert.ok(statuses.every((s) => s === "ready"));
});
