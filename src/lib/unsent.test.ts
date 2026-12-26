import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { before, beforeEach, mock, test } from "node:test";
import { call } from "./call-route.fixture";
import { phone } from "./fake-indexeddb.fixture";
import type { CallLogEntry } from "./types";

// Recordings that weren't sent: through a reload, a lost answer, another person's link and two tabs.
// The browser's side is the real code, and every request goes through the real routes. Sarvam is never called.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-unsent-"));
let db: typeof import("./db");

/** One open page. Loading its files again is what a reload, or a second tab, does. */
function openPage() {
  for (const file of Object.keys(require.cache)) {
    if (/[\\/]src[\\/]lib[\\/](drafts|phone-store|note-box|recap-box)\.ts/.test(file)) delete require.cache[file];
  }
  const store: typeof import("./phone-store") = require("./phone-store");
  const notes: typeof import("./note-box") = require("./note-box");
  assert.equal(notes.hasNotes(), false); // or this isn't a new page
  const recaps: typeof import("./recap-box") = require("./recap-box");
  const { newId }: typeof import("./drafts") = require("./drafts");
  return {
    ...store,
    ...notes,
    ...recaps,
    /** What the app does when it knows whose link is open. */
    async show(meId: string) {
      const rows = await store.load(meId);
      notes.restoreNotes(rows);
      recaps.restoreRecaps(rows);
    },
    recording: (meId: string, words: string, over = {}): import("./note-box").UnsentRecording => ({
      id: newId(), meId, memberId: meId, audioBlob: new Blob([words], { type: "audio/mp4" }),
      filename: "voice-note.webm", sourceLabel: "mic", durationSec: 3, ...over,
    }),
    waiting: async (meId: string) => Promise.all(notes.waitingNotes(meId).map((n) => n.audioBlob.text())),
  };
}

let net: "ok" | "lost" | "dead" | "slow";
let gates: (() => void)[];
let cookie: string; // whose link is open on this phone
let sent: string[];

before(async () => {
  process.env.DATA_DIR = dataDir;
  db = await import("./db");
});

beforeEach(() => {
  delete process.env.SARVAM_API_KEY; // a recording is saved and marked as not read
  mock.method(console, "error", () => {});
  phone.rows = new Map();
  phone.works = "yes";
  net = "ok";
  gates = [];
  sent = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const mode = net;
    const form = Object.fromEntries((init.body as FormData).entries()) as Record<string, string | Blob>;
    sent.push(String(form.id));
    if (mode === "dead") throw new TypeError("Failed to fetch");
    if (mode === "slow") await new Promise<void>((go) => gates.push(go));
    const res = await call(url.slice(1), { cookie, form, headers: Object.fromEntries(new Headers(init.headers).entries()) });
    if (mode === "lost") throw new TypeError("Failed to fetch");
    return res;
  }) as typeof fetch;
});

const post = async (route: string, as: string, options: object) => {
  const res = await call(route, { cookie: as, ...options });
  return { status: res.status, ...(await res.json()) };
};
async function family() {
  const made = db.createFamily({ name: "F", memberName: "Asha", preferredLang: "en-IN", timezone: "Europe/London" });
  const link = db.createLink(made.familyId, made.memberId, "caller");
  const { member } = await post("api/members", link, { json: { name: "Ajji", preferredLang: "kn-IN" } });
  const state = async () => (await call("api/state", { cookie: link })).json();
  return { me: made.memberId, familyId: made.familyId, link, ajji: member.id as string, state };
}
const file = (url: string) => path.join(dataDir, "media", url.replace("/api/media/", ""));
/** The words in each recording the server has, so a copy would show. */
const saved = async (f: Awaited<ReturnType<typeof family>>) =>
  (await f.state()).notes.map((n: { audioUrl: string }) => fs.readFileSync(file(n.audioUrl), "utf8")).sort();
const filesOf = (kind: string) => fs.readdirSync(path.join(dataDir, "media", kind)).length;

test("a recording is stored before it is sent, and let go only when the server has it", async () => {
  const f = await family();
  cookie = f.link;
  const page = openPage();
  const note = page.recording(f.me, "one");
  net = "slow";
  const sending = page.sendNote(note);
  while (!gates.length) await new Promise(setImmediate);
  assert.deepEqual([...phone.rows.keys()], [note.id]);
  gates[0]();
  assert.equal((await sending)!.note.id, note.id);
  await page.load(f.me);
  assert.equal(phone.rows.size, 0);
  assert.deepEqual([await saved(f), page.waitingNotes(f.me)], [["one"], []]);
});

test("a lost answer, then a reload, then Send again is one note", async () => {
  const f = await family();
  cookie = f.link;
  let page = openPage();
  const note = page.recording(f.me, "one", { text: "Typed.", language: "kn-IN" });
  net = "lost";
  await assert.rejects(page.sendNote(note));
  assert.deepEqual(await page.waiting(f.me), ["one"]);
  page = openPage();
  assert.deepEqual(await page.waiting(f.me), []);
  await page.show(f.me);
  const [back] = page.waitingNotes(f.me);
  assert.deepEqual([{ ...back, audioBlob: 0 }, back.audioBlob.type], [{ ...note, audioBlob: 0 }, "audio/mp4"]);
  net = "ok";
  const files = filesOf("notes");
  const again = (await page.sendNote(back))!;
  assert.deepEqual([again.note.id, again.note.originalTranscript, await saved(f)], [note.id, "Typed.", ["one"]]);
  assert.equal(filesOf("notes"), files); // no copy is left that nothing points to
  await page.load(f.me); // so what was being written is written
  page = openPage();
  await page.show(f.me);
  assert.deepEqual(await page.waiting(f.me), []);
});

test("a lost answer turns up in the family's notes, and the recording is let go for good", async () => {
  const f = await family();
  cookie = f.link;
  let page = openPage();
  net = "lost";
  await assert.rejects(page.sendNote(page.recording(f.me, "one")));
  await page.keepNote(page.recording(f.me, "two"));
  assert.equal(page.settleNotes((await f.state()).notes), true);
  assert.equal(page.settleNotes((await f.state()).notes), false);
  assert.deepEqual(await page.waiting(f.me), ["two"]);
  await page.load(f.me);
  page = openPage();
  await page.show(f.me);
  assert.deepEqual(await page.waiting(f.me), ["two"]);
});

test("only one send of a recording is under way, and two recordings don't wait for each other", async () => {
  const f = await family();
  cookie = f.link;
  const page = openPage();
  const [one, two] = [page.recording(f.me, "one"), page.recording(f.me, "two")];
  net = "slow";
  const first = page.sendNote(one);
  assert.equal(page.isSending(one.id), true);
  assert.equal(await page.sendNote(one), null); // the tab was changed and Send tapped again
  const second = page.sendNote(two);
  while (gates.length < 2) await new Promise(setImmediate);
  gates.forEach((go) => go());
  await Promise.all([first, second]);
  assert.deepEqual([sent, await saved(f)], [[one.id, two.id], ["one", "two"]]);
  assert.equal(page.isSending(one.id), false);
});

test("two tabs send the same recording at the same moment: one note", async () => {
  const f = await family();
  cookie = f.link;
  const one = openPage();
  await one.keepNote(one.recording(f.me, "one"));
  const two = openPage();
  await two.show(f.me);
  const files = filesOf("notes");
  net = "slow";
  const both = [one.sendNote(one.waitingNotes(f.me)[0]), two.sendNote(two.waitingNotes(f.me)[0])];
  while (gates.length < 2) await new Promise(setImmediate);
  gates.forEach((go) => go());
  const [a, b] = await Promise.all(both);
  assert.equal(a!.note.id, b!.note.id);
  assert.deepEqual([await saved(f), filesOf("notes")], [["one"], files + 1]);
});

test("another person's link: what I recorded isn't shown, sent or deleted, and is there when I'm back", async () => {
  const [f, g] = [await family(), await family()];
  cookie = f.link;
  let page = openPage();
  await page.keepNote(page.recording(f.me, "one"));
  const spoke = { id: "c1", memberId: f.ajji, callerId: f.me, outcome: "spoke", calledAt: "", recaps: [] } as CallLogEntry;
  page.keepRecording(f.me, spoke, new Blob(["two"]));
  await page.load(f.me);

  page = openPage(); // g's link was opened, and the page loaded again
  cookie = g.link;
  await page.show(g.me);
  assert.deepEqual([page.waitingNotes(g.me), page.waitingBoxes(g.me), page.hasNotes(), page.hasRecording()], [[], [], false, false]);
  assert.deepEqual([page.othersNotes(g.me), page.othersWaiting(g.me)], [false, false]);
  await page.keepNote(page.recording(g.me, "hers"));
  page.dropNote(page.waitingNotes(g.me)[0].id);
  // Without a reload the page still has it, but the server won't take it as hers
  await assert.rejects(page.sendNote(page.recording(f.me, "three")), /Someone else's link/);
  assert.deepEqual([await saved(g), page.waitingNotes(g.me), page.othersNotes(g.me)], [[], [], true]);

  page = openPage();
  await page.show(f.me);
  assert.deepEqual((await page.waiting(f.me)).sort(), ["one", "three"]);
  assert.equal(await page.boxOf(f.me, "c1")!.items[0].audio!.text(), "two");
});

test("removed is removed: not after a reload, and not when a slow write ends later", async () => {
  const f = await family();
  let page = openPage();
  const note = page.recording(f.me, "one");
  const writing = page.keepNote(note);
  page.dropNote(note.id); // before it was stored
  await writing;
  await page.show(f.me);
  assert.deepEqual(await page.waiting(f.me), []);
  page = openPage();
  await page.show(f.me);
  assert.deepEqual(await page.waiting(f.me), []);
});

test("a phone that can't store it says so, and it can still be sent", async () => {
  const f = await family();
  cookie = f.link;
  for (const works of ["full", "off"] as const) {
    phone.works = works;
    const page = openPage();
    const note = page.recording(f.me, works);
    await page.keepNote(note);
    assert.deepEqual([page.onlyHere(note.id), await page.waiting(f.me)], [true, [works]]);
    await page.show(f.me); // nothing to load is not an error
    assert.ok(await page.sendNote(note));
    phone.works = "yes";
    const next = page.recording(f.me, "later");
    await page.keepNote(next);
    assert.equal(page.onlyHere(next.id), false);
  }
  assert.deepEqual(await saved(f), ["full", "off"]);
});

test("storage that never answers doesn't stop a recording from being sent", async () => {
  const f = await family();
  cookie = f.link;
  const page = openPage();
  phone.works = "never answers";
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const note = page.recording(f.me, "one");
    const sending = page.sendNote(note);
    await new Promise(setImmediate);
    assert.equal(sent.length, 0);
    mock.timers.tick(8001);
    assert.ok(await sending);
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual(await saved(f), ["one"]);
});

test("one that is too big is kept to be played or removed, and never uploaded", async () => {
  const f = await family();
  const page = openPage();
  const note = page.recording(f.me, "x".repeat(15 * 1024 * 1024 + 1));
  await assert.rejects(page.sendNote(note), /too big/);
  assert.deepEqual([sent, page.tooBig(note), page.waitingNotes(f.me).length], [[], true, 1]);
});

test("the server: an id sent twice is one note, and someone else's id is no reason to lose mine", async () => {
  const f = await family();
  const id = "ef".repeat(16);
  const form = () => ({ id, file: new Blob(["one"], { type: "audio/mp4" }), durationSec: "3" });
  const answers = await Promise.all([1, 2, 3].map(() => post("api/voice-note", f.link, { form: form() })));
  answers.push(await post("api/voice-note", f.link, { form: form() })); // much later
  assert.deepEqual(answers.map((a) => [a.status, a.note.id]), Array(4).fill([200, id]));
  assert.equal((await f.state()).notes.length, 1);

  // Another family's, and someone else's in my own: I get a note of my own and learn nothing of theirs
  const g = await family();
  const ajji = db.createLink(f.familyId, f.ajji, "elder");
  for (const link of [g.link, ajji]) {
    const { status, note } = await post("api/voice-note", link, { form: { ...form(), file: new Blob(["mine"]) } });
    assert.equal(status, 200);
    assert.notEqual(note.id, id);
  }
  assert.deepEqual([await saved(g), await saved(f)], [["mine"], ["mine", "one"]]);
  // What isn't one of our ids is never used as one
  for (const bad of ["note-ajji-1", "'; --", id.toUpperCase()]) {
    assert.match((await post("api/voice-note", f.link, { form: { ...form(), id: bad } })).note.id, /^[0-9a-f-]{36}$/);
  }
});

test("We spoke sent twice is one call, with the button tapped last, and only for whoever made it", async () => {
  const f = await family();
  const id = "ab".repeat(16);
  const log = (link: string, memberId: string, outcome: string) => post("api/calls", link, { json: { memberId, outcome, id } });
  const both = await Promise.all([log(f.link, f.ajji, "spoke"), log(f.link, f.ajji, "spoke")]);
  assert.deepEqual(both.map((r) => [r.status, r.callId]), [[200, id], [200, id]]);
  let { callLogs } = await f.state();
  assert.deepEqual(callLogs.map((c: CallLogEntry) => c.outcome), ["spoke"]);
  const { calledAt } = callLogs[0];
  assert.equal((await log(f.link, f.ajji, "no_answer")).callId, id); // the answer was lost, and it was a slip
  ({ callLogs } = await f.state());
  assert.deepEqual(callLogs.map((c: CallLogEntry) => [c.outcome, c.calledAt]), [["no_answer", calledAt]]);

  // With a recap it stays a call where they spoke, or the recording couldn't be reached
  await log(f.link, f.ajji, "spoke");
  await post("api/calls/recap", f.link, { form: { memberId: f.ajji, callId: id, text: "Hello." } });
  assert.equal((await log(f.link, f.ajji, "no_answer")).callId, id);
  assert.equal((await f.state()).callLogs[0].outcome, "spoke");

  // Another family's id, and one of my own family's
  const g = await family();
  const theirs = await log(g.link, g.ajji, "no_answer");
  const { member: ravi } = await post("api/members", f.link, { json: { name: "Ravi" } });
  const his = await log(db.createLink(f.familyId, ravi.id, "caller"), f.ajji, "no_answer");
  for (const answer of [theirs, his]) assert.deepEqual([answer.status, answer.callId === id], [200, false]);
  assert.equal((await g.state()).callLogs.length, 1);
  assert.deepEqual((await f.state()).callLogs.map((c: CallLogEntry) => c.outcome).sort(), ["no_answer", "spoke"]);
  // One tap from an old page has no id, and undo then a new call are two different things
  assert.equal((await post("api/calls", f.link, { json: { memberId: f.ajji, outcome: "spoke" } })).status, 200);
});

/** A call with Ajji, and the recaps the server has for it. */
async function spoken() {
  const f = await family();
  cookie = f.link;
  const { callId } = await post("api/calls", f.link, { json: { memberId: f.ajji, outcome: "spoke" } });
  const logs = async (): Promise<CallLogEntry[]> => (await f.state()).callLogs;
  const log = (await logs()).find((c) => c.id === callId)!;
  const recaps = async () =>
    (await logs())
      .flatMap((c) => c.recaps)
      .map((r) => [r.text, r.audioUrl ? fs.readFileSync(file(r.audioUrl), "utf8") : null]);
  return { ...f, log, logs, recaps };
}

test("a recap survives reloads at every point, and is saved once", async () => {
  const f = await spoken();
  let page = openPage();
  const reload = async () => {
    await page.load(f.me); // so what was being written is written
    page = openPage();
    await page.show(f.me);
  };
  page.writeWords(f.me, f.log, "Still typ");
  page.writeWords(f.me, f.log, "Still typing\nthis.");
  await reload();
  assert.equal(page.boxOf(f.me, f.log.id)!.text, "Still typing\nthis.");
  page.keepRecording(f.me, f.log, new Blob(["one"], { type: "audio/webm" }));
  net = "lost";
  await page.saveRecap(f.me, f.log, () => {});
  await reload();
  await reload();
  const box = page.boxOf(f.me, f.log.id)!;
  assert.deepEqual([box.text, box.audio, box.items.map((i) => i.text)], ["", null, ["Still typing\nthis."]]);
  net = "ok";
  await page.saveRecap(f.me, f.log, () => {});
  assert.deepEqual((await f.recaps()).map(([text, audio]) => [String(text).replaceAll("\r", ""), audio]), [["Still typing\nthis.", "one"]]);
  await reload();
  assert.equal(page.boxOf(f.me, f.log.id), undefined);
  assert.equal(phone.rows.size, 0);
});

test("a recap recorded and not saved comes back after a reload, and its owner can remove it", async () => {
  const f = await spoken();
  let page = openPage();
  page.keepRecording(f.me, f.log, new Blob(["one"]));
  page.keepRecording(f.me, f.log, new Blob(["two"]));
  page.writeWords(f.me, f.log, "Words.");
  await page.load(f.me);
  page = openPage();
  await page.show(f.me);
  const box = page.boxOf(f.me, f.log.id)!;
  const what = async () => Promise.all(page.unsavedIn(box).map(async (i) => i.text || (await i.audio!.text())));
  assert.deepEqual(await what(), ["one", "two", "Words."]);
  page.removeUnsaved(f.me, f.log, box.items[0].id);
  page.removeUnsaved(f.me, f.log, "form");
  assert.deepEqual(await what(), ["two"]);
  await page.load(f.me);
  page = openPage();
  await page.show(f.me);
  assert.deepEqual(page.unsavedIn(page.boxOf(f.me, f.log.id)!).length, 1);
  assert.deepEqual(await f.recaps(), []);
});

test("two tabs with one recap recording: it is saved once, and words typed in the first tab aren't lost", async () => {
  for (const seen of [true, false]) {
    const f = await spoken();
    const one = openPage();
    one.keepRecording(f.me, f.log, new Blob(["one"], { type: "audio/webm" }));
    await one.load(f.me);
    const two = openPage();
    await two.show(f.me);
    one.writeWords(f.me, f.log, "She fell.\nTwice.");
    await two.saveRecap(f.me, f.log, () => {}); // the second tab sends the recording on its own
    if (seen) one.settleRecaps(await f.logs());
    await one.saveRecap(f.me, f.log, () => {});
    const got = (await f.recaps()).map(([text, audio]) => [String(text).replaceAll("\r", ""), audio]);
    assert.deepEqual(got, [["", "one"], ["She fell.\nTwice.", null]]);
    assert.equal(one.boxOf(f.me, f.log.id), undefined);
  }
});

test("a recap that joins an older call says which one, also when its answer was lost", async () => {
  for (const lost of [false, true]) {
    const f = await spoken();
    const other = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"));
    other.prepare("UPDATE call_logs SET called_at = '2026-12-06T12:00:00.000Z' WHERE id = ?").run(f.log.id);
    other.close();
    const { callId } = await post("api/calls", f.link, { json: { memberId: f.ajji, outcome: "spoke" } });
    const newer = (await f.logs()).find((c) => c.id === callId)!;
    await post("api/calls/[id]", f.link, { method: "DELETE", params: { id: callId } });
    const page = openPage();
    page.writeWords(f.me, newer, "Hello.");
    let older: CallLogEntry | undefined;
    if (lost) net = "lost";
    await page.saveRecap(f.me, newer, (_data, call) => (older = call));
    net = "ok";
    if (lost) older = page.settleRecaps(await f.logs());
    assert.equal(page.savedWith(older!), "Saved with your call on 6 Dec.");
    // and one saved with its own call says nothing
    page.writeWords(f.me, f.log, "More.");
    await page.saveRecap(f.me, f.log, (_data, call) => (older = call));
    assert.equal(older, undefined);
  }
});
