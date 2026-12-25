import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, beforeEach, mock, test } from "node:test";
import "next/dist/server/node-environment-baseline"; // before next/server, as Next's own server does
import { NextRequest } from "next/server";

let POST: typeof import("../app/api/translate/route").POST;
let cookie = "";
let asked = 0;
let sarvam: () => Response;

before(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-translate-"));
  const db = await import("./db");
  const loaded = await import("../app/api/translate/route");
  POST = loaded.POST ?? (loaded as unknown as { default: typeof loaded }).default.POST;
  const asha = db.createFamily({ name: "A", memberName: "Asha", preferredLang: "en-IN", timezone: "" });
  cookie = db.createLink(asha.familyId, asha.memberId, "caller");
});

beforeEach(() => {
  mock.method(console, "warn", () => {});
  mock.method(console, "error", () => {});
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  asked = 0;
  sarvam = () => Response.json({ translated_text: "नमस्ते" });
  globalThis.fetch = (async () => {
    asked++;
    return sarvam();
  }) as typeof fetch;
});

async function translate(body: unknown) {
  const req = new NextRequest("http://internal.test/api/translate", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `kc_session=${cookie}` },
    body: JSON.stringify(body),
  });
  const res = await POST(req, { params: Promise.resolve({}) });
  return { status: res.status, ...((await res.json()) as { translatedText?: string; error?: string }) };
}
const hello = { text: "secret hello", sourceLang: "en-IN", targetLang: "hi-IN" };

test("a real translation comes back", async () => {
  const got = await translate(hello);
  assert.deepEqual([got.status, got.translatedText], [200, "नमस्ते"]);
});

test("without a key it says it can't, and never returns the original", async () => {
  delete process.env.SARVAM_API_KEY;
  const got = await translate(hello);
  assert.deepEqual([got.status, got.translatedText, asked], [503, undefined, 0]);
  assert.ok(got.error);
});

test("a failed translation gives a plain sentence, not what Sarvam said", async () => {
  for (const bad of [
    () => new Response("Mayura broke on: secret hello", { status: 500 }),
    () => Response.json({ translated_text: "" }),
    () => Response.json({ translated_text: "secret hello" }), // handed back as it was
  ]) {
    sarvam = bad;
    const got = await translate(hello);
    assert.deepEqual([got.status, got.translatedText], [502, undefined]);
    assert.ok(got.error);
    assert.doesNotMatch(got.error, /secret|Mayura|Translate|\d/);
  }
});

test("the same language in and out returns the text, with or without a key", async () => {
  const same = { text: "नमस्ते", sourceLang: "hi-IN", targetLang: "hi-IN" };
  assert.equal((await translate(same)).translatedText, "नमस्ते");
  delete process.env.SARVAM_API_KEY;
  assert.equal((await translate(same)).translatedText, "नमस्ते");
  assert.equal(asked, 0);
});

test("a request it can't use is refused before anything is spent", async () => {
  for (const body of [{}, { text: " " }, { text: 5 }, { ...hello, targetLang: "fr-FR" }, { ...hello, targetLang: 5 }]) {
    const got = await translate(body);
    assert.equal(got.status, 400, JSON.stringify(body));
    assert.ok(got.error);
  }
  assert.equal(asked, 0);
});
