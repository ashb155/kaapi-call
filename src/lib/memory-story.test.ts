import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, beforeEach, mock, test } from "node:test";
import { call } from "./call-route.fixture";
import { MEMORY_QUESTION } from "./memory-text";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-story-"));
const HEARD = "ಮಳೆ ಬಂದಾಗ ಅಮ್ಮ ದೋಸೆ ಮಾಡುತ್ತಿದ್ದರು.";
const ENGLISH = "When it rained, Amma made dosa.";
let db: typeof import("./db");
let cookie = "";
let familyId = "";
let ajji = "";
let sarvam: string[] = [];
let heard = HEARD;
let broken: string[] = []; // endings of Sarvam addresses that answer 500
let meanwhile: (() => unknown) | undefined; // happens while Sarvam listens

before(async () => {
  process.env.DATA_DIR = dataDir;
  db = await import("./db");
});

beforeEach(async () => {
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  sarvam = [];
  heard = HEARD;
  broken = [];
  meanwhile = undefined;
  mock.method(console, "warn", () => {});
  mock.method(console, "error", () => {});
  globalThis.fetch = (async (url: unknown) => {
    const u = String(url);
    sarvam.push(u);
    if (broken.some((end) => u.endsWith(end))) return new Response("secret detail", { status: 500 });
    if (u.endsWith("/speech-to-text")) {
      await meanwhile?.();
      return Response.json({ transcript: heard, language_code: "kn-IN" });
    }
    if (u.endsWith("/translate")) return Response.json({ translated_text: ENGLISH });
    throw new Error(`Unexpected request to ${u}`);
  }) as typeof fetch;
  // A new family each time, so one test's readings don't count in another's
  const res = await call("api/families", { json: { familyName: "F", myName: "Me", language: "en-IN", timezone: "Europe/London" } });
  cookie = /^kc_session=([^;]+)/.exec(res.headers.get("set-cookie")!)![1];
  familyId = db.sessionForToken(cookie)!.familyId;
  ajji = (await (await call("api/members", { cookie, json: { name: "Ajji", role: "elder", preferredLang: "kn-IN" } })).json()).member.id;
});

const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])], { type: "image/png" });
const recording = () => new Blob(["fake audio"], { type: "audio/webm" });
const create = (form: Record<string, string | Blob> = {}) =>
  call("api/memory", { cookie, form: { title: "Terrace", memberId: ajji, ...form } });
const card = () => db.getFullState(familyId).memories[0];
const filesIn = (kind: string) => {
  const folder = path.join(dataDir, "media", kind);
  return fs.existsSync(folder) ? fs.readdirSync(folder).length : 0;
};
const ID = "a".repeat(32);
const tell = (form: Record<string, string | Blob> = {}) =>
  call("api/memory-story", { cookie, form: { memoryId: card().id, id: ID, file: recording(), ...form } });
const retry = () => call("api/memory-story", { cookie, form: { memoryId: card().id, retry: "1" } });

test("a title-only card has the fixed question, nothing made up, and costs nothing", async () => {
  assert.equal((await create()).status, 200);
  const saved = card();
  assert.deepEqual([saved.yearLabel, saved.placeLabel, saved.imageUrl, saved.docAiStatus], ["", "", undefined, "skipped"]);
  assert.deepEqual(saved.interviewPrompt, MEMORY_QUESTION);
  assert.equal(Object.keys(MEMORY_QUESTION).length, 11);
  assert.deepEqual(sarvam, []);
});

test("a card needs a short title and a real picture", async () => {
  const bad: [Record<string, string | Blob>, number][] = [
    [{ title: "  " }, 400],
    [{ title: "x".repeat(121) }, 400],
    [{ file: new Blob(["<svg/>"], { type: "image/png" }) }, 400],
    [{ file: new Blob(["%PDF-1.7"], { type: "application/pdf" }) }, 400],
    [{ file: new Blob([new Uint8Array(15 * 1024 * 1024 + 1)]) }, 413],
    [{ memberId: "nobody" }, 404],
  ];
  const before = filesIn("memories");
  for (const [form, status] of bad) assert.equal((await create(form)).status, status);
  assert.equal(db.getFullState(familyId).memories.length, 0);
  assert.equal(filesIn("memories"), before);
});

test("a photo goes to Sarvam only when ticked, and a failed reading keeps the card without any text", async () => {
  await create({ file: png() });
  assert.deepEqual(sarvam, []);
  broken = ["/parse"];
  const res = await create({ file: png(), hasTextHint: "true" });
  assert.equal(res.status, 200);
  assert.match((await res.json()).reason, /couldn't be read/);
  const ticked = db.getFullState(familyId).memories.find((m) => m.docAiStatus === "failed")!;
  assert.ok(ticked.imageUrl);
  assert.equal(ticked.extractedText, undefined);
});

test("a story keeps the recording, its words and only real translations", async () => {
  await create();
  assert.equal((await tell()).status, 200);
  const saved = card();
  assert.deepEqual([saved.storyTranscript, saved.storyLanguage, saved.storyId], [HEARD, "kn-IN", ID]);
  assert.deepEqual(saved.storyTranslations, { "en-IN": ENGLISH, "kn-IN": HEARD });
  assert.ok(saved.storyAudioUrl);
});

test("a failed translation is left out, never replaced by the transcript", async () => {
  await create();
  broken = ["/translate"];
  await tell();
  assert.deepEqual(card().storyTranslations, { "kn-IN": HEARD });
});

test("when it can't be read the recording stays, and retry reads that same one", async () => {
  await create();
  broken = ["/speech-to-text"];
  const res = await tell();
  assert.equal(res.status, 200);
  const { reason } = await res.json();
  assert.match(reason, /recording is saved/);
  assert.doesNotMatch(reason, /secret|500/);
  const url = card().storyAudioUrl;
  assert.ok(url);
  assert.equal(card().storyTranscript, undefined);

  broken = [];
  delete process.env.SARVAM_API_KEY;
  assert.match((await (await retry()).json()).reason, /can't read recordings/);
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  heard = "";
  assert.match((await (await retry()).json()).reason, /couldn't hear/);
  heard = HEARD;
  await retry();
  assert.deepEqual([card().storyTranscript, card().storyAudioUrl], [HEARD, url]);
});

test("a resend is saved once, and another recording never overwrites a story", async () => {
  await create();
  const before = filesIn("stories");
  await tell();
  const paid = sarvam.length;
  assert.equal((await tell()).status, 200);
  assert.equal((await tell({ id: "b".repeat(32) })).status, 409);
  assert.equal(filesIn("stories"), before + 1);
  assert.equal(sarvam.length, paid);
});

test("no recording saves nothing", async () => {
  await create();
  assert.equal((await tell({ file: new Blob([]) })).status, 400);
  assert.equal(card().storyAudioUrl, undefined);
});

test("a card deleted while Sarvam listens leaves no file", async () => {
  await create();
  const before = filesIn("stories");
  const id = card().id;
  meanwhile = () => call("api/memory/[id]", { cookie, method: "DELETE", params: { id } });
  await tell();
  assert.equal(db.getFullState(familyId).memories.length, 0);
  assert.equal(filesIn("stories"), before);
});

test("20 readings a day for each family, and the recording is kept after that", async () => {
  await create();
  const session = db.sessionForToken(cookie)!;
  for (let i = 0; i < 20; i++) assert.equal(db.spendInSample(familyId, "memories", 1), null);
  const res = await tell();
  assert.match((await res.json()).reason, /20 readings/);
  assert.ok(card().storyAudioUrl);
  assert.deepEqual(sarvam, []);
  const { overBudget } = await import("./sample-budget");
  assert.equal(overBudget(session, "memories")?.status, 429);
  assert.equal(overBudget(session, "notes"), null);
  // Sample demo now allows up to 5 memory readings before returning 429
  const sampleSession = { ...session, familyId: `sample-${familyId}`, kind: "sample" as const };
  for (let i = 0; i < 5; i++) assert.equal(overBudget(sampleSession, "memories"), null);
  assert.equal(overBudget(sampleSession, "memories")?.status, 429);
});

test("deleting a card, or its person, takes the photo, recording and clips", async () => {
  for (const remove of [
    () => call("api/memory/[id]", { cookie, method: "DELETE", params: { id: card().id } }),
    () => call("api/members/[id]", { cookie, method: "DELETE", params: { id: ajji } }),
  ]) {
    await create({ file: png() });
    await tell();
    db.setCachedTtsUrl(familyId, `clip-${card().id}`, "kn-IN", HEARD, "/api/media/tts/none.wav");
    const { imageUrl, storyAudioUrl } = card();
    assert.equal((await remove()).status, 200);
    assert.equal(db.getFullState(familyId).memories.length, 0);
    assert.equal(db.getCachedTtsUrl(familyId, `clip-${ajji}`), null);
    for (const url of [imageUrl!, storyAudioUrl!]) assert.ok(!fs.existsSync(path.join(dataDir, "media", ...url.split("/").slice(3))), url);
    assert.ok(!db.mediaBelongsTo(familyId, "/api/media/tts/none.wav"));
  }
});
