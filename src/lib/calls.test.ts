import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { before, beforeEach, mock, test } from "node:test";
import { callsToList } from "../components/AfterCall";
import { call, until } from "./call-route.fixture";
import { boxOf, hasRecording, keepRecording, othersWaiting, saveRecap, settleRecaps, waitingBoxes, writeWords } from "./recap-box";
import { recordClip, type Recorder } from "./use-recorder";
import type { CallLogEntry } from "./types";
import type { RadarCard } from "./radar";

// Calls, recaps, follow-ups and Radar, used through the routes as a phone would. Sarvam is never called.
process.env.TZ = "UTC"; // as on the live server
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-calls-"));
const DAY = 86_400_000;
let db: typeof import("./db");

type Fake = (body: Record<string, any>) => Response | Promise<Response>;
let stt: Fake;
let chat: Fake;
let prism: Fake;
let translate: Fake;
let asked: string[];
const chatSays = (value: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
const reads = (worry: number, over: number, wants: number) => () =>
  Response.json({ answers: { worry: { noul: worry }, over: { noul: over }, call: { noul: wants }, body: { noul: 0 } } });

before(async () => {
  process.env.DATA_DIR = dataDir;
  db = await import("./db");
});

beforeEach(() => {
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  mock.method(console, "error", () => {}); // failures are expected here
  mock.method(console, "warn", () => {});
  asked = [];
  stt = () => Response.json({ transcript: "She sounded fine.", language_code: "en-IN" });
  chat = () => chatSays({ sentence: 0, days: 0 });
  prism = reads(0.1, 0.1, 0.1);
  translate = (b) => Response.json({ translated_text: `[${b.target_language_code}] ${b.input}` });
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    asked.push(u);
    if (u.endsWith("/speech-to-text")) return stt({});
    const body = JSON.parse(String(init?.body));
    if (u.endsWith("/systemone")) return prism(body);
    if (u.endsWith("/chat/completions")) return chat(body);
    if (u.endsWith("/translate")) return translate(body);
    throw new Error(`Unexpected request to ${u}`);
  }) as typeof fetch;
});

/** Changes the database behind the app's back, to move something into the past. */
function sql(statement: string, ...values: (string | number | null)[]) {
  const other = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"));
  other.prepare(statement).run(...values);
  other.close();
}
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const recording = () => new Blob(["fake audio"], { type: "audio/webm" });
const post = async (route: string, cookie: string, options: object) => {
  const res = await call(route, { cookie, ...options });
  return { status: res.status, ...(await res.json()) };
};

/** Asha, and her grandmother in Mysuru, who was added 10 days ago and never called. */
async function family(ajjiDetails: object = { timezone: "Asia/Kolkata", country: "IN" }) {
  const made = db.createFamily({ name: "F", memberName: "Asha", preferredLang: "en-IN", timezone: "Europe/London" });
  const cookie = db.createLink(made.familyId, made.memberId, "caller");
  const { member } = await post("api/members", cookie, {
    json: { name: "Ajji", relation: "Grandmother", preferredLang: "kn-IN", ...ajjiDetails },
  });
  const added = ago(10 * DAY); // one time for both: a millisecond apart would mean she had been called
  sql("UPDATE members SET added_at = ?, last_called_at = ? WHERE id = ?", added, added, member.id);
  const state = async () => (await call("api/state", { cookie })).json();
  return {
    cookie,
    familyId: made.familyId,
    me: made.memberId,
    ajji: member.id as string,
    state,
    card: async (): Promise<RadarCard> =>
      (await state()).radar.find((c: RadarCard) => c.memberId === member.id),
    spoke: () => post("api/calls", cookie, { json: { memberId: member.id, outcome: "spoke" } }),
    noAnswer: () => post("api/calls", cookie, { json: { memberId: member.id, outcome: "no_answer" } }),
    undo: (id: string) => post("api/calls/[id]", cookie, { method: "DELETE", params: { id } }),
    recap: (form: Record<string, string | Blob>) =>
      post("api/calls/recap", cookie, { form: { memberId: member.id, ...form } }),
    says: (text: string) => post("api/voice-note", cookie, { form: { file: words(text), memberId: member.id, sourceLabel: "whatsapp" } }),
  };
}
function words(text: string) {
  stt = () => Response.json({ transcript: text, language_code: "en-IN" });
  return recording();
}

test("spoke plus recap is one call", async () => {
  const f = await family();
  const { callId } = await f.spoke();
  const sent = await f.recap({ callId, text: "We talked about mangoes." });
  assert.equal(sent.status, 200);
  const { callLogs, stats } = await f.state();
  assert.equal(callLogs.length, 1);
  assert.equal(stats.callsThisWeek, 1);
  assert.equal(callLogs[0].callerId, f.me);
  assert.equal(callLogs[0].outcome, "spoke");
  assert.equal(callLogs[0].recaps[0].text, "We talked about mangoes.");
});

test("a recap sent again from the unsent list, which has no call id, joins my last call with them", async () => {
  const f = await family();
  assert.equal((await f.recap({ text: "Too early" })).status, 404);
  await f.noAnswer(); // not a call that can have a recap
  assert.equal((await f.recap({ text: "Too early" })).status, 404);
  const { callId } = await f.spoke();
  await f.recap({ text: "First" });
  await f.recap({ text: "Second" });
  const { callLogs } = await f.state();
  assert.equal(callLogs.length, 2);
  const mine = callLogs.find((c: { id: string }) => c.id === callId);
  assert.deepEqual(mine.recaps.map((r: { text: string }) => r.text), ["First", "Second"]);
});

test("undo removes that call and restores the last one", async () => {
  const f = await family();
  const first = await f.spoke();
  sql("UPDATE call_logs SET called_at = ? WHERE id = ?", ago(6 * DAY), first.callId);
  const before = await f.state();
  assert.equal((await f.card()).group, "overdue");
  assert.equal((await f.card()).daysSinceCall, 6);

  for (const tap of [f.spoke, f.noAnswer]) {
    const { callId } = await tap();
    assert.notDeepEqual((await f.state()).callLogs, before.callLogs);
    assert.equal((await f.undo(callId)).status, 200);
    assert.deepEqual(await f.state(), before);
  }
  const { callId } = await f.spoke();
  assert.equal((await f.card()).group, "good");
  await f.undo(callId);
  // Undoing the first one too leaves someone who was never called
  await f.undo(first.callId);
  const { members, radar } = await f.state();
  assert.equal(members.find((m: { id: string }) => m.id === f.ajji).neverCalled, true);
  assert.equal(radar[0].daysSinceCall, null);
});

test("a call with a recap can't be undone, so the recording isn't lost", async () => {
  const f = await family();
  const { callId } = await f.spoke();
  await f.recap({ callId, file: recording() });
  assert.equal((await f.undo(callId)).status, 409);
  assert.equal((await f.state()).callLogs.length, 1);
});

test("only We spoke or No answer can be logged", async () => {
  const f = await family();
  for (const outcome of [undefined, "", "called", 5]) {
    assert.equal((await post("api/calls", f.cookie, { json: { memberId: f.ajji, outcome } })).status, 400);
  }
  assert.deepEqual((await f.state()).callLogs, []);
});

test("No answer keeps the card and isn't counted as reached; We spoke clears it", async () => {
  const f = await family();
  prism = reads(0.9, 0.1, 0.1);
  await f.says("My chest hurts.");
  assert.equal((await f.card()).callNow, true);
  await f.noAnswer();
  assert.equal((await f.card()).callNow, true);
  let { stats } = await f.state();
  assert.deepEqual([stats.callsThisWeek, stats.membersReachedThisWeek], [0, 0]);
  await f.spoke();
  assert.equal((await f.card()).group, "good");
  ({ stats } = await f.state());
  assert.deepEqual([stats.callsThisWeek, stats.membersReachedThisWeek], [1, 1]);
});

test("empty recap creates no follow-up", async () => {
  const f = await family();
  await f.spoke();
  chat = () => chatSays({ sentence: 1, days: 3 }); // even an AI that wants one
  assert.equal((await f.recap({})).status, 400);
  assert.equal((await f.recap({ text: "   " })).status, 400);
  stt = () => Response.json({ transcript: " ", language_code: null });
  assert.equal((await f.recap({ file: recording() })).status, 200);
  const { callLogs, reminders } = await f.state();
  assert.deepEqual(reminders, []);
  const [recap] = callLogs[0].recaps;
  assert.deepEqual([recap.text, recap.status, recap.failReason], ["", "failed", "no_speech"]);
  const [category, filename] = recap.audioUrl.replace("/api/media/", "").split("/");
  const audio = await call("api/media/[category]/[filename]", { cookie: f.cookie, params: { category, filename } });
  assert.equal(await audio.text(), "fake audio"); // the recording stays
});

test("no key: a recap keeps typed words only", async () => {
  const f = await family();
  await f.spoke();
  delete process.env.SARVAM_API_KEY;
  await f.recap({ text: "Knee is better." });
  await f.recap({ text: "Ask about rain.", file: recording() });
  const { callLogs, reminders } = await f.state();
  const [typed, both] = callLogs[0].recaps;
  assert.deepEqual([typed.text, typed.status], ["Knee is better.", "ready"]);
  assert.deepEqual([both.text, both.status, both.failReason], ["Ask about rain.", "failed", "no_key"]);
  assert.ok(both.audioUrl);
  assert.deepEqual(reminders, []);
  assert.deepEqual(asked, []);
});

test("a recap is saved before it is read, keeps typed and spoken words, and can be tried again", async () => {
  const f = await family();
  const { callId } = await f.spoke();
  let onDisk: Record<string, unknown> = {};
  stt = () => {
    const other = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"), { readOnly: true });
    onDisk = other.prepare("SELECT * FROM recaps WHERE call_id = ?").get(callId) as Record<string, unknown>;
    other.close();
    return new Response("secret words", { status: 503 });
  };
  const sent = await f.recap({ callId, text: "Typed.", file: recording() });
  assert.deepEqual([sent.status, sent.recap.status], [200, "processing"]);
  assert.deepEqual([onDisk.status, onDisk.text], ["processing", "Typed."]);
  assert.ok(fs.existsSync(path.join(dataDir, "media", String(onDisk.audio_url).replace("/api/media/", ""))));
  let [recap] = (await f.state()).callLogs[0].recaps;
  assert.deepEqual([recap.status, recap.failReason, recap.text], ["failed", "service", "Typed."]);

  stt = () => Response.json({ transcript: "Spoken.", language_code: "en-IN" });
  const again = () => post("api/calls/recap/[id]/retry", f.cookie, { method: "POST", params: { id: recap.id } });
  assert.equal((await again()).status, 200);
  [recap] = (await f.state()).callLogs[0].recaps;
  assert.deepEqual([recap.status, recap.text], ["ready", "Typed.\nSpoken."]);
  await again(); // already read: nothing is added twice
  [recap] = (await f.state()).callLogs[0].recaps;
  assert.equal(recap.text, "Typed.\nSpoken.");
});

test("a recap still being read when the server stopped can be tried again", async () => {
  const f = await family();
  const { callId } = await f.spoke();
  await f.recap({ callId, text: "Typed." });
  sql("UPDATE recaps SET status = 'processing', processing_started_at = ? WHERE call_id = ?", ago(6 * 60_000), callId);
  const [recap] = (await f.state()).callLogs[0].recaps;
  assert.deepEqual([recap.status, recap.failReason], ["failed", "interrupted"]);
});

test("a follow-up from a UTC server lands at 18:30 for the elder", async () => {
  const f = await family();
  await f.spoke();
  chat = () => chatSays({ sentence: 2, days: 3 });
  await f.recap({ text: "All well. She sees the doctor about her knee." });
  const [reminder] = (await f.state()).reminders;
  // Her own words, not the AI's
  assert.equal(reminder.title, 'Ask about: "She sees the doctor about her knee."');
  assert.equal(reminder.source, "recap");
  const clock = (iso: string | number) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  assert.equal(clock(reminder.dueAt), `${clock(Date.now() + 3 * DAY).split(",")[0]}, 18:30`);
});

test("no time zone: a follow-up is a number of days, never a guessed evening", async () => {
  const f = await family({});
  await f.spoke();
  chat = () => chatSays({ sentence: 1, days: 2 });
  await f.recap({ text: "She sees the doctor on Friday." });
  const [reminder] = (await f.state()).reminders;
  assert.ok(Math.abs(Date.parse(reminder.dueAt) - Date.now() - 2 * DAY) < 60_000);
});

test("no follow-up is made up when the AI fails or its answer isn't usable", async () => {
  for (const bad of [
    () => new Response("down", { status: 500 }),
    () => chatSays({ sentence: 9, days: 3 }),
    () => chatSays({ sentence: 1 }),
    () => chatSays({ sentence: 1, days: "soon" }),
    () => chatSays({ sentence: 1, days: 400 }),
    () => chatSays({ reminderTitle: "Ask about her tea" }),
  ]) {
    const f = await family();
    await f.spoke();
    chat = bad;
    await f.recap({ text: "Nice chat." });
    const { callLogs, reminders } = await f.state();
    assert.deepEqual([callLogs[0].recaps[0].text, callLogs[0].recaps[0].status], ["Nice chat.", "ready"]);
    assert.deepEqual(reminders, []);
  }
});

test("Radar quotes the note's own sentence, with a translation of that sentence", async () => {
  const f = await family();
  prism = reads(0.9, 0.1, 0.1);
  chat = (b) => chatSays(b.messages[0].content.includes("numbered sentences") ? { sentence: 2 } : { englishSummary: "AI words" });
  await f.says("It rained today. My chest hurts. Anyway, bye.");
  const { radar, notes } = await f.state();
  assert.equal(radar[0].quote, "My chest hurts.");
  assert.equal(radar[0].group, "worry");
  assert.equal(radar[0].callNow, true);
  assert.equal(radar[0].noteId, notes[0].id);
  assert.equal(notes[0].quoteTranslations["kn-IN"], "[kn-IN] My chest hurts.");
  assert.ok(!("en-IN" in notes[0].quoteTranslations)); // already English
});

test("a quote's failed translation is left out", async () => {
  const f = await family();
  prism = reads(0.9, 0.1, 0.1);
  chat = () => chatSays({ sentence: 2 });
  translate = () => new Response("down", { status: 500 });
  await f.says("It rained today. My chest hurts.");
  const [note] = (await f.state()).notes;
  assert.deepEqual([note.quoteTranslations, Object.keys(note.translations)], [{}, ["en-IN"]]);
});

test("a note nobody could judge still asks for a call, and so does one from before this change", async () => {
  const f = await family();
  prism = () => new Response("down", { status: 500 });
  await f.says("Hello there.");
  let card = await f.card();
  assert.deepEqual([card.group, card.unread, card.quote, card.callNow], ["wants_call", false, null, false]);
  await f.spoke();
  assert.equal((await f.card()).group, "good");
});

test("a newer calm note doesn't hide an older worry, however many notes came since", async () => {
  const f = await family();
  prism = reads(0.9, 0.1, 0.1);
  await f.says("My chest hurts.");
  const worry = (await f.card()).noteId;
  prism = reads(0, 0, 0);
  for (let i = 0; i < 51; i++) {
    db.insertPendingNote(f.familyId, {
      id: `calm-${i}-${f.ajji}`, memberId: f.ajji, createdAt: new Date(Date.now() + i).toISOString(), durationSec: 0,
      language: "en-IN", originalTranscript: "All good", englishSummary: "", translations: {}, mood: "", urgency: "soon",
      sourceLabel: "mic", sourceMode: "live", status: "processing",
    });
  }
  assert.equal((await f.card()).noteId, worry);
  // The page needs the note itself, for its recording and translation
  assert.ok((await f.state()).notes.some((n: { id: string }) => n.id === worry));
});

test("a weekly reminder comes round again after a call", async () => {
  const f = await family();
  const due = (days: number) =>
    sql("UPDATE call_reminders SET due_at = ? WHERE member_id = ?", ago(days * DAY), f.ajji);
  await post("api/reminders", f.cookie, { json: { memberId: f.ajji, title: "Ring her", recurrence: "weekly" } });
  due(5);
  const { callId } = await f.spoke();
  sql("UPDATE call_logs SET called_at = ? WHERE id = ?", ago(3 * DAY), callId);
  assert.equal((await f.card()).group, "good"); // spoke after it was due
  due(8); // so it was due again yesterday
  assert.equal((await f.card()).group, "follow_up");
});

test("Radar is about the family, never about me, and a call by anyone in it counts", async () => {
  const f = await family();
  const { member: ravi } = await post("api/members", f.cookie, { json: { name: "Ravi", role: "caller" } });
  const asRavi = db.createLink(f.familyId, ravi.id, "caller");
  const about = async (cookie: string) =>
    (await (await call("api/state", { cookie })).json()).radar.map((c: RadarCard) => c.memberId).sort();
  assert.deepEqual(await about(f.cookie), [f.ajji, ravi.id].sort());
  assert.deepEqual(await about(asRavi), [f.ajji, f.me].sort());
  await post("api/calls", asRavi, { json: { memberId: f.ajji, outcome: "spoke" } });
  assert.equal((await f.card()).group, "good");
  // but only the person who logged a call can undo it or add its recap
  const [log] = (await f.state()).callLogs;
  assert.equal((await f.undo(log.id)).status, 404);
  assert.equal((await f.recap({ callId: log.id, text: "x" })).status, 404);
});

test("phone, country and time zone are checked before they are saved", async () => {
  const f = await family({});
  const add = (json: object) => post("api/members", f.cookie, { json: { name: "Nani", ...json } });
  const change = (id: string, json: object) => post("api/members/[id]", f.cookie, { method: "PATCH", params: { id }, json });

  const { member } = await add({ phone: "98450 11220", country: "IN", timezone: "Asia/Kolkata" });
  assert.deepEqual([member.phone, member.country, member.timezone], ["+919845011220", "IN", "Asia/Kolkata"]);
  assert.equal((await add({ phone: "+44 7700 900123", country: "" })).member.phone, "+447700900123");

  for (const [bad, message] of [
    [{ phone: "98450 11220" }, /Start with \+/],
    [{ phone: "hello", country: "IN" }, /Start with \+/],
    [{ phone: 5 }, /Start with \+/],
    [{ country: "India" }, /country/],
    [{ country: "XX" }, /country/],
    [{ country: "ZZ" }, /country/],
    [{ country: "EU" }, /country/],
    [{ preferredLang: "fr-FR" }, /language/],
    [{ preferredLang: 5 }, /language/],
    [{ country: 5 }, /country/],
    [{ timezone: "Mars/Base" }, /time zone/],
    [{ timezone: "+05:30" }, /time zone/],
    [{ timezone: null }, /time zone/],
  ] as const) {
    for (const res of [await add(bad), await change(member.id, bad.hasOwnProperty("phone") ? { country: "", ...bad } : bad)]) {
      assert.equal(res.status, 400, JSON.stringify(bad));
      assert.match(res.error, message);
    }
  }
  const saved = (await f.state()).members.find((m: { id: string }) => m.id === member.id);
  assert.deepEqual([saved.phone, saved.country, saved.timezone], ["+919845011220", "IN", "Asia/Kolkata"]);

  // Someone added before numbers were checked can still be edited, until the number itself changes
  sql("UPDATE members SET phone = '98450 11220', country = '' WHERE id = ?", member.id);
  assert.equal((await change(member.id, { name: "Nani K", phone: "98450 11220" })).member.phone, "98450 11220");
  assert.equal((await change(member.id, { phone: "98450 11221" })).status, 400);
  const cleared = await change(member.id, { phone: "", country: "", timezone: "" });
  assert.deepEqual([cleared.member.phone, cleared.member.country, cleared.member.timezone], ["", "", ""]);
});

test("a server error is a plain sentence", async () => {
  const f = await family();
  const { callId } = await f.spoke();
  const broken = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"));
  broken.exec("ALTER TABLE recaps RENAME TO recaps_away");
  try {
    for (const [route, options] of [
      ["api/state", {}],
      ["api/calls", { json: { memberId: f.ajji, outcome: "spoke" } }],
      ["api/calls/[id]", { method: "DELETE", params: { id: callId } }],
      ["api/calls/recap", { form: { memberId: f.ajji, callId, text: "x" } }],
      ["api/calls/recap/[id]/retry", { method: "POST", params: { id: "x" } }],
      ["api/members", { json: { name: "x" } }],
      ["api/members/[id]", { method: "PATCH", json: { name: "x" }, params: { id: f.ajji } }],
      ["api/voice-note", { form: { demoText: "x" } }],
    ] as const) {
      const res = await post(route, f.cookie, options);
      assert.equal(res.status, 500, route);
      assert.doesNotMatch(res.error, /recaps|table|SQL/i, route);
    }
  } finally {
    broken.exec("ALTER TABLE recaps_away RENAME TO recaps");
    broken.close();
  }
});

test("Done on a weekly reminder that is weeks late moves it past today", async () => {
  const f = await family();
  const { reminder } = await post("api/reminders", f.cookie, { json: { memberId: f.ajji, title: "Ring her", recurrence: "weekly" } });
  sql("UPDATE call_reminders SET due_at = ? WHERE id = ?", ago(20 * DAY), reminder.id);
  assert.equal((await f.card()).group, "follow_up");
  await post("api/reminders/[id]", f.cookie, { method: "PATCH", params: { id: reminder.id }, json: { status: "done" } });
  assert.notEqual((await f.card()).group, "follow_up");
  const [next] = (await f.state()).reminders;
  assert.ok(Date.parse(next.dueAt) > Date.now() && Date.parse(next.dueAt) < Date.now() + 7 * DAY);
});

test("a reminder's date is refused if it can't be read, and never breaks the page", async () => {
  const f = await family();
  const json = { memberId: f.ajji, title: "Ring her" };
  assert.equal((await post("api/reminders", f.cookie, { json: { ...json, dueAt: "soon" } })).status, 400);
  const { reminder } = await post("api/reminders", f.cookie, { json: { ...json, dueAt: "2026-12-30T10:00:00+05:30" } });
  assert.equal(reminder.dueAt, "2026-12-30T04:30:00.000Z");
  const change = { method: "PATCH", params: { id: reminder.id }, json: { dueAt: "soon" } };
  assert.equal((await post("api/reminders/[id]", f.cookie, change)).status, 400);
  assert.equal((await call("api/state", { cookie: f.cookie })).status, 200);
});

test("two worries from one person are both on the card, and their notes come with it", async () => {
  const f = await family();
  prism = reads(0.9, 0.1, 0.1);
  await f.says("My chest hurts.");
  await f.says("I fell in the bathroom.");
  stt = () => new Response("down", { status: 503 });
  await post("api/voice-note", f.cookie, { form: { file: recording(), memberId: f.ajji, sourceLabel: "whatsapp" } });
  sql("UPDATE voice_notes SET created_at = ? WHERE original_transcript LIKE 'My chest%'", ago(DAY));
  const card = await f.card();
  assert.equal(card.quote, "My chest hurts.");
  assert.deepEqual(card.more.map((m) => [m.quote, m.unread]), [["I fell in the bathroom.", false], [null, true]]);
  const { notes } = await f.state();
  for (const { noteId } of card.more) {
    const note = notes.find((n: { id: string }) => n.id === noteId);
    assert.ok(note.audioUrl);
    assert.equal(note.urgency, "today"); // Group marks these as being on Radar
  }
  await f.spoke();
  assert.deepEqual([(await f.card()).group, (await f.card()).more], ["good", []]);
});

test("Try again keeps an unread note's place on Radar until it is really read", async () => {
  const f = await family();
  await f.spoke();
  stt = () => new Response("down", { status: 503 });
  await post("api/voice-note", f.cookie, { form: { file: recording(), memberId: f.ajji, sourceLabel: "whatsapp" } });
  const unread = await f.card();
  assert.deepEqual([unread.group, unread.unread], ["wants_call", true]);
  const during: RadarCard[] = [];
  const again = () =>
    post("api/voice-note/[id]/retry", f.cookie, { method: "POST", params: { id: unread.noteId! } });
  stt = async () => (during.push(await f.card()), new Response("down", { status: 503 }));
  await again();
  stt = async () => (during.push(await f.card()), Response.json({ transcript: "I fell down.", language_code: "en-IN" }));
  prism = reads(0.9, 0.1, 0.1);
  assert.equal((await f.card()).unread, true);
  await again();
  for (const card of during) {
    assert.deepEqual([card.group, card.listening, card.noteId, card.waitingSince], ["wants_call", true, unread.noteId, unread.waitingSince]);
  }
  assert.equal(during.length, 2);
  assert.deepEqual([(await f.card()).group, (await f.card()).quote], ["worry", "I fell down."]);
});

test("a recap that failed can be reached however many calls came after it", async () => {
  const f = await family();
  const { callId } = await f.spoke();
  stt = () => new Response("down", { status: 503 });
  await f.recap({ callId, file: recording() });
  sql("UPDATE call_logs SET called_at = ? WHERE id = ?", ago(9 * DAY), callId);
  for (let i = 0; i < 31; i++) db.logCall(f.familyId, f.me, f.ajji, "spoke");
  const { callLogs } = await f.state();
  assert.equal(callLogs.length, 31);
  assert.equal(callLogs.at(-1).id, callId);
  const listed = async () => callsToList((await f.state()).callLogs).map((c) => c.id);
  const withOld = [...callLogs.slice(0, 5).map((c: { id: string }) => c.id), callId];
  assert.deepEqual(await listed(), withOld);
  // Tried again and read: it stays for a while, so its words don't vanish as they arrive
  stt = () => Response.json({ transcript: "She was happy.", language_code: "en-IN" });
  await post("api/calls/recap/[id]/retry", f.cookie, { method: "POST", params: { id: callLogs.at(-1).recaps[0].id } });
  assert.equal((await f.state()).callLogs.at(-1).note, "She was happy.");
  assert.deepEqual(await listed(), withOld);
  sql("UPDATE recaps SET processing_started_at = ? WHERE call_id = ?", ago(DAY / 12), callId);
  assert.equal((await listed()).length, 5);
});

test("a recap sent again with the same id is saved once", async () => {
  const f = await family();
  await f.spoke();
  const id = "ab".repeat(16);
  const files = () => fs.readdirSync(path.join(dataDir, "media", "recaps")).length;
  const before = files();
  const both = await Promise.all([1, 2].map(() => f.recap({ id, text: "Hello.", file: recording() })));
  both.push(await f.recap({ id, text: "Hello.", file: recording() })); // and once more, much later
  assert.deepEqual(both.map((r) => [r.status, r.recap.id]), [[200, id], [200, id], [200, id]]);
  const { callLogs } = await f.state();
  assert.equal(callLogs[0].recaps.length, 1);
  assert.equal(callLogs[0].note, "Hello.\nShe sounded fine.");
  assert.equal(files(), before + 1); // no recording left that nothing points to

  // Another family's id is no reason to lose mine, or to learn that it exists
  const g = await family();
  await g.spoke();
  const sent = await g.recap({ id, text: "Mine." });
  assert.equal(sent.status, 200);
  assert.notEqual(sent.recap.id, id);
  assert.equal((await g.state()).callLogs[0].note, "Mine.");
  // Nor is one from somebody else in my own family
  const { member: ravi } = await post("api/members", f.cookie, { json: { name: "Ravi", role: "caller" } });
  const asRavi = db.createLink(f.familyId, ravi.id, "caller");
  await post("api/calls", asRavi, { json: { memberId: f.ajji, outcome: "spoke" } });
  assert.notEqual((await post("api/calls/recap", asRavi, { form: { memberId: f.ajji, id, text: "Ravi's." } })).recap.id, id);
});

test("a follow-up says whose recap it came from", async () => {
  const f = await family();
  await f.spoke();
  chat = () => chatSays({ sentence: 1, days: 2 });
  await f.recap({ text: "She sees the doctor." });
  await post("api/reminders", f.cookie, { json: { memberId: f.ajji, title: "Ring her" } });
  const { reminders } = await f.state();
  assert.deepEqual(reminders.map((r: { callerId: string }) => r.callerId).sort(), ["", f.me].sort());
});

test("an extreme date is refused, and one already saved can't stop the server", async () => {
  const f = await family();
  const json = { memberId: f.ajji, title: "Ring her", recurrence: "daily" };
  const { reminder } = await post("api/reminders", f.cookie, { json });
  const change = (body: object) =>
    post("api/reminders/[id]", f.cookie, { method: "PATCH", params: { id: reminder.id }, json: body });
  for (const dueAt of ["-100000-01-01T00:00:00Z", ago(367 * DAY), ago(-3660 * DAY), "+200000-01-01T00:00:00Z", -9e14]) {
    assert.equal((await post("api/reminders", f.cookie, { json: { ...json, dueAt } })).status, 400, String(dueAt));
    assert.equal((await change({ dueAt, status: "done" })).status, 400, String(dueAt));
  }
  assert.equal((await change({ snoozeHours: 1e9 })).status, 400);
  assert.equal((await change({ snoozeHours: 1e300 })).status, 400);
  for (const old of ["-100000-01-01T00:00:00.000Z", "0050-06-01T00:00:00.000Z"]) {
    sql("UPDATE call_reminders SET due_at = ? WHERE id = ?", old, reminder.id);
    const started = Date.now();
    assert.equal((await change({ status: "done" })).status, 200);
    assert.ok(Date.now() - started < 500, `${Date.now() - started} ms`);
    const due = Date.parse((await f.state()).reminders[0].dueAt);
    assert.ok(due > Date.now() && due <= Date.now() + 2 * DAY, new Date(due).toISOString());
  }
});

/** The browser's side of a recap. `net` decides what happens to each request, and whether its answer comes back. */
async function browser(f: Awaited<ReturnType<typeof family>>) {
  const { callId } = await f.spoke();
  const find = async (): Promise<CallLogEntry> => (await f.state()).callLogs.find((c: CallLogEntry) => c.id === callId);
  const log = await find();
  const sarvam = globalThis.fetch;
  const gates: Array<() => void> = [];
  const page = {
    net: "ok" as "ok" | "slow" | "lost" | "dead" | "silent",
    sent: [] as string[],
    me: f.me,
    log,
    box: () => boxOf(f.me, callId),
    /** A recap is stored on the phone first, so its request goes out a moment after Save. */
    async asked() {
      const n = page.sent.length;
      await until(() => page.sent.length > n, "no request went out");
    },
    answer: () => gates.shift()!(),
    type: (text: string) => writeWords(f.me, log, text),
    record: (words: string) => keepRecording(f.me, log, new Blob([words], { type: "audio/webm" })),
    save: () => saveRecap(f.me, log, () => {}),
    turnsUp: async () => settleRecaps((await f.state()).callLogs, f.me),
    /** What the server has: the words typed, and what is in each recording. */
    async saved() {
      const { recaps } = await find();
      const files = recaps.filter((r) => r.audioUrl).map((r) => path.join(dataDir, "media", r.audioUrl!.replace("/api/media/", "")));
      return { typed: recaps.map((r) => r.text.split("\n")[0]).filter((t) => t !== "She sounded fine."), audio: files.map((file) => fs.readFileSync(file, "utf8")).sort() };
    },
  };
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    if (url !== "/api/calls/recap") return sarvam(url as string, init);
    const mode = page.net;
    const form = Object.fromEntries((init!.body as FormData).entries()) as Record<string, string | Blob>;
    page.sent.push(String(form.id));
    if (mode === "dead") throw new TypeError("Failed to fetch");
    if (mode === "silent") {
      return new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason)));
    }
    if (mode === "slow") await new Promise<void>((go) => gates.push(go));
    const headers = Object.fromEntries(new Headers(init!.headers).entries());
    const res = await call("api/calls/recap", { cookie: f.cookie, form, headers });
    if (mode === "lost") throw new TypeError("Failed to fetch");
    return res;
  }) as typeof fetch;
  return page;
}

test("only one save of a recap is under way, whatever is tapped or opened", async () => {
  const p = await browser(await family());
  p.type("Hello.");
  p.record("one");
  p.net = "slow";
  const first = p.save();
  assert.deepEqual([p.box()!.saving, p.box()!.text, p.box()!.audio], [true, "", null]);
  await p.asked();
  // The tab was changed and the form opened again: more is typed and recorded, and Save tapped twice
  p.type("She fell.");
  p.record("two");
  await Promise.all([p.save(), p.save()]);
  assert.equal(p.sent.length, 1);
  assert.equal(p.box()!.text, "She fell."); // still in the form, not saved
  p.answer();
  await first;
  assert.deepEqual(await p.saved(), { typed: ["Hello."], audio: ["one"] });
  assert.deepEqual([p.box()!.saving, p.box()!.text, p.box()!.items.length], [false, "She fell.", 0]);
  p.net = "ok";
  await p.save();
  assert.deepEqual(await p.saved(), { typed: ["Hello.", "She fell."], audio: ["one", "two"] });
  assert.equal(p.box(), undefined);
});

test("a recording still being made when a lost save turns up is kept, and is the only one left to save", async () => {
  const p = await browser(await family());
  p.type("Hello.");
  p.record("one");
  p.net = "lost";
  await p.save();
  let stop!: () => void;
  const rec: Recorder = {
    state: "recording", finishing: false, seconds: 3, brief: false, blob: null, error: null,
    start: () => new Promise((done) => (stop = () => ((rec.blob = new Blob(["two"], { type: "audio/webm" })), done()))),
    stop: () => stop(),
    clear: () => (rec.blob = null),
  };
  const clip = recordClip(rec).then((made) => keepRecording(p.me, p.log, made!.blob));
  await p.turnsUp();
  assert.equal(p.box(), undefined); // the first was saved
  rec.stop(); // the form may have closed by now
  await clip;
  assert.deepEqual([p.box()!.items, await p.box()!.audio!.text()], [[], "two"]);
  p.net = "ok";
  await p.save();
  assert.deepEqual(await p.saved(), { typed: ["Hello."], audio: ["one", "two"] });
});

test("words added after a save that worked are never dropped when the next save fails", async () => {
  const p = await browser(await family());
  p.type("Hello.");
  p.net = "slow";
  const first = p.save();
  await p.asked();
  p.type("She fell.");
  p.answer();
  await first;
  p.net = "dead";
  await p.save();
  assert.deepEqual(p.box()!.items.map((i) => i.text), ["She fell."]);
  assert.match(p.box()!.problem!, /connection/);
  p.net = "ok";
  await p.save();
  assert.deepEqual((await p.saved()).typed, ["Hello.", "She fell."]);
});

test("a lost answer: whatever happens next, each recording and each sentence is saved exactly once", async () => {
  const more = {
    nothing: () => {},
    "a new recording": (p: Awaited<ReturnType<typeof browser>>) => p.record("two"),
    words: (p: Awaited<ReturnType<typeof browser>>) => p.type("More."),
    both: (p: Awaited<ReturnType<typeof browser>>) => (p.record("two"), p.type("More.")),
  };
  for (const [name, add] of Object.entries(more)) {
    for (const net of ["lost", "dead"] as const) {
      for (const seen of [true, false]) {
        const p = await browser(await family());
        p.type("Hello.");
        p.record("one");
        p.net = net;
        await p.save();
        const [item] = p.box()!.items;
        assert.equal(p.box()!.saving, false);
        add(p);
        if (seen) await p.turnsUp();
        assert.equal(p.box()?.items.length ?? 0, seen && net === "lost" ? 0 : 1, name);
        p.net = "ok";
        await p.save();
        const want = {
          typed: ["Hello.", ...(/words|both/.test(name) ? ["More."] : [])],
          audio: ["one", ...(/recording|both/.test(name) ? ["two"] : [])],
        };
        assert.deepEqual(await p.saved(), want, `${name}, ${net}, ${seen}`);
        assert.equal(p.box(), undefined);
        assert.ok(p.sent.filter((id) => id === item.id).length >= 1);
      }
    }
  }
});

test("a save that never answers stops waiting, and goes out again with the same id", async () => {
  const p = await browser(await family());
  p.record("one");
  p.net = "silent";
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const saving = p.save();
    await p.asked();
    mock.timers.tick(59_000);
    assert.equal(p.box()!.saving, true);
    mock.timers.tick(2_000);
    await saving;
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual([p.box()!.saving, p.box()!.items.length], [false, 1]);
  p.net = "ok";
  await p.save();
  assert.equal(p.sent[0], p.sent[1]);
  assert.deepEqual((await p.saved()).audio, ["one"]);
});

test("a save that turns up while it is still waiting doesn't hold back the next one, and shows no error", async () => {
  const p = await browser(await family());
  p.type("Hello.");
  p.net = "dead";
  await p.save();
  p.type("More.");
  p.net = "lost";
  await p.save(); // sends the first again, and its answer is lost
  await p.turnsUp();
  assert.deepEqual(p.box()!.items.map((i) => i.text), ["More."]);
  p.net = "ok";
  await p.save();
  assert.deepEqual((await p.saved()).typed, ["Hello.", "More."]);
});

test("a second recording never replaces the first, and what isn't saved is only shown to whoever made it", async () => {
  const f = await family();
  const p = await browser(f);
  p.record("one");
  p.record("two");
  p.type("  ");
  assert.equal(hasRecording(), true);
  assert.deepEqual(waitingBoxes(f.me).map((b) => b.call.id), [p.log.id]);
  assert.deepEqual([waitingBoxes("ravi"), boxOf("ravi", p.log.id), othersWaiting("ravi"), othersWaiting(f.me)], [[], undefined, true, false]);
  await p.save();
  assert.deepEqual(await p.saved(), { typed: [], audio: ["one", "two"] });
  assert.deepEqual([waitingBoxes(f.me), hasRecording()], [[], false]);

  // Another person's link was opened on this phone meanwhile: the server refuses, and it all stays
  p.record("three");
  const other = await family();
  f.cookie = other.cookie;
  await p.save();
  assert.match(p.box()!.problem!, /Someone else's link/);
  assert.equal(p.box()!.items.length, 1);
});

/** Every recap in the family, and the call it is on. */
const recapsOf = async (f: Awaited<ReturnType<typeof family>>) =>
  ((await f.state()).callLogs as CallLogEntry[]).flatMap((c) => c.recaps.map((r) => [c.id, r.text.split("\n")[0], Boolean(r.audioUrl)]));

test("a recap whose call was undone on another phone joins my last call with them", async () => {
  const f = await family();
  const { callId: older } = await f.spoke();
  sql("UPDATE call_logs SET called_at = ? WHERE id = ?", ago(DAY), older);
  const p = await browser(f);
  p.type("Hello.");
  p.record("one");
  p.net = "dead";
  await p.save();
  assert.equal((await f.undo(p.log.id)).status, 200);
  p.net = "lost"; // saved, and nobody heard so
  await p.save();
  p.net = "ok";
  await p.save();
  assert.deepEqual(await recapsOf(f), [[older, "Hello.", true]]);
  assert.equal(p.box(), undefined);
});

test("the only call was undone: the recap waits, and We spoke then Try again saves it", async () => {
  const f = await family();
  const p = await browser(f);
  p.type("Hello.");
  p.record("one");
  p.net = "dead";
  await p.save();
  assert.equal(p.box()!.refused, null); // no connection says nothing about the call
  await f.undo(p.log.id);
  p.net = "ok";
  await p.save();
  assert.deepEqual([p.box()!.refused, p.box()!.problem], ["no_call", "Tap Call, then We spoke. Then try this again."]);
  await p.turnsUp();
  assert.match(p.box()!.problem!, /then We spoke/);
  const { callId } = await f.spoke();
  await p.turnsUp();
  assert.equal(p.box()!.problem, null); // they did what it asked
  assert.equal(p.box()!.items.length, 1);
  await p.save();
  assert.deepEqual(await recapsOf(f), [[callId, "Hello.", true]]);
  assert.equal(p.box(), undefined);
});

test("someone else's call id is the same as one that doesn't exist", async () => {
  const f = await family();
  const g = await family();
  const { callId: theirs } = await g.spoke(); // another family's
  const { member: ravi } = await post("api/members", f.cookie, { json: { name: "Ravi", role: "caller" } });
  const asRavi = db.createLink(f.familyId, ravi.id, "caller");
  const { callId: ravis } = await post("api/calls", asRavi, { json: { memberId: f.ajji, outcome: "spoke" } });
  const { callId: withRavi } = await post("api/calls", f.cookie, { json: { memberId: ravi.id, outcome: "spoke" } }); // mine, not with Ajji
  const ids = [theirs, ravis, withRavi];

  const missing = await f.recap({ callId: "nothing", text: "Hello." });
  assert.deepEqual([missing.status, missing.code], [404, "no_call"]);
  for (const callId of ids) assert.deepEqual(await f.recap({ callId, text: "Hello." }), missing);

  const { callId: mine } = await f.spoke();
  for (const callId of ids) assert.equal((await f.recap({ callId, text: "Hello." })).status, 200);
  assert.deepEqual(await recapsOf(f), ids.map(() => [mine, "Hello.", false]));
  assert.deepEqual(await recapsOf(g), []);
});

test("the same recap sent twice around an undo is saved once", async () => {
  const f = await family();
  const { callId: older } = await f.spoke();
  sql("UPDATE call_logs SET called_at = ? WHERE id = ?", ago(DAY), older);
  const { callId } = await f.spoke();
  const send = () => f.recap({ callId, id: "cd".repeat(16), text: "Hello.", file: recording() });
  await Promise.all([send(), f.undo(callId), send()]);
  assert.equal((await send()).status, 200);
  const saved = await recapsOf(f);
  assert.equal(saved.length, 1);
  assert.ok([older, callId].includes(String(saved[0][0])));
});

test("the person was removed: the recap can't be saved, says why, and stays on the phone", async () => {
  const f = await family();
  const p = await browser(f);
  p.record("one");
  await call("api/members/[id]", { cookie: f.cookie, method: "DELETE", params: { id: f.ajji } });
  await p.save();
  assert.equal(p.box()!.refused, "no_member");
  assert.match(p.box()!.problem!, /removed from your family/);
  assert.equal(await p.box()!.items[0].audio!.text(), "one");
});

test("a recap with no words in it can be dismissed, and keeps its recording", async () => {
  const f = await family();
  const { callId } = await f.spoke();
  stt = () => Response.json({ transcript: " ", language_code: null });
  await f.recap({ callId, file: recording() });
  sql("UPDATE call_logs SET called_at = ? WHERE id = ?", ago(9 * DAY), callId);
  for (let i = 0; i < 6; i++) db.logCall(f.familyId, f.me, f.ajji, "spoke");
  const old = async () => callsToList((await f.state()).callLogs).find((c) => c.id === callId);
  const [recap] = (await old())!.recaps;
  assert.equal(recap.failReason, "no_speech");
  const dismiss = (id: string) => post("api/calls/recap/[id]/dismiss", f.cookie, { method: "POST", params: { id } });
  const sent = await dismiss(recap.id);
  assert.equal(sent.status, 200);
  assert.equal(await old(), undefined);
  const saved = sent.callLogs.find((c: { id: string }) => c.id === callId);
  assert.deepEqual([saved.recaps[0].status, saved.recaps[0].audioUrl], ["ready", recap.audioUrl]);
  assert.equal((await dismiss("nothing")).status, 404);

  // One that may still be read can't be dismissed by mistake
  stt = () => new Response("down", { status: 503 });
  const newest = (await f.state()).callLogs[0].id;
  await f.recap({ callId: newest, file: recording() });
  const [failed] = (await f.state()).callLogs[0].recaps;
  assert.equal((await dismiss(failed.id)).status, 200);
  assert.equal((await f.state()).callLogs[0].recaps[0].status, "failed");
});

test("one bad reminder never stops the page loading", async () => {
  const f = await family();
  const { reminder } = await post("api/reminders", f.cookie, { json: { memberId: f.ajji, title: "Ring her" } });
  const latest = new Date(8.64e15).toISOString();
  for (const due of [latest, new Date(-8.64e15).toISOString(), "+275760-09-12T23:59:00.000Z", "-271821-04-21T00:00:00.000Z", "0000-01-01T00:00:00.000Z", "soon", ""]) {
    for (const recurrence of ["once", "daily", "weekly", "hourly"]) {
      for (const zone of ["Asia/Kolkata", "America/Los_Angeles", ""]) {
        sql("UPDATE call_reminders SET due_at = ?, recurrence = ? WHERE id = ?", due, recurrence, reminder.id);
        sql("UPDATE members SET timezone = ? WHERE id = ?", zone, f.ajji);
        assert.equal((await call("api/state", { cookie: f.cookie })).status, 200, `${due} ${recurrence} ${zone}`);
      }
    }
  }
  // Done on a date nobody can read works as if it were due now, so the next one is tomorrow
  for (const due of ["soon", ""]) {
    sql("UPDATE call_reminders SET due_at = ?, recurrence = 'daily' WHERE id = ?", due, reminder.id);
    const done = await post("api/reminders/[id]", f.cookie, { method: "PATCH", params: { id: reminder.id }, json: { status: "done" } });
    assert.equal(done.status, 200, due);
    const ahead = Date.parse(done.reminder.dueAt) - Date.now();
    assert.ok(ahead > 0.9 * DAY && ahead < 1.1 * DAY, done.reminder.dueAt);
  }
  sql("UPDATE call_reminders SET due_at = ?, recurrence = 'daily'", latest);
  assert.equal((await f.card()).followUpId, null); // it isn't due yet
});

test("what is written about a person or a family has a longest size, and an older longer one doesn't stop other changes", async () => {
  const f = await family({});
  const add = (json: object) => post("api/members", f.cookie, { json: { name: "Nani", ...json } });
  const change = (id: string, json: object) => post("api/members/[id]", f.cookie, { method: "PATCH", params: { id }, json });
  const longest = { name: 60, relation: 40, city: 60, bio: 500 };
  const full = Object.fromEntries(Object.entries(longest).map(([field, most]) => [field, "x".repeat(most)]));
  const { member } = await add(full);
  for (const [field, most] of Object.entries(longest)) {
    assert.equal(member[field].length, most);
    for (const res of [await add({ [field]: "x".repeat(most + 1) }), await change(member.id, { [field]: "x".repeat(most + 1) })]) {
      assert.equal(res.status, 400, field);
      assert.match(res.error, new RegExp(`${most} characters at most`));
    }
    for (const res of [await add({ [field]: 5 }), await change(member.id, { [field]: ["x"] })]) assert.equal(res.status, 400, field);
  }
  const { members } = await f.state();
  assert.deepEqual(members.find((m: { id: string }) => m.id === member.id), member);

  // From before there was a limit. The form sends every field, also the ones nobody touched.
  const old = { ...full, relation: "r".repeat(300), bio: "b".repeat(2000) };
  db.updateMember(f.familyId, member.id, old);
  const edited = await change(member.id, { ...old, city: "Mysuru" });
  assert.deepEqual([edited.status, edited.member.city, edited.member.relation, edited.member.bio], [200, "Mysuru", old.relation, old.bio]);
  assert.equal((await change(member.id, { relation: "r".repeat(299) })).status, 400);
  assert.equal((await change(member.id, { relation: "Aunt" })).member.relation, "Aunt");

  const rename = (name: unknown) => post("api/family", f.cookie, { method: "PATCH", json: { name } });
  assert.equal((await rename("x".repeat(60))).family.name.length, 60);
  for (const bad of ["x".repeat(61), 5, "  "]) assert.equal((await rename(bad)).status, 400);
  const start = (more: object) => post("api/families", "", { json: { familyName: "A", myName: "B", language: "en-IN", ...more } });
  for (const more of [{ familyName: "x".repeat(61) }, { myName: "x".repeat(61) }]) assert.match((await start(more)).error, /60 characters at most/);

  // A reminder has two fields that are picked, not typed
  const { status } = await post("api/reminders", f.cookie, { json: { memberId: f.ajji, title: "x", recurrence: "x".repeat(99) } });
  const { reminder } = await post("api/reminders", f.cookie, { json: { memberId: f.ajji, title: "x", recurrence: "weekly" } });
  const moved = await post("api/reminders/[id]", f.cookie, { method: "PATCH", params: { id: reminder.id }, json: { status: "x".repeat(99) } });
  assert.deepEqual([status, reminder.recurrence, moved.status], [400, "weekly", 400]);
});

test("a family can have 30 people", async () => {
  const f = await family({});
  const add = () => post("api/members", f.cookie, { json: { name: "Nani" } });
  while ((await f.state()).members.length < 30) assert.equal((await add()).status, 200);
  const all = await Promise.all([add(), add()]);
  assert.deepEqual(all.map((r) => [r.status, r.error]), Array(2).fill([400, "A family can have 30 people at most."]));
  assert.equal((await f.state()).members.length, 30);
});
