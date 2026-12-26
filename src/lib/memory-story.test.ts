import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, beforeEach, mock, test } from "node:test";
import { call } from "./call-route.fixture";

// Nobody may add a story yet (see features.ts), so the route is tested as it will be once they can.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-story-"));
const HEARD = "ಮಳೆ ಬಂದಾಗ ಅಮ್ಮ ದೋಸೆ ಮಾಡುತ್ತಿದ್ದರು.";
let db: typeof import("./db");
let cookie = "";
let sarvamCalls = 0;
let heard = HEARD;

before(async () => {
  process.env.DATA_DIR = dataDir;
  const features = require.resolve("./features");
  require.cache[features] = { id: features, filename: features, loaded: true, exports: { canUse: () => true } } as never;
  db = await import("./db");
  const { familyId, memberId } = db.getSampleVisitor();
  cookie = db.createLink(familyId, memberId, "caller");
});

beforeEach(() => {
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  sarvamCalls = 0;
  heard = HEARD;
  mock.method(console, "warn", () => {});
  globalThis.fetch = (async (url: unknown) => {
    sarvamCalls++;
    return String(url).endsWith("/speech-to-text")
      ? Response.json({ transcript: heard, language_code: "kn-IN" })
      : Response.json({ translated_text: "When it rained, Amma made dosa." });
  }) as typeof fetch;
});

const MEMORY = "mem-terrace-2009"; // the sample photo without a story
const story = () => db.getFullState(db.SAMPLE_FAMILY_ID).memories.find((m) => m.id === MEMORY)!;
const folder = path.join(dataDir, "media", "stories");
const files = () => (fs.existsSync(folder) ? fs.readdirSync(folder).length : 0);
const send = (form: Record<string, string | Blob>) => call("api/memory-story", { cookie, form: { memoryId: MEMORY, ...form } });
const recording = () => new Blob(["fake audio"], { type: "audio/webm" });

test("no recording saves nothing, with or without a key, whatever else is sent", async () => {
  const before = story();
  for (const key of ["fake-key-for-tests", ""]) {
    process.env.SARVAM_API_KEY = key;
    const forms: Record<string, string | Blob>[] = [{ language: "kn-IN" }, { language: "hi-IN", demoText: "Nobody said this." }, { file: new Blob([]) }];
    for (const form of forms) {
      const res = await send(form);
      assert.equal(res.status, 400);
      assert.match((await res.json()).error, /nothing was saved/i);
    }
  }
  assert.deepEqual(story(), before);
  assert.deepEqual([files(), sarvamCalls], [0, 0]);
});

test("no key: a recording gets no story made up for it", async () => {
  delete process.env.SARVAM_API_KEY;
  const before = story();
  const res = await send({ file: recording(), language: "kn-IN" });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /nothing was saved/i);
  assert.deepEqual(story(), before);
  assert.deepEqual([files(), sarvamCalls], [0, 0]);
});

test("a recording with no words in it gets no story", async () => {
  heard = "";
  const before = story();
  assert.equal((await send({ file: recording(), demoText: "Nobody said this." })).status, 400);
  assert.deepEqual(story(), before);
});

test("a real story is what was said", async () => {
  assert.equal((await send({ file: recording(), language: "unknown" })).status, 200);
  const saved = story();
  assert.deepEqual([saved.storyTranscript, saved.storyLanguage, saved.sourceMode], [HEARD, "kn-IN", "live"]);
  assert.ok(saved.storyAudioUrl);
});
