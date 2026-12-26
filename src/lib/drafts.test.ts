import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { draftOf, fetchAs, oneAtATime, onlyWhile, saveDraft, whyFailed } from "./drafts";

test("typed words stay with whoever typed them", () => {
  saveDraft("asha", "drop", "Amma fell yesterday");
  assert.equal(draftOf("diya", "drop"), "");
  assert.equal(draftOf("asha", "group"), "");
  assert.equal(draftOf("asha", "drop"), "Amma fell yesterday"); // still there when she comes back
  saveDraft("asha", "drop", "");
  assert.equal(draftOf("asha", "drop"), "");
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

test("a lost connection is said plainly, and the server's own words are kept", async () => {
  const lost = new TypeError("Failed to fetch"); // what a phone says
  const page = await new Response("<html>502</html>").json().catch((err) => err);
  for (const err of [lost, page, "odd"]) {
    assert.equal(whyFailed(err, "Couldn't send."), "Couldn't send. Check your connection.");
  }
  assert.equal(whyFailed(new Error("The recording was empty."), "Couldn't send."), "The recording was empty.");
});

test("no page or component sends anything without saying whose it is", () => {
  const src = path.join(__dirname, "..");
  const files = ["app", "components"].flatMap((dir) =>
    fs
      .readdirSync(path.join(src, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => path.join(src, dir, file))
  );
  assert.ok(files.some((file) => file.endsWith(path.join("app", "start", "page.tsx"))));
  for (const file of files) {
    const bare = fs.readFileSync(file, "utf8").match(/\bfetch\(\s*["'`]\/api\/[^"'`]*/g) ?? [];
    // The two that find out who this is, or make someone new
    const wrong = bare.filter((f) => !/\/api\/(state|families)$/.test(f));
    assert.deepEqual(wrong, [], file);
  }
});

test("every tab and sheet starts again for a new person", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "components", "KaapiCallApp.tsx"), "utf8");
  const used = app.match(/<\w+(Tab|Sheet)\r?\n/g) ?? [];
  const keyed = app.match(/<React\.Fragment key=\{session\.memberId \+ visitor\}>.*?<\/React\.Fragment>/gs) ?? [];
  assert.equal(used.length, 6);
  assert.deepEqual(keyed.join().match(/<\w+(Tab|Sheet)\r?\n/g), used);
  // Two neighbours with the same key would leave the last person's sheet on screen
  assert.equal(app.split("key={session.memberId + visitor}").length - 1, keyed.length);
});

test("three taps in the same instant do one thing, and a later tap works again", async () => {
  const guard = oneAtATime();
  let done = 0;
  const tap = () => guard(async () => { await Promise.resolve(); done++; });
  await Promise.all([tap(), tap(), tap()]);
  assert.equal(done, 1);
  await assert.rejects(guard(async () => { throw new Error("no network"); }));
  await tap();
  assert.equal(done, 2);
});
