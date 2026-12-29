import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, before, beforeEach, mock, test } from "node:test";
import { API, call, load } from "./call-route.fixture";
import { siteToken } from "./site-password";
import type { MemoryItem } from "./types";

// Two real families, used only through the route handlers, as two strangers' phones would.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-privacy-"));
const HEARD = "ಅಜ್ಜಿ ರಹಸ್ಯ ಮಾತು";

let db: typeof import("./db");
let storage: typeof import("./storage");
let sarvamCalls: string[] = [];

before(async () => {
  process.env.DATA_DIR = dataDir;
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  db = await import("./db");
  storage = await import("./storage");
});

beforeEach(() => {
  mock.method(console, "error", () => {});
  mock.method(console, "warn", () => {});
  sarvamCalls = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    sarvamCalls.push(u);
    if (u.endsWith("/speech-to-text")) return Response.json({ transcript: HEARD, language_code: "kn-IN" });
    const body = JSON.parse(String(init?.body));
    if (u.endsWith("/chat/completions")) {
      const content = JSON.stringify({ englishSummary: "Secret words", sentence: 1, days: 2 });
      return Response.json({ choices: [{ message: { content } }] });
    }
    if (u.endsWith("/systemone")) {
      return Response.json({ answers: { worry: { noul: 0.9 }, over: { noul: 0.1 }, call: { noul: 0.9 }, body: { noul: 0 } } });
    }
    if (u.endsWith("/translate")) return Response.json({ translated_text: `[${body.target_language_code}] ${body.input}` });
    if (u.endsWith("/text-to-speech")) return Response.json({ audios: [Buffer.from("fake wav").toString("base64")] });
    throw new Error(`Unexpected request to ${u}`);
  }) as typeof fetch;
});

const cookieFrom = (res: Response) => /^kc_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1] ?? "";
const mediaParams = (url: string) => {
  const [category, filename] = url.replace("/api/media/", "").split("/");
  return { category, filename };
};
const getMedia = (url: string, cookie?: string, headers?: Record<string, string>) =>
  call("api/media/[category]/[filename]", { cookie, params: mediaParams(url), headers });
const getState = async (cookie: string) => (await call("api/state", { cookie })).json();

async function newFamily(name: string, me: string): Promise<{ cookie: string; me: string; familyId: string }> {
  const res = await call("api/families", {
    json: { familyName: name, myName: me, language: "en-IN", timezone: "Europe/London" },
  });
  assert.equal(res.status, 200);
  const cookie = cookieFrom(res);
  // The only time they are given it, and without it a cleared browser is locked out for good
  assert.equal((await res.json()).link, `/f/${cookie}`);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const session = db.sessionForToken(cookie)!;
  return { cookie, me: session.memberId, familyId: session.familyId };
}

async function addMember(cookie: string, name: string, role: "caller" | "elder", extra = {}): Promise<string> {
  const res = await call("api/members", { cookie, json: { name, role, preferredLang: "kn-IN", ...extra } });
  assert.equal(res.status, 200);
  return (await res.json()).member.id;
}

async function linkFor(cookie: string, memberId: string, reset = false): Promise<string> {
  const res = await call("api/links", { cookie, json: { memberId, reset } });
  assert.equal(res.status, 200);
  return (await res.json()).link.replace("/f/", "");
}

const recording = () => new Blob(["fake audio"], { type: "audio/webm" });

/** Family A with something of every kind in it, and family B, which must never see any of it. */
async function twoFamilies() {
  const a = await newFamily("Alpha Household", "Aarav Secretname");
  const b = await newFamily("Beta Household", "Bina");
  const ajji = await addMember(a.cookie, "Kamala Secretname", "elder", { phone: "+44 7700 900123", city: "Secretville" });
  const sent = await call("api/voice-note", {
    cookie: a.cookie,
    form: { file: recording(), memberId: ajji, sourceLabel: "whatsapp" },
  });
  assert.equal(sent.status, 200);
  const note = (await sent.json()).note;
  const rem = await call("api/reminders", { cookie: a.cookie, json: { memberId: ajji, title: "Secret reminder" } });
  const reminder = (await rem.json()).reminder;
  const photo = (await storage.saveUploadedMedia("memories", new Blob(["x"], { type: "image/png" }))).url;
  const story = (await storage.saveUploadedMedia("stories", recording())).url;
  const memory: MemoryItem = {
    id: crypto.randomUUID(),
    title: "Secret photo",
    yearLabel: "1990",
    placeLabel: "Secretville",
    memberId: ajji,
    imageUrl: photo,
    storyAudioUrl: story,
    interviewPrompt: { "en-IN": "", "hi-IN": "", "kn-IN": "" },
    createdAt: new Date().toISOString(),
    sourceMode: "live",
  };
  db.insertMemoryRecord(a.familyId, memory);
  const { callId } = await (await call("api/calls", { cookie: a.cookie, json: { memberId: ajji, outcome: "spoke" } })).json();
  await call("api/calls/recap", { cookie: a.cookie, form: { memberId: ajji, callId, file: recording(), text: "Secret recap" } });
  const recap = (await getState(a.cookie)).callLogs[0].recaps[0];
  return { a, b, ajji, note, reminder, memory, photo, story, callId, recap };
}

test("family B gets 404 for family A's note, retry, delete, member, reminder, photo and audio link", async () => {
  const { a, b, ajji, note, reminder, photo, story, callId, recap } = await twoFamilies();
  const theirs = await addMember(b.cookie, "Bela", "elder");
  assert.equal((await call("api/calls", { cookie: b.cookie, json: { memberId: theirs, outcome: "spoke" } })).status, 200);
  const asB = { cookie: b.cookie };
  const before = JSON.stringify(await getState(a.cookie));
  const tries: [string, Promise<Response>][] = [
    ["note status", call("api/voice-note/[id]", { ...asB, params: { id: note.id } })],
    ["retry", call("api/voice-note/[id]/retry", { ...asB, method: "POST", params: { id: note.id } })],
    ["delete note", call("api/voice-note/[id]", { ...asB, method: "DELETE", params: { id: note.id } })],
    ["change member", call("api/members/[id]", { ...asB, method: "PATCH", json: { name: "Hacked" }, params: { id: ajji } })],
    ["delete member", call("api/members/[id]", { ...asB, method: "DELETE", params: { id: ajji } })],
    ["change reminder", call("api/reminders/[id]", { ...asB, method: "PATCH", json: { status: "done" }, params: { id: reminder.id } })],
    ["delete reminder", call("api/reminders/[id]", { ...asB, method: "DELETE", params: { id: reminder.id } })],
    ["photo", getMedia(photo, b.cookie)],
    ["story", getMedia(story, b.cookie)],
    ["audio", getMedia(note.audioUrl, b.cookie)],
    // Ids inside a body
    ["note as", call("api/voice-note", { ...asB, form: { file: recording(), memberId: ajji, sourceLabel: "whatsapp" } })],
    ["reminder for", call("api/reminders", { ...asB, json: { memberId: ajji, title: "x" } })],
    ["call to", call("api/calls", { ...asB, json: { memberId: ajji, outcome: "spoke" } })],
    ["undo call", call("api/calls/[id]", { ...asB, method: "DELETE", params: { id: callId } })],
    ["recap of", call("api/calls/recap", { ...asB, form: { memberId: ajji, text: "x" } })],
    ["recap retry", call("api/calls/recap/[id]/retry", { ...asB, method: "POST", params: { id: recap.id } })],
    ["recap dismiss", call("api/calls/recap/[id]/dismiss", { ...asB, method: "POST", params: { id: recap.id } })],
    ["recap audio", getMedia(recap.audioUrl, b.cookie)],
    ["voice of", call("api/tts", { ...asB, json: { text: "x", memberId: ajji } })],
    ["link for", call("api/links", { ...asB, json: { memberId: ajji } })],
    ["reset link of", call("api/links", { ...asB, json: { memberId: a.me, reset: true } })],
  ];
  for (const [what, answer] of tries) assert.equal((await answer).status, 404, what);
  assert.equal(JSON.stringify(await getState(a.cookie)), before);
  assert.deepEqual((await getState(b.cookie)).notes, []);
  // The refused upload must not leave a file behind either
  assert.equal(fs.readdirSync(path.join(dataDir, "media", "notes")).length, 1);
  assert.equal(fs.readdirSync(path.join(dataDir, "media", "recaps")).length, 1);

  // A recap sent with the id of family A's call goes to B's own call, as with an id that doesn't exist
  const sent = await call("api/calls/recap", { ...asB, form: { memberId: theirs, callId, file: recording() } });
  assert.equal(sent.status, 200);
  assert.ok(!(await sent.text()).includes(callId));
  assert.equal(JSON.stringify(await getState(a.cookie)), before);
  assert.deepEqual((await getState(b.cookie)).callLogs.map((c: { recaps: unknown[] }) => c.recaps.length), [1]);
});

test("family B's state contains no text, name, phone or link from family A", async () => {
  const { a, b, ajji, note, callId, recap } = await twoFamilies();
  await call("api/tts", { cookie: a.cookie, json: { text: "Secret speech" } });
  const text = JSON.stringify(await getState(b.cookie));
  for (const secret of ["Secret", "Alpha", "Aarav", "Kamala", "7700", HEARD, ajji, a.me, a.familyId, a.cookie, note.id, note.audioUrl, callId, recap.id, recap.audioUrl]) {
    assert.ok(!text.includes(secret), secret);
  }
  // Or the check above proves nothing. Radar's quote goes only to its own family too.
  const own = await getState(a.cookie);
  for (const words of [HEARD, "Secret recap", callId, recap.audioUrl]) assert.ok(JSON.stringify(own).includes(words));
  await call("api/voice-note", { cookie: a.cookie, form: { file: recording(), memberId: ajji, sourceLabel: "whatsapp" } });
  assert.equal((await getState(a.cookie)).radar[0].quote, HEARD);
  assert.deepEqual((await getState(b.cookie)).radar, []);
});

test("a copied audio link gives 401 without a cookie and 404 with family B's", async () => {
  const { a, b, note } = await twoFamilies();
  assert.equal((await getMedia(note.audioUrl)).status, 401);
  assert.equal((await getMedia(note.audioUrl, b.cookie)).status, 404);
  const mine = await getMedia(note.audioUrl, a.cookie);
  assert.equal(mine.status, 200);
  assert.equal(mine.headers.get("cache-control"), "private, no-store");
  assert.equal(await mine.text(), "fake audio");
});

test("AI speech made for family A gives 404 to family B", async () => {
  const { a, b } = await twoFamilies();
  const say = async (cookie: string) =>
    (await (await call("api/tts", { cookie, json: { text: "Same words" } })).json()).audioUrl;
  const urlA = await say(a.cookie);
  assert.equal((await getMedia(urlA, b.cookie)).status, 404);
  // The same words in family B are a separate clip, and don't take family A's away
  const urlB = await say(b.cookie);
  assert.notEqual(urlB, urlA);
  assert.equal((await getMedia(urlA, a.cookie)).status, 200);
  assert.equal((await getMedia(urlB, b.cookie)).status, 200);
  assert.equal((await getMedia(urlB, a.cookie)).status, 404);
});

// An open stream keeps the test process alive, so close them even when a test fails
let openStreams: ReadableStreamDefaultReader[] = [];
afterEach(async () => {
  await Promise.all(openStreams.map((reader) => reader.cancel()));
  openStreams = [];
});

/** Everything a live stream has sent so far. */
async function listen(cookie: string) {
  const res = await call("api/events", { cookie });
  assert.equal(res.status, 200);
  const reader = res.body!.getReader();
  openStreams.push(reader);
  const heard = { text: "", closed: false };
  (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      heard.text += new TextDecoder().decode(value);
    }
    heard.closed = true;
  })();
  await tick();
  return heard;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

test("family B's live stream stays silent when family A saves a note", async () => {
  const { a, b, ajji } = await twoFamilies();
  const streamA = await listen(a.cookie);
  const streamB = await listen(b.cookie);
  const quiet = streamB.text;
  await call("api/voice-note", { cookie: a.cookie, form: { file: recording(), memberId: ajji, sourceLabel: "whatsapp" } });
  await tick();
  assert.match(streamA.text, /"topic":"notes"/);
  assert.equal(streamB.text, quiet);
});

test("a live stream ends once its link is reset, or its person is removed", async () => {
  const { a, ajji } = await twoFamilies();
  const sister = await addMember(a.cookie, "Sister", "caller");
  const first = await listen(await linkFor(a.cookie, sister));
  const second = await linkFor(a.cookie, sister, true);
  await tick();
  assert.equal(first.closed, true);
  const afterReset = first.text;
  const other = await listen(second);
  await call("api/reminders", { cookie: a.cookie, json: { memberId: ajji, title: "New" } });
  await tick();
  assert.equal(first.text, afterReset);
  assert.match(other.text, /reminders/);
  await call("api/members/[id]", { cookie: a.cookie, method: "DELETE", params: { id: sister } });
  await tick();
  assert.equal(other.closed, true);
  assert.equal((await call("api/state", { cookie: second })).status, 401);
});

test("real family gets 403 from episode, and a sample is capped at 5 Ask questions", async () => {
  const { a } = await twoFamilies();
  const sample = cookieFrom(await call("api/families", { json: { sample: true } }));
  sarvamCalls = [];
  assert.equal((await call("api/episode", { cookie: a.cookie, json: { language: "en-IN" } })).status, 403);
  assert.deepEqual(sarvamCalls, []);
  const sampleSession = db.sessionForToken(sample.replace(/^kc_session=/, ""))!;
  for (let i = 0; i < 5; i++) assert.equal(db.spendInSample(sampleSession.familyId, "sample_questions", 1), null);
  assert.equal((await call("api/ask", { cookie: sample, form: { question: "How is Ajji?" } })).status, 429);
  assert.deepEqual(sarvamCalls, []);
});

/** Every request to the faked Sarvam, with its words, and the chat answering as told. */
function watchSarvam(reply: object) {
  const sent: string[] = [];
  const usual = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    sent.push(typeof init?.body === "string" ? init.body : "");
    if (!String(url).endsWith("/chat/completions")) return usual(url as string, init);
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  }) as typeof fetch;
  return sent;
}
const ask = (cookie: string, form: Record<string, string | Blob>) => call("api/ask", { cookie, form });

test("family B's question sends nothing of family A's to Sarvam and gets nothing of it back", async () => {
  const { a, b } = await twoFamilies();
  const theirs = await addMember(b.cookie, "Meera", "elder", { phone: "+44 7700 900456" });
  const hers = await call("api/voice-note", { cookie: b.cookie, form: { file: recording(), memberId: theirs, sourceLabel: "whatsapp" } });
  assert.equal(hers.status, 200);
  const sent = watchSarvam({ answer: "Meera is fine.", used: [1, 2, 3] });
  const res = await ask(b.cookie, { question: "How is everyone?", language: "en-IN" });
  assert.equal(res.status, 200);
  const back = await res.text();
  const asked = sent.join(" ");
  assert.ok(asked.includes("Meera"));
  for (const secret of ["Secret", "900123", a.familyId]) assert.ok(!asked.includes(secret) && !back.includes(secret), secret);
  assert.ok(!asked.includes("900456") && !back.includes("900456"));
  assert.equal(JSON.parse(back).found, true);
});

test("a line that doesn't exist means not known, and an empty family costs nothing", async () => {
  const { a, b } = await twoFamilies();
  sarvamCalls = [];
  const none = await (await ask(b.cookie, { question: "How is Ajji?", language: "hi-IN" })).json();
  assert.deepEqual([none.found, none.sources, sarvamCalls], [false, [], []]);
  watchSarvam({ answer: "Made up.", used: [999] });
  const res = await (await ask(a.cookie, { question: "How is Ajji?", language: "en-IN" })).json();
  assert.deepEqual([res.found, res.sources], [false, []]);
  assert.match(res.answer, /^I don't know that yet/);
});

test("a question is limited in size, needs a key, fails in plain words, and there are 20 a day", async () => {
  const { a } = await twoFamilies();
  sarvamCalls = [];
  assert.equal((await ask(a.cookie, { question: "x".repeat(301) })).status, 400);
  assert.equal((await ask(a.cookie, { file: new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]) })).status, 413);
  delete process.env.SARVAM_API_KEY;
  const keyless = await ask(a.cookie, { question: "How is Ajji?" });
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  assert.equal(keyless.status, 503);
  assert.deepEqual(sarvamCalls, []);

  const usual = globalThis.fetch;
  globalThis.fetch = (async () => new Response("secret upstream words", { status: 500 })) as typeof fetch;
  const failed = await ask(a.cookie, { question: "How is Ajji?" });
  assert.equal(failed.status, 502);
  assert.ok(!(await failed.text()).includes("upstream"));
  globalThis.fetch = usual;

  watchSarvam({ answer: "Fine.", used: [1] });
  for (let i = 1; i < 20; i++) assert.equal((await ask(a.cookie, { question: "How is Ajji?" })).status, 200);
  assert.equal((await ask(a.cookie, { question: "How is Ajji?" })).status, 429);
});

test("a spoken question is heard, and an English answer for a Kannada asker is translated or said to be English", async () => {
  const { a } = await twoFamilies();
  watchSarvam({ answer: "She is fine.", used: [1] });
  const heard = await (await ask(a.cookie, { file: recording(), language: "kn-IN" })).json();
  assert.deepEqual([heard.question, heard.answer, heard.language], [HEARD, "[kn-IN] She is fine.", "kn-IN"]);
  const usual = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) =>
    String(url).endsWith("/translate") ? new Response("no", { status: 500 }) : usual(url as string, init)) as typeof fetch;
  const english = await (await ask(a.cookie, { question: "How?", language: "kn-IN" })).json();
  assert.deepEqual([english.answer, english.language], ["She is fine.", "en-IN"]);
});

test("an answer read aloud leaves no clip behind", async () => {
  const { a } = await twoFamilies();
  const clips = () => fs.readdirSync(path.join(dataDir, "media"), { recursive: true }).length;
  const before = clips();
  const res = await (await call("api/tts", { cookie: a.cookie, json: { text: "An answer.", language: "en-IN", keep: false } })).json();
  assert.match(res.audioUrl, /^data:audio\/wav/);
  assert.equal(clips(), before);
});

test("family B can't see, delete, add to, retry or fetch family A's memory, or make one for A's person", async () => {
  const { a, b, ajji, memory, photo, story } = await twoFamilies();
  // One with a recording that was never read, so that a retry would have something to read
  const unread = (await storage.saveUploadedMedia("stories", recording())).url;
  const waiting = { ...memory, id: crypto.randomUUID(), imageUrl: undefined, storyAudioUrl: unread };
  db.insertMemoryRecord(a.familyId, waiting);
  const before = JSON.stringify((await getState(a.cookie)).memories);
  const files = () => ["memories", "stories"].map((k) => fs.readdirSync(path.join(dataDir, "media", k)).length);
  const had = files();
  sarvamCalls = [];
  const asB = { cookie: b.cookie };
  const tries: [string, Promise<Response>][] = [
    ["delete", call("api/memory/[id]", { ...asB, method: "DELETE", params: { id: memory.id } })],
    ["story", call("api/memory-story", { ...asB, form: { file: recording(), memoryId: memory.id } })],
    ["retry", call("api/memory-story", { ...asB, form: { retry: "1", memoryId: waiting.id } })],
    ["photo", getMedia(photo, b.cookie)],
    ["recording", getMedia(story, b.cookie)],
    ["unread recording", getMedia(unread, b.cookie)],
    ["create", call("api/memory", { ...asB, form: { title: "x", memberId: ajji, file: recording() } })],
  ];
  for (const [what, answer] of tries) assert.equal((await answer).status, 404, what);
  assert.deepEqual(sarvamCalls, []);
  assert.deepEqual(files(), had);
  assert.equal(JSON.stringify((await getState(a.cookie)).memories), before);
  assert.deepEqual((await getState(b.cookie)).memories, []);
  for (const url of [photo, story]) assert.equal((await getMedia(url, a.cookie)).status, 200);
});

test("state for a real family has its own memories only, and no show but its own", async () => {
  const { a, b, memory } = await twoFamilies();
  db.saveEpisodeRecord(a.familyId, {
    id: crypto.randomUUID(),
    editionLabel: "Secret edition",
    title: "Secret show",
    subtitle: "",
    dateLabel: "",
    language: "en-IN",
    hostName: "Ananya",
    segments: [],
    sourceMode: "live",
    createdAt: new Date().toISOString(),
  });
  const state = await getState(a.cookie);
  assert.ok(!("episode" in state));
  assert.deepEqual(state.memories.map((m: MemoryItem) => m.id), [memory.id]);
  const theirs = await getState(b.cookie);
  assert.deepEqual([theirs.episodes, theirs.memories], [[], []]);
  // Family B's radio is made from what its state holds, and that has none of A's sound or words
  for (const secret of [HEARD, "Secret", "/api/media/notes/"]) assert.ok(!JSON.stringify(theirs).includes(secret), secret);
});

test("an empty family looks empty, never like the sample", async () => {
  const { cookie, me } = await newFamily("Gamma", "Gita");
  const state = await getState(cookie);
  assert.deepEqual(
    [state.notes, state.radar, state.reminders, state.callLogs],
    [[], [], [], []]
  );
  assert.deepEqual(state.members.map((m: { id: string }) => m.id), [me]);
  const [mine] = state.members;
  assert.deepEqual(
    [mine.phone, mine.city, mine.country, mine.relation, mine.bio, mine.timezone],
    ["", "", "", "", "", "Europe/London"]
  );
  assert.ok(!/Mysuru|Ajji|Diya|\+91|KAAPI/.test(JSON.stringify(state)));
  assert.equal(state.stats.totalMembers, 0);
});

test("a new person's unknown details stay empty, and nobody is said to have called them", async () => {
  const { cookie } = await newFamily("Gamma", "Gita");
  const id = await addMember(cookie, "Nani", "elder");
  const nani = (await getState(cookie)).members.find((m: { id: string }) => m.id === id);
  assert.deepEqual([nani.phone, nani.city, nani.country, nani.timezone, nani.bio], ["", "", "", "", ""]);
  assert.equal(nani.neverCalled, true);
  await call("api/calls", { cookie, json: { memberId: id, outcome: "spoke" } });
  assert.equal((await getState(cookie)).members.find((m: { id: string }) => m.id === id).neverCalled, false);
});

test("a time zone Intl doesn't know is left empty, and a family needs its names and a real language", async () => {
  const good = { familyName: "Delta", myName: "Dev", language: "en-IN" };
  for (const timezone of ["Mars/Base", "", 5, undefined, "+05:30"]) {
    const res = await call("api/families", { json: { ...good, timezone } });
    const { members } = await getState(cookieFrom(res));
    assert.equal(members[0].timezone, "", String(timezone));
  }
  for (const bad of [{ familyName: " " }, { myName: "" }, { language: "toString" }, { language: "fr-FR" }, { myName: 5 }]) {
    const res = await call("api/families", { json: { ...good, ...bad } });
    assert.equal(res.status, 400);
    assert.equal(cookieFrom(res), "");
  }
});

test("a reset link stops working on the next request", async () => {
  const { a } = await twoFamilies();
  const sister = await addMember(a.cookie, "Sister", "caller");
  const old = await linkFor(a.cookie, sister);
  assert.equal((await call("api/state", { cookie: old })).status, 200);
  const fresh = await linkFor(a.cookie, sister, true);
  const refused = await call("api/state", { cookie: old });
  assert.equal(refused.status, 401);
  assert.equal((await refused.json()).code, "no_session");
  assert.equal((await call("api/state", { cookie: fresh })).status, 200);
  assert.equal((await call("api/state", { cookie: a.cookie })).status, 200);
  const opened = await call("f/[token]", { params: { token: old } });
  assert.equal(opened.headers.get("location"), "/start?error=link");
});

test("resetting my own link keeps me signed in here and nowhere else", async () => {
  const { a } = await twoFamilies();
  const res = await call("api/links", { cookie: a.cookie, json: { memberId: a.me, reset: true } });
  const { link } = await res.json();
  assert.equal(`/f/${cookieFrom(res)}`, link);
  assert.equal((await call("api/state", { cookie: a.cookie })).status, 401);
  assert.equal((await call("api/state", { cookie: cookieFrom(res) })).status, 200);
});

test("a second link is refused unless it is a reset, so nobody has a forgotten one", async () => {
  const { a } = await twoFamilies();
  const sister = await addMember(a.cookie, "Sister", "caller");
  const link = await linkFor(a.cookie, sister);
  assert.equal((await call("api/links", { cookie: a.cookie, json: { memberId: sister } })).status, 409);
  assert.equal((await call("api/state", { cookie: link })).status, 200);
});

test("opening a link twice changes nothing in the database", async () => {
  const { a, ajji } = await twoFamilies();
  const caller = await linkFor(a.cookie, await addMember(a.cookie, "Sister", "caller"));
  const elder = await linkFor(a.cookie, ajji);
  const dump = () => {
    const other = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"), { readOnly: true });
    const tables = other.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const all = tables.map(({ name }) => [name, other.prepare(`SELECT * FROM "${name}"`).all()]);
    other.close();
    return JSON.stringify(all);
  };
  const before = dump();
  for (const [token, to] of [[caller, "/"], [caller, "/"], [elder, "/elder"], [elder, "/elder"]]) {
    const res = await call("f/[token]", { params: { token } });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), to);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.match(res.headers.get("set-cookie")!, /^kc_session=[\w-]{43};.*HttpOnly/i);
    assert.match(res.headers.get("set-cookie")!, /SameSite=lax/i);
  }
  assert.equal(dump(), before);
  // Tokens are never stored, only their SHA-256
  for (const token of [a.cookie, caller, elder]) assert.ok(!before.includes(token));
  assert.ok(before.includes(crypto.createHash("sha256").update(caller).digest("hex")));
});

test("a private link that works opens its own family without the site password, and nothing else", async (t) => {
  const { a } = await twoFamilies();
  const { NextRequest } = await import("next/server");
  const { middleware } = await import("../middleware");
  const before = process.env.SITE_PASSWORD;
  process.env.SITE_PASSWORD = "made-up-password-1";
  t.after(() => (before === undefined ? delete process.env.SITE_PASSWORD : (process.env.SITE_PASSWORD = before)));
  const go = (path: string, cookie?: string) =>
    middleware(new NextRequest(`http://localhost:3000${path}`, { headers: { host: "localhost:3000", ...(cookie && { cookie }) } }));
  const passes = async (path: string, cookie?: string) => (await go(path, cookie)).headers.get("x-middleware-next") === "1";
  const OWN = ["/", "/elder", "/api/state", "/api/elder", "/api/voice-note", "/api/media/notes/a.webm"];
  // These would let someone stay after their link is reset, or spend without a family
  const LOCKED = ["/start", "/start/", "/try", "/api/families", "/api/families/"];

  const ajji = await addMember(a.cookie, "Another Ajji", "elder");
  const old = await linkFor(a.cookie, ajji);
  assert.ok(await passes(`/f/${old}`)); // a new phone, with no cookie at all
  const opened = await call("f/[token]", { params: { token: old } });
  assert.equal(opened.headers.getSetCookie().length, 1); // its own cookie only: never anything made from the password
  assert.ok(!opened.headers.get("set-cookie")!.includes(await siteToken("made-up-password-1")));
  for (const token of [a.cookie, old]) {
    for (const path of OWN) assert.ok(await passes(path, `kc_session=${token}`), path);
    for (const path of LOCKED) assert.ok(!(await passes(path, `kc_session=${token}`)), path);
  }

  const now = await linkFor(a.cookie, ajji, true);
  assert.ok(await passes("/elder", `kc_session=${now}`));
  const sample = cookieFrom(await call("api/families", { json: { sample: true } }));
  for (const token of [old, "x", crypto.randomBytes(32).toString("base64url"), sample]) {
    for (const path of [...OWN, ...LOCKED]) assert.ok(!(await passes(path, `kc_session=${token}`)), path);
  }
  for (const path of OWN) assert.ok(!(await passes(path)), path);

  // An open page can tell that its link was reset, and a closed one says so
  const api = await go("/api/voice-note", `kc_session=${old}`);
  assert.deepEqual([api.status, (await api.json()).code], [401, "no_session"]);
  assert.equal((await go("/elder", `kc_session=${old}`)).headers.get("location"), "http://localhost:3000/unlock?next=%2Fstart%3Ferror%3Dlink");
  // Someone whose sample ended has no family to ask, so they get the plain password page
  const back = await go("/try", `kc_session=${sample}`);
  assert.equal(back.headers.get("location"), "http://localhost:3000/unlock?next=%2Ftry");
  assert.equal((await (await go("/api/state", `kc_session=${sample}`)).json()).code, undefined);
  // The right password still opens everything
  const pass = `kc_site=${await siteToken("made-up-password-1")}`;
  for (const path of [...OWN, ...LOCKED]) assert.ok(await passes(path, pass), path);

  // A live site that lost its password stays shut, whatever link someone has
  const env = process.env as Record<string, string | undefined>;
  const mode = env.NODE_ENV;
  delete env.SITE_PASSWORD;
  env.NODE_ENV = "production";
  const shut = await go("/elder", `kc_session=${now}`);
  if (mode === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = mode;
  assert.equal(shut.status, 503);
});

test("a bad link goes to /start and leaves the session alone", async () => {
  const { a } = await twoFamilies();
  for (const token of ["x", crypto.randomBytes(32).toString("base64url"), "../../etc"]) {
    const res = await call("f/[token]", { cookie: a.cookie, params: { token } });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/start?error=link");
    assert.equal(res.headers.get("set-cookie"), null);
  }
});

test("opening someone else's link makes this phone that person", async () => {
  const { a, b } = await twoFamilies();
  const theirs = await linkFor(b.cookie, await addMember(b.cookie, "Bela", "caller"));
  const now = cookieFrom(await call("f/[token]", { cookie: a.cookie, params: { token: theirs } }));
  assert.equal(now, theirs);
  assert.ok(!JSON.stringify(await getState(now)).includes("Secret"));
});

test("a page still open for the first person can't act as the second", async () => {
  const { a, b } = await twoFamilies();
  // The phone's cookie is now family B's, but the page was loaded for A
  const stale = { cookie: b.cookie, headers: { "x-kaapi-me": a.me } };
  for (const answer of [
    call("api/voice-note", { ...stale, form: { file: recording(), sourceLabel: "mic" } }),
    call("api/members", { ...stale, json: { name: "Kamala Secretname" } }),
    call("api/family", { ...stale, method: "PATCH", json: { name: "Alpha Household" } }),
  ]) {
    const res = await answer;
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, "other_person");
  }
  const text = JSON.stringify(await getState(b.cookie));
  assert.ok(!/Secret|Alpha/.test(text));
  assert.deepEqual((await getState(b.cookie)).notes, []);
  const own = { cookie: b.cookie, headers: { "x-kaapi-me": b.me } };
  assert.equal((await call("api/family", { ...own, method: "PATCH", json: { name: "Beta" } })).status, 200);
});

test("an elder can't read state, delete a note or add a member", async () => {
  const { a, ajji, note, reminder, photo, callId, recap } = await twoFamilies();
  const cookie = await linkFor(a.cookie, ajji);
  for (const [what, answer] of [
    ["state", call("api/state", { cookie })],
    ["delete", call("api/voice-note/[id]", { cookie, method: "DELETE", params: { id: note.id } })],
    ["retry", call("api/voice-note/[id]/retry", { cookie, method: "POST", params: { id: note.id } })],
    ["add member", call("api/members", { cookie, json: { name: "x" } })],
    ["change member", call("api/members/[id]", { cookie, method: "PATCH", json: { name: "x" }, params: { id: ajji } })],
    ["link", call("api/links", { cookie, json: { memberId: ajji, reset: true } })],
    ["reminders", call("api/reminders", { cookie })],
    ["reminder", call("api/reminders/[id]", { cookie, method: "DELETE", params: { id: reminder.id } })],
    ["events", call("api/events", { cookie })],
    ["media", getMedia(photo, cookie)],
    ["speech", call("api/tts", { cookie, json: { text: "x" } })],
    ["translate", call("api/translate", { cookie, json: { text: "x" } })],
    ["rename", call("api/family", { cookie, method: "PATCH", json: { name: "x" } })],
    ["call", call("api/calls", { cookie, json: { memberId: ajji, outcome: "spoke" } })],
    ["undo", call("api/calls/[id]", { cookie, method: "DELETE", params: { id: callId } })],
    ["recap", call("api/calls/recap", { cookie, form: { memberId: ajji, text: "x" } })],
    ["recap dismiss", call("api/calls/recap/[id]/dismiss", { cookie, method: "POST", params: { id: recap.id } })],
    ["recap retry", call("api/calls/recap/[id]/retry", { cookie, method: "POST", params: { id: recap.id } })],
  ] as const) {
    assert.equal((await answer).status, 403, what);
  }
});

test("an elder sends a note as themselves, and sees only that it was sent", async () => {
  const { a, ajji } = await twoFamilies();
  const cookie = await linkFor(a.cookie, ajji);
  const res = await call("api/voice-note", {
    cookie,
    form: { file: recording(), memberId: a.me, sourceLabel: "whatsapp" },
  });
  assert.equal(res.status, 200);
  const answer = await res.json();
  assert.deepEqual(Object.keys(answer), ["note"]);
  assert.deepEqual(Object.keys(answer.note).sort(), ["id", "status"]);
  assert.equal(db.getVoiceNote(a.familyId, answer.note.id)!.memberId, ajji);

  const check = await call("api/voice-note/[id]", { cookie, params: { id: answer.note.id } });
  assert.deepEqual(await check.json(), { note: { id: answer.note.id, status: "ready" } });
  const callers = await call("api/voice-note", { cookie: a.cookie, form: { file: recording() } });
  const { note } = await callers.json();
  assert.equal((await call("api/voice-note/[id]", { cookie, params: { id: note.id } })).status, 404);
});

test("an elder's link reaches three things only: sending a note, asking about their own, and their own page", async () => {
  const { a, ajji } = await twoFamilies();
  const cookie = await linkFor(a.cookie, ajji);
  const open: string[] = [];
  for (const { route, method, body } of await privateHandlers()) {
    const res = await call(`api/${route}`, {
      method,
      params: { id: "x", category: "notes", filename: "x.webm" },
      cookie,
      json: body === "json" ? {} : undefined,
      form: body === "form" ? {} : undefined,
    });
    if (res.status !== 403) open.push(`${method} ${route} ${res.status}`);
  }
  assert.deepEqual(open.sort(), ["GET elder 200", "GET voice-note/[id] 404", "POST voice-note 400"]);
});

test("the elder page gets a first name, a language and the family's name, and nothing else", async () => {
  const { a, b, ajji } = await twoFamilies();
  const cookie = await linkFor(a.cookie, ajji);
  const res = await call("api/elder", { cookie });
  const answer = await res.json();
  assert.deepEqual(answer, { id: ajji, name: "Kamala", language: "kn-IN", family: "Alpha Household" });
  assert.equal(res.headers.get("cache-control"), "private, no-store");

  // Who may open the page. It is drawn on the server from this same answer.
  const { elderPage } = await import("./elder");
  assert.deepEqual(elderPage(cookie), answer);
  assert.equal(elderPage(a.cookie), "/");
  assert.equal(elderPage(undefined), "/start");
  assert.equal(elderPage("forged"), "/start");
  assert.equal((await call("api/elder", { cookie: a.cookie })).status, 403);
  // A page left open, after someone else's link was opened on this phone
  const theirs = await linkFor(b.cookie, await addMember(b.cookie, "Bela", "elder"));
  assert.equal((await call("api/elder", { cookie: theirs, headers: { "x-kaapi-me": ajji } })).status, 409);

  await linkFor(a.cookie, ajji, true); // the family reset it
  assert.equal(elderPage(cookie), "/start");
  assert.equal((await call("api/elder", { cookie })).status, 401);
});

test("in a real family a microphone note is always mine, whatever the phone says", async () => {
  const { a, ajji } = await twoFamilies();
  const forms: Record<string, string | Blob>[] = [
    { file: recording(), memberId: ajji, sourceLabel: "mic" },
    { demoText: "typed", memberId: ajji, sourceLabel: "mic" },
    { demoText: "typed", memberId: ajji, sourceLabel: "whatsapp" }, // nothing was uploaded
    { file: recording() },
  ];
  for (const form of forms) {
    const res = await call("api/voice-note", { cookie: a.cookie, form });
    assert.equal((await res.json()).note.memberId, a.me);
  }
});

test("I am never in my own Radar, but others see me", async () => {
  const { a } = await twoFamilies();
  const sister = await linkFor(a.cookie, await addMember(a.cookie, "Sister", "caller"));
  await call("api/voice-note", { cookie: a.cookie, form: { file: recording() } });
  const aboutMe = (state: { radar: { memberId: string }[] }) => state.radar.filter((c) => c.memberId === a.me);
  assert.equal(aboutMe(await getState(a.cookie)).length, 0);
  assert.equal(aboutMe(await getState(sister)).length, 1);
});

test("a caller can't lock themselves out", async () => {
  const { a } = await twoFamilies();
  const me = { cookie: a.cookie, params: { id: a.me } };
  assert.equal((await call("api/members/[id]", { ...me, method: "DELETE" })).status, 400);
  assert.equal((await call("api/members/[id]", { ...me, method: "PATCH", json: { role: "elder" } })).status, 400);
  assert.equal((await call("api/state", { cookie: a.cookie })).status, 200);
});

test("Range: the last bytes, a middle part, and one that isn't there", async () => {
  const { a, note } = await twoFamilies(); // the file holds "fake audio"
  for (const [range, status, body, contentRange] of [
    ["bytes=-5", 206, "audio", "bytes 5-9/10"],
    ["bytes=-100", 206, "fake audio", "bytes 0-9/10"],
    ["bytes=0-3", 206, "fake", "bytes 0-3/10"],
    ["bytes=5-", 206, "audio", "bytes 5-9/10"],
    ["bytes=-0", 416, "", "bytes */10"],
    ["bytes=10-", 416, "", "bytes */10"],
    ["bytes=-", 200, "fake audio", null],
  ] as const) {
    const res = await getMedia(note.audioUrl, a.cookie, { range });
    assert.equal(res.status, status, range);
    assert.equal(await res.text(), body, range);
    assert.equal(res.headers.get("content-range"), contentRange, range);
    if (status === 206) assert.equal(res.headers.get("content-length"), String(body.length));
  }
});

test("every route file under src/app/api answers 401 without a session, except the named public ones", async () => {
  const PUBLIC = ["status", "unlock", "families"];
  const files = (fs.readdirSync(API, { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /(^|\/)route\.tsx?$/.test(f));
  assert.ok(files.length > 15);
  let checked = 0;
  for (const file of files) {
    const route = file.replace(/\/route\.tsx?$/, "");
    if (PUBLIC.includes(route)) continue;
    const handlers = await load(path.join(API, file));
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      if (!handlers[method]) continue;
      const params = { id: "x", category: "notes", filename: "x.webm" };
      for (const cookie of [undefined, "forged", crypto.randomBytes(32).toString("base64url")]) {
        const res = await call(`api/${route}`, { method, params, cookie });
        assert.equal(res.status, 401, `${method} ${route}`);
        assert.equal((await res.json()).code, "no_session", `${method} ${route}`);
        assert.equal(res.headers.get("cache-control"), "private, no-store", `${method} ${route}`);
      }
      checked++;
    }
  }
  assert.ok(checked >= 18, `only ${checked}`);
});

/** Every private handler, found by reading the folder. */
async function privateHandlers() {
  const found: { route: string; method: string; body?: "json" | "form" }[] = [];
  for (const file of fs.readdirSync(API, { recursive: true }) as string[]) {
    if (!/route\.tsx?$/.test(file)) continue;
    const route = path.dirname(file).replaceAll("\\", "/");
    if (["status", "unlock", "families"].includes(route)) continue;
    const source = fs.readFileSync(path.join(API, file), "utf8");
    for (const [, method, rule] of source.matchAll(/export const (\w+) = privateRoute\((.*?), async \(/gs)) {
      found.push({ route, method, body: /body: "(\w+)"/.exec(rule)?.[1] as "json" | "form" | undefined });
    }
  }
  return found;
}

test("every write route refuses a page or draft that belongs to someone else, whatever it carries", async () => {
  const { a, b } = await twoFamilies();
  const params = { id: "x", category: "notes", filename: "x.webm" };
  const writes = (await privateHandlers()).filter((h) => h.method !== "GET");
  assert.ok(writes.length >= 16, `only ${writes.length}`);
  for (const { route, method, body } of writes) {
    const res = await call(`api/${route}`, {
      method,
      params,
      cookie: b.cookie,
      headers: { "x-kaapi-me": a.me },
      json: body === "json" ? { text: "Secret typed words" } : undefined,
      form: body === "form" ? { demoText: "Secret typed words" } : undefined,
    });
    assert.equal(res.status, 409, `${method} ${route}`);
  }
  assert.ok(!JSON.stringify(await getState(b.cookie)).includes("Secret"));
});

test("JSON that can't be read gets a plain 400, and a form pretending to be JSON gets 415", async () => {
  const { a } = await twoFamilies();
  const routes = (await privateHandlers()).filter((h) => h.body === "json").map((h) => ({ ...h, cookie: a.cookie }));
  assert.ok(routes.length >= 8, `only ${routes.length}`);
  for (const { route, method, cookie } of [...routes, { route: "families", method: "POST", cookie: undefined }]) {
    if (route === "episode") continue; // closed to everyone, so refused before the body
    const send = (raw: string, type: string) =>
      call(`api/${route}`, { method, cookie, raw, params: { id: a.me }, headers: { "content-type": type } });
    for (const raw of ["{nope", "", "null", "[1]", '"x"']) {
      const res = await send(raw, "application/json");
      assert.equal(res.status, 400, `${method} ${route} ${raw}`);
      assert.ok(!/JSON|Unexpected|undefined|null/.test((await res.json()).error), `${method} ${route}`);
    }
    for (const type of ["text/plain", "application/x-www-form-urlencoded"]) {
      const res = await send('{"sample":true,"name":"Taken over"}', type);
      assert.equal(res.status, 415, `${method} ${route}`);
      assert.equal(res.headers.get("set-cookie"), null);
    }
  }
});

test("a link reset while the body is still arriving saves nothing", async () => {
  const { a } = await twoFamilies();
  const sister = await addMember(a.cookie, "Sister", "caller");
  const json = '{"name":"Too late"}';
  const form = '--x\r\nContent-Disposition: form-data; name="demoText"\r\n\r\nToo late\r\n--x--\r\n';
  for (const [route, body, type] of [
    ["api/members", json, "application/json"],
    ["api/voice-note", form, "multipart/form-data; boundary=x"],
  ]) {
    const cookie = await linkFor(a.cookie, sister, route !== "api/members");
    const slow = new ReadableStream(
      {
        pull(controller) {
          db.resetLink(a.familyId, sister);
          controller.enqueue(new TextEncoder().encode(body));
          controller.close();
        },
      },
      { highWaterMark: 0 }
    );
    assert.equal((await call(route, { cookie, raw: slow, headers: { "content-type": type } })).status, 401, route);
  }
  assert.ok(!JSON.stringify(await getState(a.cookie)).includes("Too late"));
});

test("a note still being read when its person is removed makes no card", async () => {
  const { a, ajji } = await twoFamilies();
  const answered = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    db.deleteMember(a.familyId, ajji);
    return answered(url as string, init);
  }) as typeof fetch;
  const form = { file: recording(), memberId: ajji, sourceLabel: "whatsapp" };
  assert.equal((await call("api/voice-note", { cookie: a.cookie, form })).status, 200);
  const state = await getState(a.cookie);
  assert.equal(state.notes[0].status, "ready");
  assert.deepEqual(state.radar, []);
});

test("nothing that needs a session is kept by a browser or a proxy", async () => {
  const { a, ajji, note } = await twoFamilies();
  const { cookie } = a;
  const live = await call("api/events", { cookie });
  openStreams.push(live.body!.getReader());
  for (const res of [
    live,
    await call("api/state", { cookie }),
    await call("api/reminders", { cookie }),
    await call("api/voice-note/[id]", { cookie, params: { id: note.id } }),
    await call("api/calls", { cookie, json: { memberId: ajji, outcome: "spoke" } }),
    await call("api/calls/recap", { cookie, form: { memberId: ajji, text: "x" } }),
    await call("api/calls", { cookie, json: {} }),
    await call("api/tts", { cookie, json: { text: "x" } }),
    await call("api/links", { cookie, json: { memberId: ajji } }),
    await call("api/voice-note", { cookie, form: { file: recording() } }),
    await getMedia(note.audioUrl, cookie),
    await getMedia("/api/media/notes/none.webm", cookie),
  ]) {
    assert.match(res.headers.get("cache-control") ?? "none", /^private, no-store/);
  }
});
