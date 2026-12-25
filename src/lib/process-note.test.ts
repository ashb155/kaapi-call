import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { before, beforeEach, mock, test } from "node:test";
import type { CallNudge, SupportedLang, VoiceNote } from "./types";

const FAMILY = "fam-kaapi-default"; // the sample family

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
let receiveNote: typeof import("./process-note").receiveNote;

before(async () => {
  // Set before loading, because storage.ts reads it once.
  process.env.DATA_DIR = dataDir;
  db = await import("./db");
  storage = await import("./storage");
  ({ processNote, receiveNote } = await import("./process-note"));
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
  db.insertPendingNote(FAMILY, note);
  return note;
}

const cardsFor = (memberId: string) =>
  db.getFullState(FAMILY).nudges.filter((n) => n.memberId === memberId);
// "We spoke": only then may another card take its place
const clearCards = (memberId: string) =>
  cardsFor(memberId).forEach((c) => db.logFamilyCall(FAMILY, { memberId, nudgeId: c.id, called: true }));
function setStarted(noteId: string, minutesAgo: number) {
  const other = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"));
  other
    .prepare("UPDATE voice_notes SET processing_started_at = ? WHERE id = ?")
    .run(new Date(Date.now() - minutesAgo * 60000).toISOString(), noteId);
  other.close();
}
const audioFile = (note: VoiceNote) =>
  path.join(dataDir, "media", "notes", path.basename(note.audioUrl!));

test("note is on disk and in the database before Sarvam is called", async () => {
  // The same function the route calls, so this fails if the route ever processes first.
  let seen: unknown;
  let bytes = "";
  stt = () => {
    // A second connection only sees what is really committed.
    const other = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"), { readOnly: true });
    seen = other
      .prepare("SELECT id, status, audio_url FROM voice_notes ORDER BY created_at DESC LIMIT 1")
      .get();
    other.close();
    bytes = fs.readFileSync(audioFile({ audioUrl: (seen as { audio_url: string }).audio_url } as VoiceNote), "utf8");
    return Response.json({ transcript: HEARD, language_code: "kn-IN" });
  };
  const { note, done: finished } = await receiveNote(FAMILY, {
    audio: new Blob(["fake audio"], { type: "audio/mp4" }),
    filename: "voice-note.webm",
    memberId: "ajji",
    language: "unknown",
    durationSec: 3,
    typedText: "",
    sourceLabel: "mic",
  });
  await finished;
  assert.deepEqual({ ...(seen as object) }, { id: note.id, status: "processing", audio_url: note.audioUrl });
  assert.equal(bytes, "fake audio");
  const done = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.originalTranscript, HEARD);
  assert.equal(done.englishSummary, ANALYSIS.englishSummary);
  // An iPhone recording is mp4 whatever the form calls it.
  assert.match(note.audioUrl!, /\.m4a$/);
});

test("no key: status failed, reason no_key, audio kept, transcript empty", async () => {
  delete process.env.SARVAM_API_KEY;
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const failed = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.failReason, "no_key");
  assert.equal(failed.originalTranscript, "");
  assert.ok(fs.existsSync(audioFile(note)));
  assert.deepEqual(calls, []);
});

test('speech to text returns 503: status failed, reason service, card says "We couldn\'t read it. Tap to listen."', async () => {
  clearCards("ajji");
  stt = () => new Response("down", { status: 503 });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const failed = db.getVoiceNote(FAMILY, note.id)!;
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
  await processNote(FAMILY, note.id);
  const failed = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.failReason, "no_speech");
});

test('AI fails after speech works: status ready, transcript is exactly what Sarvam returned, summary "", no opening lines', async () => {
  chat = () => new Response("down", { status: 500 });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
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
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(done.status, "ready");
  assert.ok(!("hi-IN" in done.translations));
  assert.equal(done.translations["en-IN"], `[en-IN] ${HEARD}`);
  assert.deepEqual(cardsFor("ajji")[0].starters["hi-IN"], []);
});

test("Sarvam answers without a translation: the original is not passed off as one", async () => {
  translate = () => Response.json({});
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
  assert.ok(!("en-IN" in done.translations));
  assert.ok(!("hi-IN" in done.translations));
  assert.equal(done.translations["kn-IN"], HEARD); // her own language, so not a translation
});

test("only English and the family's languages are translated into", async () => {
  const wanted = new Set<string>(["en-IN", ...db.getFullState(FAMILY).members.map((m) => m.preferredLang)]);
  const asked = new Set<string>();
  translate = (b) => {
    asked.add(b.target_language_code);
    return Response.json({ translated_text: `[${b.target_language_code}] ${b.input}` });
  };
  await processNote(FAMILY, (await saveRecording()).id);
  wanted.delete("kn-IN"); // already in Kannada; opening lines still need it
  asked.delete("kn-IN");
  assert.deepEqual([...asked].sort(), [...wanted].sort());
});

test("a language outside our 11 keeps its code", async () => {
  stt = () => Response.json({ transcript: "میں ٹھیک ہوں", language_code: "ur-IN" });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.language, "ur-IN");
});

test("retry after a failure: status ready and one card, not two", async () => {
  stt = () => new Response("down", { status: 503 });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  assert.equal(db.getVoiceNote(FAMILY, note.id)!.status, "failed");

  stt = () => Response.json({ transcript: HEARD, language_code: "kn-IN" });
  assert.equal(db.restartVoiceNote(FAMILY, note.id), true);
  assert.equal(db.restartVoiceNote(FAMILY, note.id), false); // a double tap starts it once
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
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
  await processNote(FAMILY, note.id);
  assert.equal(db.getVoiceNote(FAMILY, note.id)!.status, "ready");
  const [card] = cardsFor("ajji");
  assert.equal(card.linkedNoteId, note.id);
  assert.equal(card.headline, "New note from Ajji");
  assert.equal(card.reason, ANALYSIS.nudgeReason);
});

test("a card that can't be saved leaves the note untouched and the database usable", async () => {
  const note = await saveRecording();
  const before = cardsFor("ajji");
  const broken = { id: "broken", memberId: "ajji", starters: {} } as unknown as CallNudge;
  assert.throws(() => db.finishVoiceNote(FAMILY, { ...note, status: "ready", originalTranscript: "x" }, broken));
  assert.equal(db.getVoiceNote(FAMILY, note.id)!.status, "processing");
  assert.deepEqual(cardsFor("ajji"), before);
  await processNote(FAMILY, note.id);
  assert.equal(db.getVoiceNote(FAMILY, note.id)!.status, "ready");
});

test("typed text with no key: ready with the typed words and nothing else added", async () => {
  delete process.env.SARVAM_API_KEY;
  const note = pendingNote({ originalTranscript: "Call me tonight", language: "en-IN" });
  db.insertPendingNote(FAMILY, note);
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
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
      db.deleteVoiceNote(FAMILY, note.id);
      return answer();
    };
    await processNote(FAMILY, note.id);
    assert.equal(db.getVoiceNote(FAMILY, note.id), null);
    assert.ok(!cardsFor("ajji").some((c) => c.linkedNoteId === note.id));
  }
});

test("deleting a note while it is being tried again takes its card along", async () => {
  clearCards("ajji");
  stt = () => new Response("down", { status: 503 });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  assert.equal(cardsFor("ajji")[0].linkedNoteId, note.id);
  db.restartVoiceNote(FAMILY, note.id);
  db.deleteVoiceNote(FAMILY, note.id);
  assert.ok(!cardsFor("ajji").some((c) => c.reason.includes("couldn't read")));
});

test("a note that can't be read leaves an uncleared card about a real note alone", async () => {
  const worry = await saveRecording();
  await processNote(FAMILY, worry.id);
  stt = () => new Response("down", { status: 503 });
  const failed = await saveRecording();
  await processNote(FAMILY, failed.id);
  assert.equal(db.getVoiceNote(FAMILY, failed.id)!.status, "failed");
  assert.deepEqual(cardsFor("ajji").map((c) => c.linkedNoteId), [worry.id]);

  clearCards("ajji");
  db.restartVoiceNote(FAMILY, failed.id);
  await processNote(FAMILY, failed.id);
  assert.deepEqual(cardsFor("ajji").map((c) => c.linkedNoteId), [failed.id]);
});

test("a note stuck for over 5 minutes becomes interrupted and can be tried again; a fresh one is left alone", async () => {
  clearCards("ajji");
  const stuck = await saveRecording();
  const fresh = await saveRecording();
  setStarted(stuck.id, 6);
  setStarted(fresh.id, 4);
  const state = db.getFullState(FAMILY);
  const now = (id: string) => state.notes.find((n) => n.id === id)!;
  assert.equal(now(stuck.id).status, "failed");
  assert.equal(now(stuck.id).failReason, "interrupted");
  assert.equal(now(fresh.id).status, "processing");
  assert.deepEqual(cardsFor("ajji").map((c) => c.linkedNoteId), [stuck.id]);

  assert.equal(db.restartVoiceNote(FAMILY, stuck.id), true);
  db.getFullState(FAMILY); // the clock started again, so this must not fail it
  assert.equal(db.getVoiceNote(FAMILY, stuck.id)!.status, "processing");
  await processNote(FAMILY, stuck.id);
  assert.equal(db.getVoiceNote(FAMILY, stuck.id)!.status, "ready");
});

test("trying a stuck note again works even if no screen has loaded since", async () => {
  const stuck = await saveRecording();
  assert.equal(db.restartVoiceNote(FAMILY, stuck.id), false);
  setStarted(stuck.id, 6);
  assert.equal(db.restartVoiceNote(FAMILY, stuck.id), true);
});

test("a late answer from a stuck run changes nothing, before or after a retry", async () => {
  for (const late of [
    () => Response.json({ transcript: "late words", language_code: "kn-IN" }),
    () => new Response("down", { status: 503 }),
  ]) {
    clearCards("ajji");
    const note = await saveRecording();
    let answer!: (r: Response) => void;
    stt = () => new Promise<Response>((resolve) => (answer = resolve));
    const firstRun = processNote(FAMILY, note.id);
    setStarted(note.id, 6);
    db.getFullState(FAMILY);
    assert.equal(db.getVoiceNote(FAMILY, note.id)!.failReason, "interrupted");

    db.restartVoiceNote(FAMILY, note.id);
    answer(late()); // the first run ends while the second is still going
    await firstRun;
    assert.equal(db.getVoiceNote(FAMILY, note.id)!.status, "processing");

    stt = () => Response.json({ transcript: HEARD, language_code: "kn-IN" });
    await processNote(FAMILY, note.id);
    const done = db.getVoiceNote(FAMILY, note.id)!;
    assert.equal(done.status, "ready");
    assert.equal(done.originalTranscript, HEARD);
    assert.deepEqual(cardsFor("ajji").map((c) => c.linkedNoteId), [note.id]);
  }
});

test("audio keeps its real extension and type", async () => {
  for (const [name, type, ext, served] of [
    ["a.flac", "audio/flac", ".flac", "audio/flac"],
    ["a.flac", "", ".flac", "audio/flac"],
    ["a.3gp", "audio/3gpp", ".3gp", "audio/3gpp"],
    ["a.3gp", "video/3gpp", ".3gp", "audio/3gpp"],
    ["a.mp4", "video/mp4", ".mp4", "audio/mp4"],
    ["a.mp4", "", ".mp4", "audio/mp4"],
  ]) {
    const { url } = await storage.saveUploadedMedia("notes", new Blob(["x"], { type }), name);
    assert.equal(path.extname(url), ext);
    assert.equal(storage.resolveMediaUrl(url)?.contentType, served);
  }
});

// These two need a fresh process, because the check runs once when the database is first opened.
function inNewProcess(dir: string, code: string): string {
  return execFileSync(
    process.execPath,
    ["--import", "tsx", "-e", `const FAMILY = "${FAMILY}"; const db = require("./src/lib/db.ts"); ${code}`],
    { env: { ...process.env, DATA_DIR: dir }, encoding: "utf8" }
  );
}

test("row left processing by a crash becomes failed with reason interrupted", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-crash-"));
  const note = pendingNote();
  inNewProcess(
    dir,
    `const c = db.getFullState(FAMILY).nudges.find((n) => n.memberId === "ajji");
     db.logFamilyCall(FAMILY, { memberId: "ajji", nudgeId: c.id, called: true });
     db.insertPendingNote(FAMILY, ${JSON.stringify(note)});`
  );
  const out = inNewProcess(
    dir,
    `const s = db.getFullState(FAMILY);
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
  inNewProcess(dir, "db.getFullState(FAMILY);");
  const old = new DatabaseSync(path.join(dir, "kaapi-and-call.db"));
  old.exec("ALTER TABLE voice_notes DROP COLUMN status; ALTER TABLE voice_notes DROP COLUMN fail_reason; ALTER TABLE voice_notes DROP COLUMN processing_started_at;");
  old.close();
  const out = inNewProcess(
    dir,
    "console.log(JSON.stringify(db.getFullState(FAMILY).notes.map((n) => n.status)));"
  );
  const statuses = JSON.parse(out) as string[];
  assert.ok(statuses.length > 0);
  assert.ok(statuses.every((s) => s === "ready"));
});
