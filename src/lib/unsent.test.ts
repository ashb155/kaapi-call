import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, before, beforeEach, mock, test } from "node:test";
import { call, until } from "./call-route.fixture";
import { phone } from "./fake-indexeddb.fixture";
import type { CallLogEntry } from "./types";

// Recordings that weren't sent: through a reload, a lost answer, another person's link and two tabs.
// The browser's side is the real code, and every request goes through the real routes. Sarvam is never called.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-unsent-"));
let db: typeof import("./db");

/** One open page. Loading its files again is what a reload, or a second tab, does. */
function openPage() {
  for (const file of Object.keys(require.cache)) {
    if (/[\\/]src[\\/]lib[\\/](drafts|phone-store|note-box|recap-box|sample-leftovers)\.ts/.test(file)) delete require.cache[file];
  }
  const store: typeof import("./phone-store") = require("./phone-store");
  const notes: typeof import("./note-box") = require("./note-box");
  assert.equal(notes.hasNotes(), false); // or this isn't a new page
  const recaps: typeof import("./recap-box") = require("./recap-box");
  const drafts: typeof import("./drafts") = require("./drafts");
  const leftovers: typeof import("./sample-leftovers") = require("./sample-leftovers");
  const { newId } = drafts;
  const page = {
    ...store,
    ...notes,
    ...recaps,
    ...drafts,
    ...leftovers,
    /** The page goes: what was being written gets written, as when a phone hides it. */
    async close(meId: string) {
      recaps.flushWords();
      await store.load(meId);
    },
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
  pages.push(page);
  return page;
}
const pages: { close(meId: string): Promise<void> }[] = [];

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

// A page left open would store its words half a second later, in the next test's phone
afterEach(async () => {
  phone.works = "yes";
  for (const page of pages.splice(0)) await page.close("nobody");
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
  await until(() => gates.length > 0, "nothing was sent");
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
  assert.equal(page.settleNotes((await f.state()).notes, f.me), "Your recording was sent.");
  assert.equal(page.settleNotes((await f.state()).notes, f.me), undefined);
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
  // The tab was changed and Send tapped again. It answers at once, without a request of its own.
  let again: unknown = "waiting";
  page.sendNote(one).then((answer) => (again = answer));
  await until(() => gates.length > 0, "nothing was sent");
  assert.deepEqual([again, gates.length], [null, 1]);
  const second = page.sendNote(two);
  await until(() => gates.length > 1, "the second one waited for the first");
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
  await until(() => gates.length > 1, "the tabs didn't both send");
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
    let answer: unknown;
    sending.then((a) => (answer = a));
    await until(() => Boolean(answer), "still waiting for the storage");
    // From now on it is refused at once, however much is written
    const spoke = (await post("api/calls", f.link, { json: { memberId: f.ajji, outcome: "spoke" } })).callId;
    const log = (await f.state()).callLogs.find((c: CallLogEntry) => c.id === spoke);
    for (const text of ["S", "Sh", "She"]) page.writeWords(f.me, log, text), page.flushWords();
    page.keepRecording(f.me, log, new Blob(["two"]));
    let saved = false;
    page.saveRecap(f.me, log, () => (saved = true));
    await until(() => saved, "the waits add up");
    page.keepNote(note);
    await until(() => page.onlyHere(note.id), "it never says so");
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
    await page.close(f.me);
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

test("only an answer with a recap in it means saved", async () => {
  const f = await spoken();
  const page = openPage();
  const real = globalThis.fetch;
  page.keepRecording(f.me, f.log, new Blob(["one"], { type: "audio/webm" }));
  for (const junk of ["{}", "[]", '{"ok":true}', '{"callLogs":[]}', '{"callLogs":[],"recap":{}}', "null", "<html>"]) {
    globalThis.fetch = (async () => new Response(junk)) as typeof fetch;
    let told = false;
    await page.saveRecap(f.me, f.log, () => (told = true));
    const box = page.boxOf(f.me, f.log.id);
    assert.deepEqual([told, box?.items.length, Boolean(box?.problem)], [false, 1, true], junk);
  }
  globalThis.fetch = real;
  await page.saveRecap(f.me, f.log, () => {});
  assert.deepEqual(await f.recaps(), [["", "one"]]);
});

test("a recap recorded and not saved comes back after a reload, and its owner can remove it", async () => {
  const f = await spoken();
  let page = openPage();
  page.keepRecording(f.me, f.log, new Blob(["one"]));
  page.keepRecording(f.me, f.log, new Blob(["two"]));
  page.writeWords(f.me, f.log, "Words.");
  await page.close(f.me);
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
    if (seen) one.settleRecaps(await f.logs(), f.me);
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
    if (lost) older = page.settleRecaps(await f.logs(), f.me);
    assert.equal(page.savedWith(older!), "Saved with your call on 6 Dec.");
    // and one saved with its own call says nothing
    page.writeWords(f.me, f.log, "More.");
    await page.saveRecap(f.me, f.log, (_data, call) => (older = call));
    assert.equal(older, undefined);
  }
});

const ls = new Map<string, string>();
const localStorage = { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v) };

test("typed words go with one note only, wherever it is sent from", async () => {
  const f = await family();
  cookie = f.link;
  const page = openPage();
  // The send failed in the sheet, the sheet was closed, and it was sent from Notes
  page.saveDraft(f.me, "drop", "Amma has a fever ");
  net = "dead";
  await assert.rejects(page.sendNote(page.recording(f.me, "one", { text: "Amma has a fever" })));
  assert.equal(page.draftOf(f.me, "drop"), "Amma has a fever ");
  net = "ok";
  await page.sendNote(page.waitingNotes(f.me)[0]);
  assert.equal(page.draftOf(f.me, "drop"), "");

  // The answer was lost with the sheet open, and the note turned up
  page.saveDraft(f.me, "drop", "She is better");
  net = "lost";
  await assert.rejects(page.sendNote(page.recording(f.me, "two", { text: "She is better" })));
  page.settleNotes((await f.state()).notes, f.me);
  assert.equal(page.draftOf(f.me, "drop"), "");

  // Words changed since then are new
  page.saveDraft(f.me, "drop", "Third");
  await assert.rejects(page.sendNote(page.recording(f.me, "three", { text: "Third" })));
  page.saveDraft(f.me, "drop", "Third, and more");
  page.settleNotes((await f.state()).notes, f.me);
  assert.equal(page.draftOf(f.me, "drop"), "Third, and more");
});

test("words typed after the recording was saved aren't dropped with it", async () => {
  for (const how of ["answered", "turned up"]) {
    const f = await family();
    cookie = f.link;
    const page = openPage();
    const note = page.recording(f.me, "one");
    net = "lost";
    await assert.rejects(page.sendNote(note));
    page.saveDraft(f.me, "drop", "Typed late");
    net = how === "answered" ? "ok" : "dead";
    await page.sendNote({ ...note, text: "Typed late" }).catch(() => {});
    if (how === "turned up") {
      page.saveDraft(f.me, "drop", ""); // the page was reloaded
      page.settleNotes((await f.state()).notes, f.me);
    }
    assert.deepEqual([page.draftOf(f.me, "drop"), page.waitingNotes(f.me)], ["Typed late", []], how);
  }
});

test("removing a recording keeps the words typed beside it", async () => {
  const page = openPage();
  const note = page.recording("asha", "one", { text: "Hello" });
  page.saveDraft("asha", "drop", "Hello");
  await page.keepNote(note);
  page.dropNote(note.id);
  assert.equal(page.draftOf("asha", "drop"), "Hello");
});

test("a typed message sent again after a lost answer is saved once, and the same words later are a new one", async () => {
  for (const field of ["group", "drop"] as const) {
    const f = await family();
    cookie = f.link;
    const page = openPage();
    const send = () => page.sendWords(f.me, field, f.me, "en-IN");
    const texts = async () => (await f.state()).notes.map((n: { originalTranscript: string }) => n.originalTranscript).sort();
    page.saveDraft(f.me, field, "I reached home");
    net = "lost";
    await assert.rejects(send());
    assert.equal(page.draftOf(f.me, field), "I reached home");
    net = "ok";
    assert.ok(await send());
    assert.deepEqual([await texts(), page.draftOf(f.me, field)], [["I reached home"], ""]);
    page.saveDraft(f.me, field, "I reached home");
    await send();
    assert.equal((await texts()).length, 2);

    // It turns up by itself, so nothing is left to send twice
    page.saveDraft(f.me, field, "Good night");
    net = "lost";
    await assert.rejects(send());
    assert.equal(page.settleNotes((await f.state()).notes, f.me), "Your message was sent.");
    assert.equal(page.draftOf(f.me, field), "");
    // Changed words are another message
    page.saveDraft(f.me, field, "One");
    await assert.rejects(send());
    page.saveDraft(f.me, field, "One two");
    assert.equal(page.settleNotes((await f.state()).notes, f.me), undefined);
    assert.equal(page.draftOf(f.me, field), "One two");
    net = "ok";
    await send();
    assert.deepEqual((await texts()).filter((t: string) => t.startsWith("One")), ["One", "One two"]);
  }
});

test("two quick taps on Send with typed words are one message, and what is typed meanwhile stays", async () => {
  const f = await family();
  cookie = f.link;
  const page = openPage();
  page.saveDraft(f.me, "drop", "Hello");
  net = "slow";
  const both = [page.sendWords(f.me, "drop", f.me, "en-IN"), page.sendWords(f.me, "drop", f.me, "en-IN")];
  await until(() => gates.length > 0, "nothing was sent");
  page.saveDraft(f.me, "drop", "Hello again");
  gates.forEach((go) => go());
  await Promise.all(both);
  assert.deepEqual([sent.length, page.draftOf(f.me, "drop")], [1, "Hello again"]);
});

test("my recording turning up is not announced to a sister on the same phone", async () => {
  const f = await family();
  cookie = f.link;
  const page = openPage();
  net = "lost";
  await assert.rejects(page.sendNote(page.recording(f.me, "one")));
  assert.equal(page.settleNotes((await f.state()).notes, "sister"), undefined);
  assert.deepEqual(page.waitingNotes(f.me), []); // settled all the same

  const spoke = await spoken();
  const older = { ...spoke.log, id: "newer", calledAt: "2099-01-01T00:00:00.000Z" };
  page.writeWords(spoke.me, older, "Hello.");
  await page.saveRecap(spoke.me, older, () => {});
  assert.equal(page.settleRecaps(await spoke.logs(), "sister"), undefined);
  assert.equal(page.boxOf(spoke.me, "newer"), undefined);
});

test("a sample visitor's unsent work survives a reload, and the next visitor in this browser gets none of it", async () => {
  const visit = () => {
    const made = db.createSampleCopy()!;
    const link = db.createLink(made.familyId, made.memberId, "caller");
    const mine = async () =>
      (await (await call("api/state", { cookie: link })).json()).notes.filter((n: { sourceMode: string }) => n.sourceMode === "live").length;
    return { me: made.memberId, link, mine };
  };
  const [one, two] = [visit(), visit()];
  const log = { id: "c1", memberId: "ajji", callerId: one.me, outcome: "spoke", calledAt: "", recaps: [] } as CallLogEntry;
  cookie = one.link;
  let page = openPage();
  net = "dead";
  await assert.rejects(page.sendNote(page.recording(one.me, "one")));
  page.keepRecording(one.me, log, new Blob(["two"]));
  page.writeWords(one.me, log, "Words.");
  await page.close(one.me);
  assert.deepEqual([phone.rows.size, page.wouldLose()], [3, false]);

  page = openPage();
  await page.show(one.me);
  page.saveDraft(one.me, "drop", "Typed");
  assert.deepEqual([await page.waiting(one.me), page.boxOf(one.me, "c1")!.text], [["one"], "Words."]);

  // The next visitor opens a sample of their own. The first one's page is still there, and tries again.
  net = "ok";
  cookie = two.link;
  await assert.rejects(page.sendNote(page.waitingNotes(one.me)[0]), /Someone else's link/);
  await page.saveRecap(one.me, log, () => assert.fail("saved as someone else"));
  assert.match(page.boxOf(one.me, "c1")!.problem!, /Someone else's link/);
  for (const open of [page, openPage()]) {
    await open.show(two.me);
    assert.deepEqual([open.waitingNotes(two.me), open.waitingBoxes(two.me), open.draftOf(two.me, "drop")], [[], [], ""]);
  }
  assert.deepEqual([await one.mine(), await two.mine()], [0, 0]);

  cookie = one.link;
  await page.sendNote(page.waitingNotes(one.me)[0]);
  assert.deepEqual([await one.mine(), await two.mine()], [1, 0]);
});

/** A real person and a sample's visitor who both left something of every kind on this phone, through one page. */
async function sharedPhone() {
  const page = openPage();
  const log = (callerId: string) => ({ id: "c1", memberId: "ajji", callerId, outcome: "spoke", calledAt: "", recaps: [] }) as CallLogEntry;
  const call = { real: log("asha"), visitor: log("visitor") };
  phone.rows.set("before", { id: "before", meId: "asha", kind: "words", call: { ...call.real, id: "c0" }, text: "From before there was a mark." } as never);
  page.markSample("visitor");
  net = "dead";
  for (const [me, log] of [["asha", call.real], ["visitor", call.visitor]] as const) {
    await assert.rejects(page.sendNote(page.recording(me, `a note of ${me}`)));
    page.keepRecording(me, log, new Blob(["recap"]));
    page.writeWords(me, log, "Words.");
    page.saveDraft(me, "drop", "Typed");
  }
  await page.close("nobody");
  assert.equal(phone.rows.size, 7);
  return { page, call };
}
const ownersOnPhone = () => [...phone.rows.values()].map((r) => r.meId).sort();
const has = async (page: ReturnType<typeof openPage>, me: string) =>
  [await page.waiting(me), page.waitingBoxes(me).map((b) => page.unsavedIn(b).length), page.draftOf(me, "drop")];
const realStays = async (page: ReturnType<typeof openPage>) => {
  assert.deepEqual(ownersOnPhone(), ["asha", "asha", "asha", "asha"]);
  assert.deepEqual(await has(page, "asha"), [["a note of asha"], [1], "Typed"]);
  const next = openPage(); // and after a reload, the one from before the mark too
  await next.show("asha");
  assert.deepEqual([await next.waiting("asha"), next.boxOf("asha", "c0")!.text, next.boxOf("asha", "c1")!.text], [["a note of asha"], "From before there was a mark.", "Words."]);
};

test("a sample that ended leaves nothing on the phone, and a real family's things all stay", async () => {
  const { page } = await sharedPhone();
  await page.forgetSamples(null, true); // the server said it ended
  assert.deepEqual(await has(page, "visitor"), [[], [], ""]);
  assert.equal(page.wouldLose(), false);
  await realStays(page);
});

test("a new sample in the same browser: the last one's things go, in an open page and in a new one", async () => {
  const { page } = await sharedPhone();
  const next = openPage(); // where the new visitor starts
  next.markSample("next");
  await next.keepNote(next.recording("next", "new"));
  await next.forgetSamples("next", true);
  assert.deepEqual([ownersOnPhone(), await next.waiting("next")], [["asha", "asha", "asha", "asha", "next"], ["new"]]);
  // The first visitor's page is still open, and hears it now
  page.markSample("next");
  await page.forgetSamples("next", true);
  assert.deepEqual(await has(page, "visitor"), [[], [], ""]);
  phone.rows.delete([...phone.rows.values()].find((r) => r.meId === "next")!.id);
  await realStays(page);
});

test("a sample's things go after a day, unless it is the one that is open, and a real family's never do", async () => {
  await sharedPhone();
  const later = async (hours: number, open: string | null) => {
    const then = Date.now() + hours * 3600_000;
    const clock = mock.method(Date, "now", () => then);
    await openPage().forgetSamples(open, false);
    clock.mock.restore();
    return ownersOnPhone().filter((me) => me === "visitor").length;
  };
  assert.deepEqual([await later(23, "asha"), await later(-1000, "asha"), await later(1000, "visitor")], [3, 3, 3]);
  assert.equal(await later(25, null), 0);
  await later(24 * 400, null);
  const page = openPage();
  await page.show("asha");
  page.saveDraft("asha", "drop", "Typed");
  page.boxOf("asha", "c0")!.text = ""; // so has() counts the same as before
  assert.deepEqual(ownersOnPhone(), ["asha", "asha", "asha", "asha"]);
  assert.deepEqual(await page.waiting("asha"), ["a note of asha"]);
});

test("what is being sent when a sample ends finishes first, and nothing comes back afterwards", async () => {
  for (const how of ["ok", "dead"] as const) {
    const page = openPage();
    page.markSample("visitor");
    const note = page.recording("visitor", "one");
    let end!: (res: Response) => void;
    let fail!: (err: Error) => void;
    const real = globalThis.fetch;
    globalThis.fetch = (() => new Promise((res, rej) => ((end = res), (fail = rej)))) as typeof fetch;
    const sending = page.sendNote(note);
    await until(() => Boolean(end), "nothing was sent");
    const forgetting = page.forgetSamples(null, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([page.waitingNotes("visitor").length, phone.rows.size], [1, 1], how);
    if (how === "ok") end(Response.json({ note: { id: note.id, originalTranscript: "" }, notes: [] }));
    else fail(new TypeError("Failed to fetch"));
    await sending.catch(() => {});
    await forgetting;
    globalThis.fetch = real;
    // The microphone that was still on gives its last piece only now
    await page.keepNote(page.recording("visitor", "late"));
    page.keepRecording("visitor", { id: "c1", memberId: "ajji" } as CallLogEntry, new Blob(["late"]));
    await page.store([{ id: "words", meId: "visitor", kind: "words", call: {} as CallLogEntry, text: "Late." }]);
    await page.close("nobody");
    assert.deepEqual([page.waitingNotes("visitor"), page.waitingBoxes("visitor"), phone.rows.size, page.wouldLose()], [[], [], 0, false], how);
  }
});

test("closing the page would lose a recording only until it is stored or let go", async () => {
  const page = openPage();
  assert.equal(page.wouldLose(), false);
  const note = page.recording("asha", "one");
  const writing = page.keepNote(note);
  assert.equal(page.wouldLose(), true);
  await writing;
  assert.equal(page.wouldLose(), false);
  phone.works = "full";
  const next = page.recording("asha", "two");
  await page.keepNote(next);
  assert.equal(page.wouldLose(), true); // the phone refused it
  page.dropNote(next.id);
  assert.equal(page.wouldLose(), false);
  const mic = {};
  page.recordingNow.add(mic);
  assert.equal(page.wouldLose(), true);
});

test("a removed recording never comes back: slow bytes, a load under way, or a reload in the same instant", async () => {
  Object.assign(globalThis, { localStorage });
  try {
    let page = openPage();
    const note = page.recording("asha", "one");
    let read!: () => void;
    const slow = Object.assign(new Blob(["one"]), {
      arrayBuffer: () => new Promise<ArrayBuffer>((done) => (read = () => done(new ArrayBuffer(3)))),
    });
    const writing = page.keepNote({ ...note, audioBlob: slow });
    await until(() => Boolean(read), "its bytes were never read");
    page.dropNote(note.id);
    phone.most = 0;
    read();
    await writing;
    assert.equal(phone.most, 0); // not even for a moment

    // A load that started before the removal
    await page.keepNote(note);
    const loading = page.load("asha");
    page.dropNote(note.id);
    assert.deepEqual(await loading, []);

    // The page went before the deletion was done
    await page.keepNote(note);
    const kept = new Map(phone.rows);
    page.dropNote(note.id);
    page = openPage();
    phone.rows = kept;
    await page.show("asha");
    assert.deepEqual(page.waitingNotes("asha"), []);
    await page.close("asha");
    assert.equal(phone.rows.size, 0); // and it is deleted now
  } finally {
    Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("typed recap words are stored after a pause, not on every key, and at once when the page is hidden", async () => {
  const f = await spoken();
  const page = openPage();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    phone.writes = 0;
    for (const text of ["S", "Sh", "She"]) page.writeWords(f.me, f.log, text);
    for (let i = 0; i < 20; i++) await new Promise(setImmediate);
    assert.equal(phone.rows.size, 0);
    mock.timers.tick(600);
    await until(() => phone.rows.size === 1, "never stored");
    assert.equal(phone.writes, 1);
    page.writeWords(f.me, f.log, "She fell");
    page.flushWords();
    await page.load(f.me);
    assert.equal((([...phone.rows.values()] as unknown[])[0] as { text: string }).text, "She fell");
  } finally {
    mock.timers.reset();
  }
});

test("a recording still in the form is let go once it was saved from another tab, and its words stay", async () => {
  const f = await spoken();
  const one = openPage();
  one.keepRecording(f.me, f.log, new Blob(["one"], { type: "audio/webm" }));
  one.writeWords(f.me, f.log, "Words.");
  await one.load(f.me);
  const two = openPage();
  await two.show(f.me);
  await two.saveRecap(f.me, f.log, () => {});
  one.settleRecaps(await f.logs(), f.me);
  const box = one.boxOf(f.me, f.log.id)!;
  assert.deepEqual([box.audio, box.audioId, box.text, one.unsavedIn(box).length], [null, "", "Words.", 1]);
});

test("a send of an old sample that hangs doesn't take the newest one's recording with it when it ends", async () => {
  const page = openPage();
  page.markSample("x");
  let fail!: (err: Error) => void;
  globalThis.fetch = (() => new Promise((_, no) => (fail = no))) as typeof fetch;
  const sending = page.sendNote(page.recording("x", "one"));
  await until(() => Boolean(fail), "nothing was sent");
  const cleaning = ["a", "b"].map((me) => {
    page.markSample(me); // opened one after the other, while the first is still being sent
    return page.forgetSamples(me, true);
  });
  await page.keepNote(page.recording("b", "newest"));
  // And one more, in another tab: this page has never heard of its visitor
  const tab = openPage();
  tab.markSample("c");
  await tab.keepNote(tab.recording("c", "in a tab"));
  fail(new TypeError("Failed to fetch"));
  await sending.catch(() => {});
  await Promise.all(cleaning);
  assert.deepEqual([ownersOnPhone(), await page.waiting("b"), await page.waiting("x")], [["b", "c"], ["newest"], []]);
});
