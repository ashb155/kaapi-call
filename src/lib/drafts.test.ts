import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { canSend, draftOf, fetchAs, onlyWhile, saveDraft, type UnsentRecording } from "./drafts";

test("typed words stay with whoever typed them", () => {
  saveDraft("asha", "drop", "Amma fell yesterday");
  assert.equal(draftOf("diya", "drop"), "");
  assert.equal(draftOf("asha", "group"), "");
  assert.equal(draftOf("asha", "drop"), "Amma fell yesterday"); // still there when she comes back
  saveDraft("asha", "drop", "");
  assert.equal(draftOf("asha", "drop"), "");
});

test("a recording can be sent only by whoever made it", () => {
  const recording = { meId: "asha", memberId: "amma" } as UnsentRecording;
  assert.equal(canSend(recording, "asha"), true);
  assert.equal(canSend(recording, "diya"), false);
  assert.equal(canSend(recording, "amma"), false); // the speaker isn't the sender
});

test("a request says whose it is, and keeps its own headers", async () => {
  const seen: RequestInit[] = [];
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    seen.push(init);
    return new Response();
  }) as typeof fetch;
  await fetchAs("asha", "/api/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const headers = new Headers(seen[0].headers);
  assert.equal(headers.get("x-kaapi-me"), "asha");
  assert.equal(headers.get("content-type"), "application/json");
  assert.deepEqual([seen[0].method, seen[0].body], ["POST", "{}"]);
});

test("a late reply is ignored once the person has changed, or their link has stopped", () => {
  let current: string | null = "asha";
  const shown: string[] = [];
  const show = onlyWhile("asha", () => current, (text: string) => shown.push(text));
  show("hers");
  current = "diya";
  show("late");
  current = null;
  show("later");
  assert.deepEqual(shown, ["hers"]);
});

test("no component sends anything without saying whose it is", () => {
  const dir = path.join(__dirname, "..", "components");
  for (const file of fs.readdirSync(dir)) {
    const bare = fs.readFileSync(path.join(dir, file), "utf8").match(/\bfetch\(\s*["'`]\/api\/[^"'`]*/g) ?? [];
    // The two that find out who this is, or make someone new
    const allowed = bare.filter((f) => !/\/api\/(state|families)$/.test(f));
    assert.deepEqual(allowed, [], file);
  }
});

test("every tab and sheet starts again for a new person", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "components", "KaapiCallApp.tsx"), "utf8");
  const used = app.match(/<\w+(Tab|Sheet)\n/g) ?? [];
  const keyed = app.match(/<React\.Fragment key=\{session\.memberId\}>.*?<\/React\.Fragment>/gs) ?? [];
  assert.equal(used.length, 6);
  assert.deepEqual(keyed.join().match(/<\w+(Tab|Sheet)\n/g), used);
  // Two neighbours with the same key would leave the last person's sheet on screen
  assert.equal(app.split("key={session.memberId}").length - 1, keyed.length);
});
