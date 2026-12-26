import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, beforeEach, mock, test } from "node:test";
import { API, call } from "./call-route.fixture";
import { longest, whyStopped } from "./note-length";
import { splitSentences, type RadarCard } from "./radar";
import { SEED_EPISODE, SEED_EPISODE_KN, SEED_FAMILY, SEED_MEMORIES, SEED_NOTES } from "./seed";
import type { FamilyMember, VoiceNote } from "./types";

// A sample family for each visitor: private, limited, and deleted after a day. Used through the routes, as
// strangers' phones would, and once more from outside with SQL to make a copy older. Sarvam is never called.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-sample-"));
const HEARD = "Private words of one visitor";
let db: typeof import("./db");
let storage: typeof import("./storage");
let sql: DatabaseSync;
let spoken: string[]; // what Sarvam was asked to say
let asked = 0; // of Sarvam, in any way
let down = false;
let heard: string | null; // what it hears. null for a recording over 30 seconds, which only its batch job takes.
let urls: string[];

before(async () => {
  process.env.DATA_DIR = dataDir;
  process.env.SARVAM_API_KEY = "fake-key-for-tests";
  db = await import("./db");
  storage = await import("./storage");
  db.getMembers(db.SAMPLE_FAMILY_ID); // makes the database
  sql = new DatabaseSync(path.join(dataDir, "kaapi-and-call.db"));
});
after(() => sql.close());

beforeEach(() => {
  // Each test has the day's limits to itself
  sql.exec("DELETE FROM sample_costs; DELETE FROM families WHERE id LIKE 'sample-%'");
  delete process.env.SAMPLE_NOTES_A_DAY;
  mock.method(console, "error", () => {});
  mock.method(console, "warn", () => {});
  spoken = [];
  asked = 0;
  down = false;
  heard = HEARD;
  urls = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    asked++;
    urls.push(u.replace("https://api.sarvam.ai", ""));
    if (down || u.includes("/speech-to-text/job/")) return new Response("down", { status: 500 });
    if (u.endsWith("/speech-to-text")) {
      return heard === null
        ? Response.json({ error: { message: "Audio duration exceeds the maximum limit of 30 seconds." } }, { status: 400 })
        : Response.json({ transcript: heard, language_code: "en-IN" });
    }
    const body = JSON.parse(String(init?.body));
    if (u.endsWith("/chat/completions")) {
      return Response.json({ choices: [{ message: { content: JSON.stringify({ sentence: 1, days: 2 }) } }] });
    }
    if (u.endsWith("/systemone")) return Response.json({ answers: { worry: { noul: 0.9 }, body: { noul: 0.1 }, over: { noul: 0.1 }, call: { noul: 0.9 } } });
    if (u.endsWith("/translate")) return Response.json({ translated_text: `[${body.target_language_code}] ${body.input}` });
    if (u.endsWith("/text-to-speech")) {
      spoken.push(body.text);
      return Response.json({ audios: [Buffer.from("fake wav").toString("base64")] });
    }
    throw new Error(`Unexpected request to ${u}`);
  }) as typeof fetch;
});

const cookieFrom = (res: Response) => /^kc_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1] ?? "";
const recording = () => new Blob(["fake audio"], { type: "audio/webm" });
const getState = async (cookie: string) => (await call("api/state", { cookie })).json();
const getMedia = (url: string, cookie: string) => {
  const [category, filename] = url.replace("/api/media/", "").split("/");
  return call("api/media/[category]/[filename]", { cookie, params: { category, filename } });
};
const askForSample = (from?: string) =>
  call("api/families", { json: { sample: true }, headers: from ? { "x-forwarded-for": from } : {} });
const startFamily = (from?: string) =>
  call("api/families", {
    json: { familyName: "Alpha", myName: "Asha", language: "en-IN", timezone: "Europe/London" },
    headers: from ? { "x-forwarded-for": from } : {},
  });

interface Visitor {
  cookie: string;
  familyId: string;
  me: string;
  id: (name: string) => string;
}
async function enter(res: Response): Promise<Visitor> {
  assert.equal(res.status, 200);
  const cookie = cookieFrom(res);
  const { familyId, memberId } = db.sessionForToken(cookie)!;
  const members = db.getMembers(familyId);
  return { cookie, familyId, me: memberId, id: (name) => members.find((m) => m.name.startsWith(name))!.id };
}
const visit = async () => enter(await askForSample());
const send = (cookie: string, form: Record<string, string | Blob> = {}) =>
  call("api/voice-note", { cookie, form: { file: recording(), ...form } });

const families = () => (sql.prepare("SELECT id FROM families").all() as { id: string }[]).map((r) => r.id);
const setAge = (familyId: string, hours: number) =>
  sql.prepare("UPDATE families SET created_at = ? WHERE id = ?").run(new Date(Date.now() - hours * 3600_000).toISOString(), familyId);
const TABLES = ["links", "members", "voice_notes", "call_logs", "recaps", "memories", "call_reminders", "tts_cache", "episodes"];
const rowsOf = (familyId: string) =>
  TABLES.map((t) => sql.prepare(`SELECT * FROM ${t} WHERE family_id = ?`).all(familyId));
const countOf = (familyId: string) => rowsOf(familyId).flat().length;
const fileOf = (url: string) => path.join(dataDir, "media", ...url.replace("/api/media/", "").split("/"));

/** A visitor who has left something of every kind. */
async function busyVisitor() {
  const v = await visit();
  const ajji = v.id("Ajji");
  const { note } = await (await send(v.cookie, { memberId: ajji })).json();
  const { callId } = await (await call("api/calls", { cookie: v.cookie, json: { memberId: ajji, outcome: "spoke" } })).json();
  await call("api/calls/recap", { cookie: v.cookie, form: { memberId: ajji, callId, file: recording(), text: "Private recap" } });
  const { reminder } = await (await call("api/reminders", { cookie: v.cookie, json: { memberId: ajji, title: "Private reminder" } })).json();
  const { audioUrl: speech } = await (await call("api/tts", { cookie: v.cookie, json: { text: "Private speech" } })).json();
  const recap = (await getState(v.cookie)).callLogs[0].recaps[0];
  return { ...v, ajji, note, callId, recap, reminder, speech, files: [note.audioUrl, recap.audioUrl, speech] as string[] };
}

test("each visitor gets a family of their own, with its own ids and their own person", async () => {
  const [one, two] = [await visit(), await visit()];
  assert.notEqual(one.familyId, two.familyId);
  assert.notEqual(one.me, two.me);
  const [a, b] = [await getState(one.cookie), await getState(two.cookie)];
  assert.deepEqual([a.session.kind, b.session.kind], ["sample", "sample"]);
  for (const what of ["members", "notes", "reminders"] as const) {
    const ids = [...a[what], ...b[what]].map((x: { id: string }) => x.id);
    assert.ok(a[what].length > 0, what);
    assert.equal(new Set(ids).size, ids.length, what);
  }
  assert.equal("visit" in a, false);
  // Nobody new enters the old shared one
  assert.ok(families().includes(db.SAMPLE_FAMILY_ID));
  for (const { familyId } of [one, two]) assert.notEqual(familyId, db.SAMPLE_FAMILY_ID);
});

test("opening a link makes no copy: only the POST does", async () => {
  const before = families();
  const res = await call("try");
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/start?sample=new");
  assert.equal(res.headers.get("set-cookie"), null);
  assert.deepEqual(families(), before);
  await visit();
  assert.equal(families().length, before.length + 1);
});

test("one copy can't reach another: the same doors as between two real families", async () => {
  const a = await busyVisitor();
  const b = await visit();
  const asB = { cookie: b.cookie };
  const before = JSON.stringify(await getState(a.cookie));
  const ofB = JSON.stringify(await getState(b.cookie));
  const { note, ajji, reminder, callId, recap } = a;
  const tries: [string, Promise<Response>][] = [
    ["note status", call("api/voice-note/[id]", { ...asB, params: { id: note.id } })],
    ["retry", call("api/voice-note/[id]/retry", { ...asB, method: "POST", params: { id: note.id } })],
    ["delete note", call("api/voice-note/[id]", { ...asB, method: "DELETE", params: { id: note.id } })],
    ["change member", call("api/members/[id]", { ...asB, method: "PATCH", json: { name: "Hacked" }, params: { id: ajji } })],
    ["delete member", call("api/members/[id]", { ...asB, method: "DELETE", params: { id: ajji } })],
    ["change reminder", call("api/reminders/[id]", { ...asB, method: "PATCH", json: { status: "done" }, params: { id: reminder.id } })],
    ["delete reminder", call("api/reminders/[id]", { ...asB, method: "DELETE", params: { id: reminder.id } })],
    ["note as", send(b.cookie, { memberId: ajji })],
    ["reminder for", call("api/reminders", { ...asB, json: { memberId: ajji, title: "x" } })],
    ["call to", call("api/calls", { ...asB, json: { memberId: ajji, outcome: "spoke" } })],
    ["undo call", call("api/calls/[id]", { ...asB, method: "DELETE", params: { id: callId } })],
    ["recap of", call("api/calls/recap", { ...asB, form: { memberId: ajji, text: "x" } })],
    ["recap retry", call("api/calls/recap/[id]/retry", { ...asB, method: "POST", params: { id: recap.id } })],
    ["recap dismiss", call("api/calls/recap/[id]/dismiss", { ...asB, method: "POST", params: { id: recap.id } })],
    ["voice of", call("api/tts", { ...asB, json: { text: "x", memberId: ajji } })],
    ...a.files.map((url): [string, Promise<Response>] => [url, getMedia(url, b.cookie)]),
  ];
  // Nobody in a sample can change people at all, so those two are refused before anything is looked for
  for (const [what, answer] of tries) assert.equal((await answer).status, what.endsWith(" member") ? 403 : 404, what);
  assert.equal(JSON.stringify(await getState(a.cookie)), before);
  assert.equal(JSON.stringify(await getState(b.cookie)), ofB);
  for (const secret of ["Private", a.familyId, a.me, note.id, note.audioUrl, callId, recap.id, a.cookie]) {
    assert.ok(before.includes("Private") && !ofB.includes(secret), secret);
  }
  for (const url of a.files) assert.equal((await getMedia(url, a.cookie)).status, 200);
  // A page still open for the first visitor can't act as the second one
  for (const answer of [
    call("api/voice-note", { ...asB, form: { file: recording() }, headers: { "x-kaapi-me": a.me } }),
    call("api/reminders", { ...asB, json: { memberId: b.id("Ajji"), title: "x" }, headers: { "x-kaapi-me": a.me } }),
  ]) {
    assert.equal((await answer).status, 409);
  }
  // Nor can either reach a real family, or a real family them
  const real = await enter(await startFamily());
  assert.equal((await getMedia(note.audioUrl, real.cookie)).status, 404);
  assert.equal((await send(b.cookie, { memberId: real.me })).status, 404);
});

const openStreams: ReadableStreamDefaultReader[] = [];
afterEach(async () => {
  await Promise.all(openStreams.splice(0).map((reader) => reader.cancel()));
});
test("one copy's live updates never reach another", async () => {
  const [a, b] = [await visit(), await visit()];
  const heard = { [a.cookie]: "", [b.cookie]: "" };
  for (const cookie of [a.cookie, b.cookie]) {
    const reader = (await call("api/events", { cookie })).body!.getReader();
    openStreams.push(reader);
    (async () => {
      for (let part; !(part = await reader.read()).done; ) heard[cookie] += new TextDecoder().decode(part.value);
    })();
  }
  await send(a.cookie);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(heard[a.cookie], /"topic":"notes"/);
  assert.doesNotMatch(heard[b.cookie], /"topic":"notes"/);
});

test("a sample can't make a show, add a photo or give out links", async () => {
  const { cookie, id } = await visit();
  for (const answer of [
    call("api/episode", { cookie, json: {} }),
    call("api/memory", { cookie, form: { title: "x" } }),
    call("api/memory-story", { cookie, form: { memoryId: "x" } }),
    call("api/ask", { cookie, json: { question: "x" } }),
    call("api/links", { cookie, json: { memberId: id("Ajji") } }),
    call("api/members/[id]", { cookie, method: "PATCH", json: { role: "elder" }, params: { id: id("Ajji") } }),
  ]) {
    assert.equal((await answer).status, 403);
  }
});

test("both shows are the same ones for every copy, and nothing of them is stored in a copy", async () => {
  const [a, b] = [await visit(), await visit()];
  const [one, two] = [(await getState(a.cookie)).episodes, (await getState(b.cookie)).episodes];
  assert.deepEqual(one.map((e: { id: string }) => e.id), [SEED_EPISODE.id, SEED_EPISODE_KN.id]);
  assert.deepEqual(two.map((e: { id: string }) => e.id), one.map((e: { id: string }) => e.id));
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM episodes WHERE family_id LIKE 'sample-%'").get()!.n, 0);
  // The person each part is about is the visitor's own
  const about = one[0].segments.find((s: { memberId?: string }) => s.memberId);
  assert.equal(about.memberId, a.id("Ajji"));
});

test("the sample's own words are spoken once for all copies; a visitor's words stay in theirs", async () => {
  const [a, b] = [await visit(), await visit()];
  const say = async (cookie: string, text: string) =>
    (await (await call("api/tts", { cookie, json: { text } })).json()).audioUrl as string;
  const words = SEED_EPISODE.segments[0].text;
  const shared = await say(a.cookie, words);
  assert.equal(await say(b.cookie, words), shared);
  assert.deepEqual(spoken, [words]);
  for (const { cookie } of [a, b]) assert.equal((await getMedia(shared, cookie)).status, 200);
  const real = await enter(await startFamily());
  assert.equal((await getMedia(shared, real.cookie)).status, 404);
  assert.notEqual(await say(real.cookie, words), shared);

  const mine = await say(a.cookie, "Private speech");
  assert.notEqual(await say(b.cookie, "Private speech"), mine);
  assert.equal((await getMedia(mine, b.cookie)).status, 404);
  // The shared clip outlives a copy that used it
  setAge(a.familyId, 25);
  await visit();
  assert.deepEqual([families().includes(a.familyId), fs.existsSync(fileOf(mine)), fs.existsSync(fileOf(shared))], [false, false, true]);
  assert.equal((await getMedia(shared, b.cookie)).status, 200);
});

test("only copies older than a day are deleted, with their files, and nobody else loses anything", async () => {
  const old = await busyVisitor();
  const young = await busyVisitor();
  const real = await enter(await startFamily());
  await send(real.cookie);
  const shared = db.createLink(db.SAMPLE_FAMILY_ID, "diya", "caller");
  await send(shared);
  const realAudio = (await getState(real.cookie)).notes[0].audioUrl;
  const sharedAudio = (await getState(shared)).notes[0].audioUrl;

  // Files that an ended copy points at too, and that somebody else still uses
  const inBoth = (await storage.saveUploadedMedia("notes", recording())).url;
  const inShow = (await storage.saveUploadedMedia("notes", recording())).url;
  const share = (familyId: string, url: string) => db.setCachedTtsUrl(familyId, familyId + url, "en-IN", "x", url);
  for (const url of [inBoth, inShow, realAudio, sharedAudio]) share(old.familyId, url);
  share(young.familyId, inBoth);
  db.saveEpisodeRecord(real.familyId, { ...SEED_EPISODE, id: "real-show", segments: [{ ...SEED_EPISODE.segments[0], audioUrl: inShow }] });

  // Everyone is far older than a day except the young copy. A real family can even have a copy's kind of id.
  setAge(old.familyId, 25);
  setAge(young.familyId, 23);
  setAge(real.familyId, 24 * 400);
  setAge(db.SAMPLE_FAMILY_ID, 24 * 400);
  sql.prepare("INSERT INTO families (id, code, name, created_at, kind) VALUES ('sample-but-real', 'x', 'Real', '2020-01-01T00:00:00.000Z', 'real')").run();
  sql.prepare("INSERT INTO families (id, code, name, created_at, kind) VALUES ('fam-other', 'y', 'Old', '2020-01-01T00:00:00.000Z', 'sample')").run();
  const kept = () => [young.familyId, real.familyId, db.SAMPLE_FAMILY_ID].map(rowsOf);
  const before = JSON.stringify(kept());
  assert.ok(countOf(old.familyId) > 10);

  await visit();

  assert.equal(families().includes(old.familyId), false);
  assert.equal(countOf(old.familyId), 0);
  for (const url of old.files) assert.equal(fs.existsSync(fileOf(url)), false, url);
  for (const id of [young.familyId, real.familyId, db.SAMPLE_FAMILY_ID, "sample-but-real", "fam-other"]) assert.ok(families().includes(id), id);
  assert.equal(JSON.stringify(kept()), before);
  for (const url of [...young.files, realAudio, sharedAudio, inBoth, inShow]) assert.ok(fs.existsSync(fileOf(url)), url);
  assert.equal((await getMedia(realAudio, real.cookie)).status, 200);
  sql.exec("DELETE FROM families WHERE id IN ('sample-but-real', 'fam-other')");
});

test("the server deletes ended copies when it starts, and nothing else", async () => {
  const [old, young] = [await busyVisitor(), await busyVisitor()];
  setAge(old.familyId, 25);
  setAge(young.familyId, 23);
  const others = families().filter((id) => id !== old.familyId);
  const script = `require(${JSON.stringify(path.join(__dirname, "db.ts"))}).getMembers("x")`;
  execFileSync(process.execPath, ["--import", "tsx", "--no-warnings", "-e", script], {
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  });
  assert.deepEqual(families(), others);
  assert.deepEqual([...old.files, ...young.files].map((url) => fs.existsSync(fileOf(url))), [false, false, false, true, true, true]);
});

test("an ended sample says so on the next request, before anything is deleted", async () => {
  const v = await visit();
  setAge(v.familyId, 23.9);
  assert.equal((await call("api/state", { cookie: v.cookie })).status, 200);
  setAge(v.familyId, 24.01);
  const res = await call("api/state", { cookie: v.cookie });
  assert.equal(res.status, 401);
  const answer = await res.json();
  assert.deepEqual([answer.code, answer.ended], ["no_session", true]);
  assert.match(answer.error, /sample has ended/);
  assert.equal((await send(v.cookie)).status, 401);
  const opened = await call("f/[token]", { params: { token: v.cookie } });
  assert.equal(opened.headers.get("location"), "/start?sample=ended");
  // A real person whose link stopped isn't told about samples
  assert.equal((await (await call("api/state", { cookie: "x".repeat(43) })).json()).ended, undefined);
});

test("a judge who comes back after their sample ended is not told to ask their family for a link", async (t) => {
  const v = await visit();
  const { NextRequest } = await import("next/server");
  const { middleware } = await import("../middleware");
  const before = process.env.SITE_PASSWORD;
  process.env.SITE_PASSWORD = "made-up-password-1";
  t.after(() => (before === undefined ? delete process.env.SITE_PASSWORD : (process.env.SITE_PASSWORD = before)));
  // Their phone has forgotten the password by now, so the gate answers
  const go = (path: string) =>
    middleware(new NextRequest(`http://localhost:3000${path}`, { headers: { host: "localhost:3000", cookie: `kc_session=${v.cookie}` } }));
  setAge(v.familyId, 24.01);
  assert.equal((await go("/try")).headers.get("location"), "http://localhost:3000/unlock?next=%2Ftry");
  assert.equal((await (await go("/api/state")).json()).code, undefined);
});

test("with the demo on, anyone can open a sample, and only the password starts a real family", async (t) => {
  const { NextRequest } = await import("next/server");
  const { middleware } = await import("../middleware");
  const { siteToken } = await import("./site-password");
  const { SITE_PASSWORD, SHOW_DEMO_PASSWORD } = process.env;
  t.after(() => {
    for (const [k, v] of Object.entries({ SITE_PASSWORD, SHOW_DEMO_PASSWORD })) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });
  process.env.SITE_PASSWORD = "made-up-password-1";
  process.env.SHOW_DEMO_PASSWORD = "true";
  const passes = async (path: string, cookie = "") =>
    (await middleware(new NextRequest(`http://localhost:3000${path}`, { headers: { host: "localhost:3000", cookie } }))).headers.get("x-middleware-next") === "1";
  const family = { familyName: "Alpha", myName: "Asha", language: "en-IN" };

  for (const path of ["/start", "/try", "/api/families"]) assert.ok(await passes(path), path);
  for (const path of ["/", "/elder", "/api/state", "/api/voice-note"]) assert.ok(!(await passes(path)), path);
  const v = await visit(); // no password
  for (const path of ["/", "/api/state", "/api/voice-note"]) assert.ok(await passes(path, `kc_session=${v.cookie}`), path);
  setAge(v.familyId, 24.01); // the route itself says that it ended, and the page offers a new one
  assert.ok(await passes("/api/state", `kc_session=${v.cookie}`));

  const before = families().length;
  for (const cookie of ["", `kc_site=${"0".repeat(64)}`, `kc_session=${v.cookie}`]) {
    await saidNo(await call("api/families", { json: family, headers: { cookie } }), /site password/, 401);
  }
  assert.equal(families().length, before);
  const kc_site = await siteToken("made-up-password-1");
  assert.equal((await call("api/families", { json: family, headers: { cookie: `kc_site=${kc_site}` } })).status, 200);

  delete process.env.SHOW_DEMO_PASSWORD;
  for (const path of ["/start", "/try", "/api/families", "/"]) assert.ok(!(await passes(path, `kc_session=${v.cookie}`)), path);
});

test("10 new notes in a copy, also when some are deleted; then it can still be looked at", async () => {
  const { cookie, familyId } = await visit();
  for (let i = 0; i < 10; i++) {
    const res = await send(cookie);
    assert.equal(res.status, 200);
    if (i < 3) await call("api/voice-note/[id]", { cookie, method: "DELETE", params: { id: (await res.json()).note.id } });
  }
  const files = fs.readdirSync(path.join(dataDir, "media", "notes")).length;
  for (const form of [{ language: "en-IN" }, { file: new Blob([]), demoText: "typed" }] as Record<string, string | Blob>[]) {
    const res = await send(cookie, form);
    assert.equal(res.status, 429);
    assert.match((await res.json()).error, /10 new notes.*still look around/);
  }
  assert.equal(fs.readdirSync(path.join(dataDir, "media", "notes")).length, files);
  assert.equal((await getState(cookie)).notes.filter((n: VoiceNote) => n.sourceMode === "live").length, 7);
  assert.equal(countOf(familyId) > 0, true);
  assert.equal((await send((await visit()).cookie)).status, 200); // someone else's copy has its own 10
});

test("a note sent again after a lost answer is not a new one, even at the limit", async () => {
  process.env.SAMPLE_NOTES_A_DAY = "1";
  const { cookie } = await visit();
  const id = "a".repeat(32);
  for (let i = 0; i < 2; i++) {
    const res = await send(cookie, { id });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).note.id, id);
  }
  assert.equal((await send(cookie)).status, 429);
});

test("all samples together have a daily limit, 40 unless it is set, and real families don't share it", async () => {
  const add = sql.prepare("INSERT INTO sample_costs (family_id, at, what, amount) VALUES ('sample-other', ?, 'notes', 1)");
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
  for (let i = 0; i < 60; i++) add.run(hoursAgo(25)); // the day before
  for (let i = 0; i < 39; i++) add.run(hoursAgo(23));
  const [one, two] = [await visit(), await visit()];
  assert.equal((await send(one.cookie)).status, 200);
  const res = await send(two.cookie);
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /for today.*still look around/);
  assert.equal((await call("api/state", { cookie: two.cookie })).status, 200);

  const real = await enter(await startFamily());
  for (let i = 0; i < 12; i++) assert.equal((await send(real.cookie)).status, 200);

  for (const [set, status] of [["41", 200], ["41", 429], ["nonsense", 429], ["", 429], ["0", 429]] as const) {
    process.env.SAMPLE_NOTES_A_DAY = set;
    assert.equal((await send(two.cookie)).status, status, set);
  }
});

test("20 copies an hour from one address, and it says so without taking away what is open", async () => {
  let mine = "";
  for (let i = 0; i < 20; i++) {
    const res = await askForSample("203.0.113.1, 198.51.100.7");
    assert.equal(res.status, 200);
    mine = cookieFrom(res);
  }
  const before = families().length;
  const res = await askForSample("203.0.113.99, 198.51.100.7"); // only the last entry is the proxy's word
  assert.equal(res.status, 429);
  assert.equal(cookieFrom(res), "");
  assert.match((await res.json()).error, /this connection.*try again in an hour/i);
  assert.equal(families().length, before);
  assert.equal((await call("api/state", { cookie: mine })).status, 200);
  assert.equal((await askForSample("198.51.100.8")).status, 200);
  assert.equal((await startFamily("198.51.100.7")).status, 200); // a real family isn't held up by samples
  // An hour later
  const later = Date.now() + 3601_000;
  mock.method(Date, "now", () => later);
  try {
    assert.equal((await askForSample("198.51.100.7")).status, 200);
  } finally {
    mock.restoreAll();
  }
});

test("200 copies a day", async () => {
  const add = sql.prepare("INSERT INTO families (id, code, name, created_at, kind) VALUES (?, ?, 'Sample', ?, 'sample')");
  const at = new Date(Date.now() - 23 * 3600_000).toISOString();
  for (let i = 0; i < 199; i++) add.run(`sample-${i}`, `code-${i}`, at);
  await visit();
  const res = await askForSample();
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /for today/);
  assert.equal((await startFamily()).status, 200);
});

test("5 new real families an hour from one address", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await startFamily("192.0.2.1")).status, 200);
  const before = families().length;
  const res = await startFamily("192.0.2.1");
  assert.equal(res.status, 429);
  assert.equal(cookieFrom(res), "");
  assert.equal(families().length, before);
  assert.equal((await startFamily("192.0.2.2")).status, 200);
  assert.equal((await askForSample("192.0.2.1")).status, 200);
});

test("the sample is worth looking at: a real worry first, then a wish for a call, an overdue call, and all good", async () => {
  const { cookie, me, id } = await visit();
  const state = await getState(cookie);
  const radar: RadarCard[] = state.radar;
  assert.deepEqual(
    radar.map((c) => [state.members.find((m: FamilyMember) => m.id === c.memberId).name.split(" ")[0], c.group]),
    [["Ajji", "worry"], ["Papa", "wants_call"], ["Mama", "overdue"], ["Amma", "good"]]
  );
  assert.equal(radar[0].callNow, true);
  const note = (card: RadarCard): VoiceNote => state.notes.find((n: VoiceNote) => n.id === card.noteId);
  assert.match(note(radar[0]).quoteTranslations!["en-IN"]!, /dizzy and almost fell/);
  assert.match(note(radar[1]).quoteTranslations!["en-IN"]!, /Phone me/);
  assert.equal(me, id("Diya"));
  assert.ok(state.members.every((m: FamilyMember) => !m.neverCalled));
  // It holds for the whole life of a copy
  for (const hours of [12, 23]) {
    const later = Date.now() + hours * 3600_000;
    mock.method(Date, "now", () => later);
    const then = db.getFullState(db.sessionForToken(cookie)!.familyId, me);
    mock.restoreAll();
    assert.equal(then.radar[0].group, "worry");
  }
});

test("a visitor's note as Ajji joins her card at once", async () => {
  const { cookie, id } = await visit();
  const { radar } = await getState(cookie);
  await send(cookie, { memberId: id("Mama") });
  const now = (await getState(cookie)).radar as RadarCard[];
  assert.equal(radar.find((c: RadarCard) => c.memberId === id("Mama")).group, "overdue");
  assert.deepEqual([now.find((c) => c.memberId === id("Mama"))!.group, now.find((c) => c.memberId === id("Mama"))!.quote], ["worry", HEARD]);
});

test("nothing pre-made pretends: sample notes are marked, have no recording yet, no length, no phone number and no date", async () => {
  const { cookie } = await visit();
  const state = await getState(cookie);
  for (const note of state.notes as VoiceNote[]) {
    assert.deepEqual([note.sourceMode, note.audioUrl, note.durationSec], ["demo", undefined, 0]);
    // Each translation of a quoted sentence belongs to that sentence
    const seed = SEED_NOTES.find((n) => note.id.endsWith(n.id))!;
    assert.ok(splitSentences(seed.originalTranscript).length > 0);
  }
  for (const member of state.members as FamilyMember[]) assert.equal(member.phone, "");
  for (const show of [SEED_EPISODE, SEED_EPISODE_KN]) assert.match(show.editionLabel, /Sample show/);
  const words = JSON.stringify([SEED_FAMILY, SEED_NOTES, state.reminders.map((r: { title: string }) => r.title), [SEED_EPISODE, SEED_EPISODE_KN].map(({ createdAt: _, ...rest }) => rest)]);
  assert.doesNotMatch(words, /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b|\b20\d\d\b|\d+ days|\d:\d\d|Edition \d|No\. \d/);
  // The one recording will be a file of the site, which nothing here can delete, whichever copy removes its note
  assert.equal(storage.resolveMediaUrl("/sample/ajji.wav"), null);
  assert.ok(SEED_MEMORIES.every((m) => m.illustrationKey && !m.imageUrl));
});

// What a sample may cost. Sarvam is faked, so `asked` is every request that would have been paid for.

const MB = 1024 * 1024;
const speak = (cookie: string, text: string, more = {}) => call("api/tts", { cookie, json: { text, ...more } });
const translate = (cookie: string, text: string, sourceLang = "en-IN") =>
  call("api/translate", { cookie, json: { text, sourceLang, targetLang: "hi-IN" } });
const spend = (familyId: string, what: "notes" | "characters", amount: number) =>
  sql.prepare("INSERT INTO sample_costs (family_id, at, what, amount) VALUES (?, ?, ?, ?)").run(familyId, new Date().toISOString(), what, amount);
const saidNo = async (res: Response, words: RegExp, status = 429) => {
  assert.equal(res.status, status);
  assert.match((await res.json()).error, words);
};

test("every route that can cost credits is listed here, and a sample that had its share gets nothing out of any of them", async () => {
  // A file that can reach Sarvam, or one that uses such a file
  const lib = fs.readdirSync(__dirname).filter((f) => /\.ts$/.test(f) && !/\.(test|fixture)\.ts$/.test(f));
  const paid = new Set(["sarvam"]);
  const uses = (source: string) => [...paid].some((name) => new RegExp(`(\\./|@/lib/)${name}["']`).test(source));
  for (let before = 0; before !== paid.size; ) {
    before = paid.size;
    for (const f of lib) {
      const source = fs.readFileSync(path.join(__dirname, f), "utf8");
      if (uses(source) || source.includes("api.sarvam.ai")) paid.add(f.replace(/\.ts$/, ""));
    }
  }
  assert.deepEqual([...paid].sort(), ["process-note", "read-note", "sarvam"]);
  const routes = (fs.readdirSync(API, { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /(^|\/)route\.tsx?$/.test(f))
    .filter((f) => {
      const source = fs.readFileSync(path.join(API, f), "utf8");
      return uses(source) || source.includes("api.sarvam.ai");
    })
    .map((f) => f.replace(/\/route\.tsx?$/, ""));

  const v = await busyVisitor();
  sql.prepare("UPDATE voice_notes SET status = 'failed' WHERE id = ?").run(v.note.id);
  sql.prepare("UPDATE recaps SET status = 'failed' WHERE id = ?").run(v.recap.id);
  spend(v.familyId, "notes", 10);
  spend(v.familyId, "characters", 8000);
  const as = { cookie: v.cookie };
  const SENDS: Record<string, [number, () => Promise<Response>]> = {
    "voice-note": [429, () => send(v.cookie)],
    "voice-note/[id]/retry": [429, () => call("api/voice-note/[id]/retry", { ...as, method: "POST", params: { id: v.note.id } })],
    "calls/recap": [429, () => call("api/calls/recap", { ...as, form: { memberId: v.ajji, callId: v.callId, file: recording() } })],
    "calls/recap/[id]/retry": [429, () => call("api/calls/recap/[id]/retry", { ...as, method: "POST", params: { id: v.recap.id } })],
    tts: [429, () => speak(v.cookie, "Hello")],
    translate: [429, () => translate(v.cookie, "Hello")],
    // Closed to samples
    ask: [403, () => call("api/ask", { ...as, json: { question: "x" } })],
    episode: [403, () => call("api/episode", { ...as, json: {} })],
    memory: [403, () => call("api/memory", { ...as, form: { file: recording(), title: "x" } })],
    "memory-story": [403, () => call("api/memory-story", { ...as, form: { file: recording(), memoryId: "x" } })],
    // They only say whether there is a key
    state: [200, () => call("api/state", as)],
    status: [200, () => call("api/status", as)],
  };
  assert.deepEqual(routes.sort(), Object.keys(SENDS).sort());
  const files = fs.readdirSync(path.join(dataDir, "media"), { recursive: true }).length;
  asked = 0;
  for (const [route, [status, go]] of Object.entries(SENDS)) assert.equal((await go()).status, status, route);
  assert.equal(asked, 0);
  assert.equal(fs.readdirSync(path.join(dataDir, "media"), { recursive: true }).length, files);
  // Both can still be tried again tomorrow
  const state = await getState(v.cookie);
  assert.equal(state.notes.find((n: VoiceNote) => n.id === v.note.id).status, "failed");
  assert.equal(state.callLogs[0].recaps[0].status, "failed");
  assert.equal((await getMedia(v.files[2], v.cookie)).status, 200); // what was made before still plays
  assert.equal((await speak(v.cookie, "Private speech")).status, 200);
  assert.equal(asked, 0);
});

test("notes, recaps and retries share one 10, and only what starts something counts", async () => {
  const { cookie, id, familyId } = await visit();
  const ajji = id("Ajji");
  const left = () => 10 - Number(sql.prepare("SELECT SUM(amount) AS n FROM sample_costs WHERE family_id = ? AND what = 'notes'").get(familyId)!.n ?? 0);
  down = true;
  const { note } = await (await send(cookie, { memberId: ajji })).json();
  const { callId } = await (await call("api/calls", { cookie, json: { memberId: ajji, outcome: "spoke" } })).json();
  const recapId = "b".repeat(32);
  const recap = () => call("api/calls/recap", { cookie, form: { id: recapId, memberId: ajji, callId, file: recording() } });
  await recap();
  assert.equal(left(), 8);
  assert.equal((await recap()).status, 200); // the same one, after a lost answer
  assert.equal(left(), 8);
  const retryNote = () => call("api/voice-note/[id]/retry", { cookie, method: "POST", params: { id: note.id } });
  const retryRecap = () => call("api/calls/recap/[id]/retry", { cookie, method: "POST", params: { id: recapId } });
  await Promise.all([retryNote(), retryNote()]); // a double tap starts it once
  assert.equal(left(), 7);
  down = false;
  await retryNote();
  await retryRecap();
  assert.equal(left(), 5);
  await retryNote(); // both are read by now
  await retryRecap();
  assert.equal(left(), 5);
  for (let i = 0; i < 5; i++) assert.equal((await send(cookie)).status, 200);
  await saidNo(await call("api/calls/recap", { cookie, form: { memberId: ajji, callId, text: "One more" } }), /10 new notes.*still look around/);
});

test("reading aloud and translating count characters: 8,000 in a copy and 40,000 in all samples a day", async () => {
  const [one, two] = [await visit(), await visit()];
  const words = (letter: string) => letter.repeat(2000);
  // All at the same moment, so none of them can slip past
  const all = await Promise.all(["a", "b", "c", "d", "e", "f"].map((l, i) => (i % 2 ? translate(one.cookie, words(l)) : speak(one.cookie, words(l)))));
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 200, 200, 200, 429, 429]);
  assert.equal(sql.prepare("SELECT SUM(amount) AS n FROM sample_costs WHERE family_id = ?").get(one.familyId)!.n, 8000);
  const before = asked;
  await saidNo(await translate(one.cookie, "x"), /still look around/);
  assert.equal((await speak(one.cookie, words("a"))).status, 200); // already saved, so it costs nothing
  assert.equal((await translate(one.cookie, "x", "hi-IN")).status, 200); // the same language
  assert.equal(asked, before);

  spend("sample-other", "characters", 40_000 - 8000 - 5);
  assert.equal((await speak(two.cookie, "12345")).status, 200);
  await saidNo(await speak(two.cookie, "x"), /for today.*still look around/);
  assert.equal((await send(two.cookie)).status, 200); // notes are counted on their own

  const real = await enter(await startFamily());
  for (const letter of ["v", "w", "x", "y", "z"]) assert.equal((await speak(real.cookie, letter.repeat(2400))).status, 200);
  assert.equal((await translate(real.cookie, "z".repeat(1000))).status, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM sample_costs WHERE family_id = ?").get(real.familyId)!.n, 0);
});

test("one request of a sample can't be huge, and a real family's can be as big as before", async () => {
  const v = await visit();
  const real = await enter(await startFamily());
  const { callId } = await (await call("api/calls", { cookie: v.cookie, json: { memberId: v.id("Ajji"), outcome: "spoke" } })).json();
  const big = () => new Blob([new Uint8Array(2 * MB + 1)], { type: "audio/webm" });
  const long = "x".repeat(2001);
  const typed = "x".repeat(301); // a note goes into every language of the family, so its words cost more
  const recap = (form: Record<string, string | Blob>) => call("api/calls/recap", { cookie: v.cookie, form: { memberId: v.id("Ajji"), callId, ...form } });
  asked = 0;
  for (const go of [
    () => send(v.cookie, { file: big(), durationSec: "3" }), // whatever length it claims
    () => send(v.cookie, { demoText: typed }),
    () => recap({ file: big() }),
    () => recap({ text: typed }),
    () => speak(v.cookie, long),
    () => translate(v.cookie, long),
  ]) {
    await saidNo(await go(), /In a sample/, 413);
  }
  assert.equal(asked, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM sample_costs").get()!.n, 0);
  assert.equal((await send(v.cookie, { file: new Blob([new Uint8Array(2 * MB)], { type: "audio/webm" }), demoText: "x".repeat(300) })).status, 200);
  assert.equal((await send(real.cookie, { file: big(), demoText: long })).status, 200);
});

test("typed words have a longest size in a real family too, because each note is translated", async () => {
  const real = await enter(await startFamily());
  const { member } = await (await call("api/members", { cookie: real.cookie, json: { name: "Asha", preferredLang: "kn-IN" } })).json();
  const { callId } = await (await call("api/calls", { cookie: real.cookie, json: { memberId: member.id, outcome: "spoke" } })).json();
  const recap = (text: string) => call("api/calls/recap", { cookie: real.cookie, form: { memberId: member.id, callId, text } });
  asked = 0;
  await saidNo(await send(real.cookie, { demoText: "x".repeat(5001) }), /5,000 characters/, 413);
  await saidNo(await send(real.cookie, { file: recording(), demoText: "x".repeat(5001) }), /5,000 characters/, 413);
  await saidNo(await recap("x".repeat(5001)), /5,000 characters/, 413);
  await saidNo(await translate(real.cookie, "x".repeat(10_001)), /too long/, 413);
  assert.equal(asked, 0);
  assert.equal((await getState(real.cookie)).notes.length, 0);
  // A form sends each new line as two characters, but whoever typed it sees one
  const lines = "x".repeat(4950) + "\r\n".repeat(49) + "x";
  assert.equal((await send(real.cookie, { demoText: lines })).status, 200);
  assert.equal((await recap(lines)).status, 200);
  assert.equal((await send(real.cookie, { demoText: "x".repeat(5000) })).status, 200);
  assert.equal((await recap("x".repeat(5000))).status, 200);
});

test("a sample's recording over 30 seconds goes no further than Sarvam's own refusal, also when it is tried again", async () => {
  const v = await visit();
  const ajji = v.id("Ajji");
  const { callId } = await (await call("api/calls", { cookie: v.cookie, json: { memberId: ajji, outcome: "spoke" } })).json();
  const note = async (id: string) => (await getState(v.cookie)).notes.find((n: VoiceNote) => n.id === id) as VoiceNote;
  const recap = async () => (await getState(v.cookie)).callLogs[0].recaps[0];
  const quick = "/speech-to-text";

  heard = null; // 40 seconds, whatever the phone says
  urls = [];
  const sent = (await (await send(v.cookie, { memberId: ajji, durationSec: "3" })).json()).note;
  assert.deepEqual(urls, [quick]); // no batch job, no reading, no translation
  assert.deepEqual([(await note(sent.id)).status, (await note(sent.id)).failReason, (await note(sent.id)).originalTranscript], ["failed", "too_long", ""]);
  await call("api/calls/recap", { cookie: v.cookie, form: { memberId: ajji, callId, file: recording(), text: "Typed." } });
  assert.deepEqual([(await recap()).status, (await recap()).failReason, (await recap()).text], ["failed", "too_long", "Typed."]);
  await call("api/voice-note/[id]/retry", { cookie: v.cookie, method: "POST", params: { id: sent.id } });
  await call("api/calls/recap/[id]/retry", { cookie: v.cookie, method: "POST", params: { id: (await recap()).id } });
  assert.deepEqual(urls, [quick, quick, quick, quick]);
  // One that a restart stopped half way is tried again under the same rule
  sql.prepare("UPDATE voice_notes SET status = 'failed', fail_reason = 'interrupted' WHERE id = ?").run(sent.id);
  await call("api/voice-note/[id]/retry", { cookie: v.cookie, method: "POST", params: { id: sent.id } });
  assert.deepEqual([urls.length, urls.at(-1), (await note(sent.id)).failReason], [5, quick, "too_long"]);
  // Nothing is left to try again: a recap keeps the words typed with it
  await call("api/calls/recap/[id]/dismiss", { cookie: v.cookie, method: "POST", params: { id: (await recap()).id } });
  assert.deepEqual([(await recap()).status, (await recap()).text], ["ready", "Typed."]);

  // A second wall: more words than half a minute holds
  heard = "x".repeat(801);
  urls = [];
  const wordy = (await (await send(v.cookie)).json()).note;
  assert.deepEqual([urls, (await note(wordy.id)).failReason], [[quick], "too_long"]);

  // A real family still takes the long way
  const real = await enter(await startFamily());
  heard = null;
  urls = [];
  await send(real.cookie);
  assert.deepEqual(urls, [quick, "/speech-to-text/job/v1"]);
  heard = "x".repeat(2001);
  await send(real.cookie);
  assert.equal((await getState(real.cookie)).notes[0].status, "ready");
});

test("a sample's recorder stops at 25 seconds and says so, and a real family's at 2 minutes", () => {
  assert.deepEqual([longest("sample"), longest("real")], [25, 120]);
  assert.match(whyStopped("sample", 25), /25 second limit in a sample.*kept/);
  assert.match(whyStopped("real", 120), /2 minute limit.*kept/);
  assert.match(whyStopped("real", 25), /microphone stopped/);
  assert.match(whyStopped("sample", 3), /microphone stopped/);
  // Every recorder and every reason goes through these two
  const dir = path.join(__dirname, "../components");
  for (const f of fs.readdirSync(dir).filter((f) => /(?<!test)\.tsx$/.test(f))) {
    const source = fs.readFileSync(path.join(dir, f), "utf8");
    if (f === "ElderPage.tsx") {
      assert.match(source, /useRecorder\(\{ maxSeconds: NOTE_SECONDS \}\)/); // an elder is always in a real family
      continue;
    }
    if (f === "AskFamilyBar.tsx") {
      assert.match(source, /const MAX_SECONDS = 25;/); // a question, never a note
      continue;
    }
    for (const [, seconds] of source.matchAll(/useRecorder\(\{ maxSeconds: ([^}]*) \}/g)) assert.match(seconds, /^longest\(/, f);
    assert.doesNotMatch(source, /whyItStopped|NOTE_SECONDS/, f);
  }
});

test("only what the app itself plays is shared: anything else stays in its copy and goes with it", async () => {
  const [a, b] = [await visit(), await visit()];
  const shared = () => Number(sql.prepare("SELECT COUNT(*) AS n FROM tts_cache WHERE family_id = ?").get(db.SHARED_CLIPS)!.n);
  const before = shared();
  const kannada = SEED_NOTES.find((n) => n.memberId === "ajji")!.originalTranscript;
  await speak(a.cookie, kannada, { language: "kn-IN", pace: 0.88, memberId: a.id("Ajji") });
  assert.equal(shared(), before + 1);
  for (const more of [
    { language: "ta-IN" }, // not its own language
    { language: "kn-IN", gender: "male" }, // not Ajji's voice
    { language: "kn-IN", pace: 0.95 }, // no screen plays a note at this pace
  ]) {
    await speak(a.cookie, kannada, more);
  }
  assert.equal(shared(), before + 1);
  assert.equal(rowsOf(a.familyId)[TABLES.indexOf("tts_cache")].length, 3);

  // A pace the app never uses is the usual one, for everyone, so it makes no clip of its own
  const real = await enter(await startFamily());
  for (const { cookie } of [b, real]) {
    const urls = new Set<string>();
    for (const pace of [0.96, 0.961, 1.7, -3, 1e9, "0.88", null]) urls.add((await (await speak(cookie, "Same", { pace })).json()).audioUrl);
    assert.equal(urls.size, 1);
    assert.notEqual((await (await speak(cookie, "Same", { pace: 0.88 })).json()).audioUrl, [...urls][0]);
  }
});

test("the sample family can't be changed, and a real one can", async () => {
  const v = await visit();
  const real = await enter(await startFamily());
  const change = async (who: Visitor, id: string) => {
    const as = { cookie: who.cookie };
    return [
      await call("api/members", { ...as, json: { name: "Kamala", preferredLang: "ta-IN" } }),
      await call("api/members/[id]", { ...as, method: "PATCH", json: { preferredLang: "ta-IN" }, params: { id } }),
      await call("api/family", { ...as, method: "PATCH", json: { name: "Mine" } }),
      await call("api/members/[id]", { ...as, method: "DELETE", params: { id } }),
    ];
  };
  const { members, family } = await getState(v.cookie);
  for (const res of await change(v, v.id("Ajji"))) {
    assert.deepEqual([res.status, (await res.json()).error], [403, "You can't change the sample family. Start your own family to do that."]);
  }
  const now = await getState(v.cookie);
  assert.deepEqual([now.members, now.family], [members, family]);
  // The old shared sample too
  const shared = db.createLink(db.SAMPLE_FAMILY_ID, "diya", "caller");
  for (const res of await change({ ...v, cookie: shared }, "ajji")) assert.equal(res.status, 403);

  const { member } = await (await call("api/members", { cookie: real.cookie, json: { name: "Nani" } })).json();
  for (const res of await change(real, member.id)) assert.equal(res.status, 200);
  assert.deepEqual((await getState(real.cookie)).family.name, "Mine");

  // Every route that can write to these two tables is one of the ones above, or makes a family or a link
  const lib = fs.readFileSync(path.join(__dirname, "db.ts"), "utf8");
  const parts = lib.split(/^(export )?function /m); // text, "export " or nothing, text, ...
  const writers: string[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const changes = /(INTO|UPDATE|DELETE FROM) (members|families)\b/.test(parts[i + 1]) || writers.some((w) => new RegExp(`\\b${w}\\(`).test(parts[i + 1]));
    if (parts[i] && changes) writers.push(/^\w+/.exec(parts[i + 1])![0]);
  }
  for (const name of ["createFamily", "createLink", "deleteMember", "insertMember", "updateFamilyName", "updateMember"]) assert.ok(writers.includes(name), name);
  const using = (fs.readdirSync(API, { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => f.endsWith("route.ts") && new RegExp(`\\b(${writers.join("|")})\\(`).test(fs.readFileSync(path.join(API, f), "utf8")));
  assert.deepEqual(using.sort(), ["families/route.ts", "family/route.ts", "links/route.ts", "members/[id]/route.ts", "members/route.ts"]);
});

test("a sample's note is translated into its three languages only, whoever is in the family", async () => {
  const { familyId, cookie } = await visit();
  const real = await enter(await startFamily());
  const translated: string[] = [];
  const answer = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith("/translate")) translated.push(JSON.parse(String(init?.body)).target_language_code);
    return answer(url as string, init);
  }) as typeof fetch;
  for (const lang of ["ta-IN", "te-IN"] as const) {
    for (const id of [familyId, real.familyId]) db.insertMember(id, { name: lang, preferredLang: lang });
  }
  heard = "One. Two."; // more than one sentence, so the quoted one is translated apart
  await send(cookie);
  assert.deepEqual([...new Set(translated)].sort(), ["hi-IN", "kn-IN"]);
  translated.length = 0;
  await send(real.cookie);
  assert.deepEqual([...new Set(translated)].sort(), ["ta-IN", "te-IN"]);
});

test("a copy is deleted 10 minutes after it ended and not before, so what was arriving is finished with", async () => {
  const [early, late] = [await visit(), await visit()];
  setAge(early.familyId, 24 + 9 / 60);
  setAge(late.familyId, 24 + 11 / 60);
  await visit();
  assert.deepEqual([families().includes(early.familyId), families().includes(late.familyId)], [true, false]);
});

test("the start page: only the server's own word that this phone's sample ended clears it, never the address", async () => {
  Object.assign(globalThis, { React: require("react") }); // Next adds it to a page by itself
  const headers = require("next/headers");
  const { default: StartPage } = require("../app/start/page");
  const { StartForm } = require("../components/StartForm");
  const real = headers.cookies;
  let cookie = "";
  Object.defineProperty(headers, "cookies", { configurable: true, value: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }) });
  const given = async (sample?: string) => {
    let props: { sampleOver: boolean; sampleFirst: boolean; openedAs: string | null } | undefined;
    const look = (node: any): void => {
      if (Array.isArray(node)) return node.forEach(look);
      if (node?.type === StartForm) props = node.props;
      if (node?.props) look(node.props.children);
    };
    look(await StartPage({ searchParams: Promise.resolve({ sample }) }));
    return [props!.sampleOver, props!.sampleFirst, props!.openedAs];
  };
  try {
    assert.deepEqual(await given("ended"), [false, true, null]); // anyone can send this address
    const v = await visit();
    cookie = v.cookie;
    assert.deepEqual(await given("ended"), [false, true, v.me]); // an old link, while another sample is open
    setAge(v.familyId, 25);
    assert.deepEqual(await given(), [true, true, null]);
    const family = await enter(await startFamily());
    cookie = family.cookie;
    assert.deepEqual(await given("ended"), [false, true, family.me]);
    cookie = "not-a-link";
    assert.deepEqual(await given("ended"), [false, true, null]);
  } finally {
    Object.defineProperty(headers, "cookies", { configurable: true, value: real });
  }
});
