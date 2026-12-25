import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  canSend,
  draftOf,
  fetchAs,
  holdAudio,
  oneAtATime,
  onlyWhile,
  saveDraft,
  sendId,
  sentOk,
  whyFailed,
  type UnsentRecording,
} from "./drafts";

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

test("audio in the note sheet is kept exactly once if it wasn't sent, whichever comes first", () => {
  type Hold = ReturnType<typeof holdAudio<string>>;
  const kept = (...steps: ((hold: Hold) => void)[]) => {
    const list: string[] = [];
    const hold = holdAudio<string>((audio) => list.push(audio));
    hold.enter();
    hold.put("clip");
    steps.forEach((step) => step(hold));
    return list;
  };
  const start = (h: Hold) => h.sending();
  const refused = (h: Hold) => h.sent(false);
  const saved = (h: Hold) => h.sent(true);
  const leave = (h: Hold) => h.leave();

  assert.deepEqual(kept(leave), ["clip"], "never sent");
  assert.deepEqual(kept(start, refused, leave), ["clip"], "refused, then the switch");
  assert.deepEqual(kept(start, leave, refused), ["clip"], "the switch, then refused or the network failed");
  assert.deepEqual(kept(start, saved, leave), [], "saved, then the switch");
  assert.deepEqual(kept(start, leave, saved), [], "the switch, then saved");
  assert.deepEqual(kept(start, leave), [], "still being sent");
  assert.deepEqual(kept(start, refused), [], "the sheet is still open and shows it");
  assert.deepEqual(kept(start, refused, start, saved, leave), [], "saved the second time");
  assert.deepEqual(kept(leave, (h) => h.put("cut off")), ["clip", "cut off"], "a recording the switch cut off");
  // React runs this pair once more in development
  assert.deepEqual(kept((h) => h.put(null), leave, (h) => h.enter(), (h) => h.put("new")), []);
});

test("a recording in the note sheet is never replaced without being kept", () => {
  const list: string[] = [];
  const hold = holdAudio<string>((audio) => list.push(audio));
  hold.enter();
  hold.put("long story");
  hold.put("long story"); // the same one is not a replacement
  assert.deepEqual(list, []);
  hold.put("one second"); // a stray recording, or a chosen file
  assert.deepEqual(list, ["long story"]);
  hold.put(null); // Remove was tapped
  hold.put("next");
  hold.leave();
  assert.deepEqual(list, ["long story", "next"]);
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
  const keyed = app.match(/<React\.Fragment key=\{session\.memberId\}>.*?<\/React\.Fragment>/gs) ?? [];
  assert.equal(used.length, 6);
  assert.deepEqual(keyed.join().match(/<\w+(Tab|Sheet)\r?\n/g), used);
  // Two neighbours with the same key would leave the last person's sheet on screen
  assert.equal(app.split("key={session.memberId}").length - 1, keyed.length);
});

test("the same thing sent again has the same id, and anything else has a new one", () => {
  const audio = new Blob(["a"]);
  const first = sendId("asha", "recap:1", "Hello", audio);
  assert.match(first, /^[0-9a-f]{32}$/);
  assert.equal(sendId("asha", "recap:1", "Hello", audio), first);
  // Changed words must not be swallowed as a repeat
  assert.notEqual(sendId("asha", "recap:1", "Hello again", audio), first);
  const now = sendId("asha", "recap:1", "Hello", audio);
  for (const [me, field, text, clip] of [
    ["diya", "recap:1", "Hello", audio],
    ["asha", "recap:2", "Hello", audio],
    ["asha", "recap:1", "Hello", new Blob(["a"])],
  ] as const) assert.notEqual(sendId(me, field, text, clip), now);
  // Once it is saved, the same words are a new thing to say
  const again = sendId("asha", "recap:1", "Hello", null);
  sentOk("asha", "recap:1");
  assert.notEqual(sendId("asha", "recap:1", "Hello", null), again);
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
