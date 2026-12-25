import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, test } from "node:test";
import type { NextRequest } from "next/server";
import type { SupportedLang, VoiceNote } from "@/lib/types";

let db: typeof import("@/lib/db");
let POST: typeof import("./route").POST;
let prompts: string[] = [];

before(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-episode-"));
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    prompts.push(String(init?.body));
    return Response.json({ choices: [{ message: { content: '{"title":"T","segments":[]}' } }] });
  }) as typeof fetch;
  db = await import("@/lib/db");
  ({ POST } = await import("./route"));
});

const make = () =>
  POST(
    new Request("http://localhost/api/episode", {
      method: "POST",
      body: JSON.stringify({ language: "en-IN", synthesizeAudio: false }),
    }) as NextRequest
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
  for (const n of db.getFullState().notes) db.deleteVoiceNote(n.id);
  const unread = { ...empty, id: crypto.randomUUID() };
  db.insertPendingNote(unread);
  db.failVoiceNote(unread.id, "service");
  const shows = db.getFullState().episodes.length;
  for (const key of ["fake-key-for-tests", ""]) {
    process.env.SARVAM_API_KEY = key;
    const res = await make();
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /no notes/i);
  }
  assert.deepEqual(prompts, []);
  assert.equal(db.getFullState().episodes.length, shows);
});

test("a note without a summary is read out in its own words, and the count matches", async () => {
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  const note = { ...empty, id: crypto.randomUUID(), originalTranscript: "I planted jasmine today" };
  db.insertPendingNote(note);
  db.finishVoiceNote(note, {
    id: crypto.randomUUID(),
    memberId: "ajji",
    urgency: "today",
    headline: "New note from Ajji",
    reason: "",
    bestWindow: "",
    starters: { "en-IN": [], "hi-IN": [], "kn-IN": [] },
    sourceMode: "live",
  });
  const { episode } = await (await make()).json();
  assert.match(prompts[0], /I planted jasmine today/);
  assert.match(episode.subtitle, /^1 voices/);
});
