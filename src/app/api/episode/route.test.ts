import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, mock, test } from "node:test";
import { NextRequest } from "next/server";
import type { SupportedLang, VoiceNote } from "@/lib/types";

let db: typeof import("@/lib/db");
let POST: typeof import("./route").POST;
let prompts: string[] = [];
let cookie: string;
const FAMILY = "fam-kaapi-default"; // the sample family

before(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-episode-"));
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    prompts.push(String(init?.body));
    return Response.json({ choices: [{ message: { content: '{"title":"T","segments":[]}' } }] });
  }) as typeof fetch;
  db = await import("@/lib/db");
  cookie = `kc_session=${db.createLink(FAMILY, "diya", "caller")}`;
  // Making a show is switched off for everyone until Task 13. These tests keep what it does then.
  const features = require.resolve("@/lib/features");
  await import("@/lib/features");
  require.cache[features]!.exports = { canUse: () => true };
  ({ POST } = await import("./route"));
});

const make = (language = "en-IN") =>
  POST(
    new NextRequest("http://localhost/api/episode", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ language, synthesizeAudio: false }),
    }),
    { params: Promise.resolve({}) }
  );

const empty: VoiceNote = {
  id: "",
  memberId: "ajji",
  createdAt: new Date().toISOString(),
  durationSec: 0,
  language: "en-IN" as SupportedLang,
  originalTranscript: "",
  englishSummary: "",
  translations: {},
  mood: "",
  urgency: "soon",
  sourceLabel: "mic",
  sourceMode: "live",
  status: "processing",
};

test("nothing real to say: a clear error, no AI call and no saved show", async () => {
  for (const n of db.getFullState(FAMILY).notes) db.deleteVoiceNote(FAMILY, n.id);
  const unread = { ...empty, id: crypto.randomUUID() };
  db.insertPendingNote(FAMILY, unread);
  db.failVoiceNote(FAMILY, unread.id, "service");
  const shows = db.getFullState(FAMILY).episodes.length;
  for (const key of ["fake-key-for-tests", ""]) {
    process.env.SARVAM_API_KEY = key;
    const res = await make();
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /no notes/i);
  }
  assert.deepEqual(prompts, []);
  assert.equal(db.getFullState(FAMILY).episodes.length, shows);
});

test("a note without a summary is read out in its own words, and the count matches", async () => {
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  const note = { ...empty, id: crypto.randomUUID(), originalTranscript: "I planted jasmine today" };
  db.insertPendingNote(FAMILY, note);
  db.finishVoiceNote(FAMILY, note, null);
  const { episode } = await (await make()).json();
  assert.match(prompts[0], /I planted jasmine today/);
  assert.match(episode.subtitle, /^1 voices/);
});

test("a part that couldn't be translated is never read out in the wrong language", async () => {
  mock.method(console, "error", () => {});
  mock.method(console, "warn", () => {});
  const shows = db.getFullState(FAMILY).episodes.length;
  // Without a key, the only note has no Hindi, so there is nothing to read
  process.env.SARVAM_API_KEY = "";
  assert.equal((await make("hi-IN")).status, 400);
  // With one, the script came back in English and translating it fails
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  globalThis.fetch = (async (url: unknown) =>
    String(url).endsWith("/translate")
      ? new Response("secret words", { status: 500 })
      : Response.json({
          choices: [{ message: { content: '{"title":"T","segments":[{"role":"host","text":"Hello family"}]}' } }],
        })) as typeof fetch;
  const res = await make("hi-IN");
  assert.equal(res.status, 500);
  assert.doesNotMatch((await res.json()).error, /secret|Translate/);
  assert.equal(db.getFullState(FAMILY).episodes.length, shows);
});
