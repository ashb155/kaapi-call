import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { before, beforeEach, mock, test } from "node:test";
import type { SupportedLang, VoiceNote } from "./types";

const FAMILY = "fam-kaapi-default"; // the sample family

// Sarvam is never called: every request goes to these fakes.
const HEARD = "ನಿನ್ನೆ ಸ್ವಲ್ಪ ಎದೆ ನೋವಿತ್ತು, ಈಗ ಪರವಾಗಿಲ್ಲ.";
const ANALYSIS = {
  englishSummary: "Her chest hurt a little yesterday.",
  mood: "worried",
};
const PAST_WORRY = { worry: { noul: 0.9 }, over: { noul: 0.9 }, call: { noul: 0.1 }, body: { noul: 0 } };
type Fake = (body: Record<string, string>) => Response | Promise<Response>;
let stt: Fake;
let chat: Fake;
let prism: Fake;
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
  mock.method(console, "warn", () => {});
  calls = [];
  stt = () => Response.json({ transcript: HEARD, language_code: "kn-IN" });
  chat = () => chatSays(ANALYSIS);
  prism = () => Response.json({ answers: PAST_WORRY });
  translate = (b) => Response.json({ translated_text: `[${b.target_language_code}] ${b.input}` });
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith("/speech-to-text")) return stt({});
    const body = JSON.parse(String(init?.body));
    if (u.endsWith("/systemone")) return prism(body);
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

// Diya looks at Radar; there is one card for everyone else
const cardFor = (memberId: string) => db.getFullState(FAMILY, "diya").radar.find((c) => c.memberId === memberId)!;
/** "We spoke", so nothing said before it counts any more. */
async function clearCards(memberId: string) {
  await new Promise((resolve) => setTimeout(resolve, 5)); // a call clears only what is older
  db.logCall(FAMILY, "diya", memberId, "spoke");
}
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
  await clearCards("ajji");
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
  const { note, done: finished } = await receiveNote(FAMILY, "diya", {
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
  const card = cardFor("ajji");
  assert.deepEqual([card.noteId, card.group, card.callNow, card.quote], [note.id, "worry", false, HEARD]);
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

test("speech to text returns 503: status failed, reason service, and a card that says it wasn't read", async () => {
  await clearCards("ajji");
  stt = () => new Response("down", { status: 503 });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const failed = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.failReason, "service");
  const card = cardFor("ajji");
  assert.deepEqual([card.group, card.unread, card.noteId, card.quote], ["wants_call", true, note.id, null]);
});

test("empty transcript: status failed, reason no_speech", async () => {
  stt = () => Response.json({ transcript: "  ", language_code: "kn-IN" });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const failed = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.failReason, "no_speech");
});

test('the summary fails after speech works: status ready, exactly what Sarvam heard, summary ""', async () => {
  await clearCards("ajji");
  chat = () => new Response("down", { status: 500 });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.originalTranscript, HEARD);
  assert.equal(done.englishSummary, "");
  assert.equal(done.mood, "");
  assert.equal(cardFor("ajji").quote, HEARD); // Radar doesn't need the summary
});

test("Prism fails: the note is ready, asks for a call and has no quote", async () => {
  await clearCards("ajji");
  prism = () => new Response("down", { status: 500 });
  const note = await saveRecording();
  await processNote(FAMILY, note.id);
  assert.equal(db.getVoiceNote(FAMILY, note.id)!.status, "ready");
  const card = cardFor("ajji");
  assert.deepEqual([card.group, card.unread, card.noteId, card.quote], ["wants_call", false, note.id, null]);
});

test("the slowest possible note still ends inside the 5 minutes", async () => {
  // Each request takes as long as its own time limit allows, then the backup model is asked
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  try {
    const seconds = (n: number) => new Promise<void>((resolve) => setTimeout(resolve, n * 1000));
    const slow = (n: number, first: () => boolean, answer: Fake): Fake => async (b) => {
      await seconds(n);
      if (first()) throw new DOMException("timed out", "TimeoutError");
      return answer(b);
    };
    const note = await saveRecording();
    const started = Date.now();
    stt = slow(180, () => false, () => Response.json({ transcript: "It rained. My chest hurts.", language_code: "kn-IN" }));
    prism = slow(25, () => false, () => Response.json({ answers: PAST_WORRY }));
    chat = (b) => slow(25, () => b.model === "sarvam-105b-conversations", () => chatSays({ sentence: 2 }))(b);
    translate = (b) => slow(15, () => b.model === "mayura:v1", () => Response.json({ translated_text: `[${b.target_language_code}] ${b.input}` }))(b);
    let done = false;
    const run = processNote(FAMILY, note.id).then(() => (done = true));
    while (!done) {
      mock.timers.tick(1000);
      await new Promise((resolve) => setImmediate(resolve));
      assert.ok(Date.now() - started < 300_000, "still reading after 5 minutes");
    }
    await run;
    assert.ok(Date.now() - started >= 285_000);
    const read = db.getVoiceNote(FAMILY, note.id)!;
    assert.equal(read.quoteTranslations!["en-IN"], "[en-IN] My chest hurts.");
  } finally {
    mock.timers.reset();
  }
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
  wanted.delete("kn-IN"); // already in Kannada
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

test("retry after a failure: status ready, and the card has her words", async () => {
  await clearCards("ajji");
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
  const card = cardFor("ajji");
  assert.deepEqual([card.noteId, card.unread, card.quote], [note.id, false, HEARD]);
});

test("typed text with no key: ready with the typed words and nothing else added", async () => {
  await clearCards("ajji");
  delete process.env.SARVAM_API_KEY;
  const note = pendingNote({ originalTranscript: "Call me tonight", language: "en-IN" });
  db.insertPendingNote(FAMILY, note);
  await processNote(FAMILY, note.id);
  const done = db.getVoiceNote(FAMILY, note.id)!;
  assert.equal(done.status, "ready");
  assert.equal(done.originalTranscript, "Call me tonight");
  assert.equal(done.englishSummary, "");
  assert.deepEqual(Object.values(done.translations).filter((t) => t !== "Call me tonight"), []);
  assert.deepEqual([cardFor("ajji").group, cardFor("ajji").noteId], ["wants_call", note.id]);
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
    assert.notEqual(cardFor("ajji").noteId, note.id);
  }
});

test("a note that can't be read doesn't hide an uncleared worry, and shows once that is cleared", async () => {
  await clearCards("ajji");
  const worry = await saveRecording();
  await processNote(FAMILY, worry.id);
  stt = () => new Response("down", { status: 503 });
  const failed = await saveRecording();
  await processNote(FAMILY, failed.id);
  assert.equal(db.getVoiceNote(FAMILY, failed.id)!.status, "failed");
  assert.equal(cardFor("ajji").noteId, worry.id);
  db.deleteVoiceNote(FAMILY, worry.id);
  assert.equal(cardFor("ajji").noteId, failed.id);
  db.deleteVoiceNote(FAMILY, failed.id);
  assert.equal(cardFor("ajji").noteId, null);
});

test("a note stuck for over 5 minutes becomes interrupted and can be tried again; a fresh one is left alone", async () => {
  await clearCards("ajji");
  const stuck = await saveRecording();
  const fresh = await saveRecording();
  setStarted(stuck.id, 6);
  setStarted(fresh.id, 4);
  const state = db.getFullState(FAMILY);
  const now = (id: string) => state.notes.find((n) => n.id === id)!;
  assert.equal(now(stuck.id).status, "failed");
  assert.equal(now(stuck.id).failReason, "interrupted");
  assert.equal(now(fresh.id).status, "processing");
  assert.equal(cardFor("ajji").noteId, stuck.id);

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
    await clearCards("ajji");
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
    assert.equal(cardFor("ajji").noteId, note.id);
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
  const note = pendingNote({ createdAt: new Date(Date.now() + 60_000).toISOString() }); // after the call
  inNewProcess(
    dir,
    `db.logCall(FAMILY, "diya", "ajji", "spoke");
     db.insertPendingNote(FAMILY, ${JSON.stringify(note)});`
  );
  const out = inNewProcess(
    dir,
    `const s = db.getFullState(FAMILY, "diya");
     console.log(JSON.stringify({
       note: s.notes.find((n) => n.id === "${note.id}"),
       card: s.radar.find((c) => c.memberId === "ajji"),
     }));`
  );
  const after = JSON.parse(out);
  assert.equal(after.note.status, "failed");
  assert.equal(after.note.failReason, "interrupted");
  assert.deepEqual([after.card.unread, after.card.noteId], [true, note.id]);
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
