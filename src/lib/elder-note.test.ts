import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, before, beforeEach, mock, test } from "node:test";
import { call, until } from "./call-route.fixture";
import { recordAndSend, sendWaiting } from "./elder-note";
import { phone } from "./fake-indexeddb.fixture";
import { keepNote, waitingNotes } from "./note-box";
import { load } from "./phone-store";
import { createRecorder, type Recorder } from "./use-recorder";

// Tap, talk, tap: the elder's note through the real recorder, the real store and the real routes.
let db: typeof import("./db");
let cookie: string;
let net: "ok" | "dead" | "refused" | "slow";
let gates: (() => void)[];
let posts: number;

class FakeMediaRecorder {
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    setImmediate(() => {
      this.ondataavailable?.({ data: new Blob([words]) });
      this.onstop?.();
    });
  }
}
let words: string;

function microphone(works = true): Recorder {
  return createRecorder(
    120,
    {
      openMicrophone: async () => {
        if (!works) throw new DOMException("no", "NotAllowedError");
        return { getTracks: () => [{ stop() {}, addEventListener() {} }] } as never;
      },
      newRecorder: () => new FakeMediaRecorder() as never,
      hidden: () => false,
    },
    () => {}
  );
}

before(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-elder-"));
  delete process.env.SARVAM_API_KEY;
  db = await import("./db");
});

beforeEach(() => {
  mock.method(console, "error", () => {});
  phone.rows = new Map();
  phone.works = "yes";
  net = "ok";
  gates = [];
  posts = 0;
  words = "hello";
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    posts++;
    if (net === "dead") throw new TypeError("Failed to fetch");
    if (net === "refused") return Response.json({ error: "No." }, { status: 500 });
    if (net === "slow") await new Promise<void>((go) => gates.push(go));
    const form = Object.fromEntries((init.body as FormData).entries()) as Record<string, string | Blob>;
    return call(url.slice(1), { cookie, form, headers: Object.fromEntries(new Headers(init.headers).entries()) });
  }) as typeof fetch;
});

/** An elder with their link open on this phone. */
function elder() {
  const { familyId } = db.createFamily({ name: "F", memberName: "Asha", preferredLang: "en-IN", timezone: "Europe/London" });
  const me = db.insertMember(familyId, { name: "Ajji", preferredLang: "kn-IN" }).id;
  cookie = db.createLink(familyId, me, "elder");
  return { me, link: cookie, notes: () => db.getFullState(familyId).notes };
}
/** Taps, talks for this long, taps. */
async function talk(rec: Recorder, me: string, ms = 5000) {
  let now = Math.round(performance.now());
  const clock = mock.method(performance, "now", () => now);
  const done = recordAndSend(rec, me);
  await until(() => rec.state === "recording", "it never recorded");
  now += ms;
  rec.stop();
  clock.mock.restore();
  return done;
}

test("stopping sends the note, once, and says sent only when the server has it", async () => {
  const { me, notes } = elder();
  net = "slow";
  let said: unknown;
  const done = talk(microphone(), me).then((outcome) => (said = outcome));
  await until(() => gates.length > 0, "it was never sent");
  assert.deepEqual([notes().length, said, [...phone.rows.values()].length], [0, undefined, 1]); // on the phone first
  gates[0]();
  assert.equal(await done, "sent");
  assert.deepEqual(notes().map((n) => [n.memberId, n.durationSec, n.sourceLabel]), [[me, 5, "mic"]]);
  await load(me);
  assert.deepEqual([posts, waitingNotes(me).length, phone.rows.size], [1, 0, 0]);
});

test("under a second, empty or blocked: nothing is kept or sent", async () => {
  const { me, notes } = elder();
  assert.equal(await talk(microphone(), me, 900), "short");
  words = "";
  assert.equal(await talk(microphone(), me), "short");
  const blocked = microphone(false);
  assert.deepEqual([await recordAndSend(blocked, me), blocked.error], [null, "blocked"]);
  assert.deepEqual([posts, notes().length, waitingNotes(me).length], [0, 0, 0]);
  words = "hello";
  assert.equal(await talk(microphone(), me, 1000), "sent");
});

test("not sent: it stays on the phone, and Send again makes one note however often it is tapped", async () => {
  const { me, notes } = elder();
  for (net of ["dead", "refused"] as const) {
    assert.equal(net === "dead" ? await talk(microphone(), me) : await sendWaiting(me), "failed");
    assert.deepEqual([waitingNotes(me).length, phone.rows.size, notes().length], [1, 1, 0]);
  }
  net = "ok";
  assert.deepEqual(await Promise.all([sendWaiting(me), sendWaiting(me)]), ["sent", null]);
  assert.equal(await sendWaiting(me), null); // nothing waits
  assert.equal(notes().length, 1);
});

test("a second note stopped while an older one is still being sent goes too", async () => {
  const { me, notes } = elder();
  net = "dead";
  await talk(microphone(), me);
  net = "slow";
  const older = sendWaiting(me);
  await until(() => gates.length > 0, "it was never sent");
  assert.equal(await talk(microphone(), me), null); // the older one's sending takes it along
  net = "ok";
  gates[0]();
  assert.equal(await older, "sent");
  assert.equal(notes().length, 2);
});

test("with someone else's link open now it says so, and is never sent as theirs", async () => {
  const first = elder();
  net = "dead";
  await talk(microphone(), first.me);
  net = "ok";
  const second = elder();
  assert.equal(await sendWaiting(first.me), "link");
  assert.equal(await sendWaiting(second.me), null);
  assert.deepEqual([first.notes().length, second.notes().length, waitingNotes(second.me).length], [0, 0, 0]);
  cookie = first.link; // their own again
  assert.equal(await sendWaiting(first.me), "sent");
  assert.deepEqual([first.notes().length, second.notes().length], [1, 0]);
  cookie = "forged"; // or it was reset
  assert.equal(await talk(microphone(), first.me), "link");
});

test("a WhatsApp clip left from when they were a caller is not sent as theirs", async () => {
  const { me, notes } = elder();
  await keepNote({ id: "0".repeat(32), meId: me, memberId: "", audioBlob: new Blob(["x"]), filename: "a.ogg", sourceLabel: "whatsapp", durationSec: 0 });
  assert.equal(await sendWaiting(me), null);
  assert.equal(notes().length, 0);
});

// ---- What is recorded so far, on the phone while she talks. Each open page, or tab, is its own copy of the files.

/** The browser's locks: a page that goes lets go of its own. */
const locks = {
  held: new Map<string, object>(), // and whose they are
  as: {} as object,
  async request(name: string, options: { ifAvailable?: boolean } | (() => unknown), work?: (lock: object | null) => unknown) {
    const run = (work ?? options) as (lock: object | null) => unknown;
    if (locks.held.has(name)) return (options as { ifAvailable?: boolean }).ifAvailable ? run(null) : new Promise(() => {});
    const page = locks.as;
    locks.held.set(name, page);
    try {
      return await run({ name });
    } finally {
      if (locks.held.get(name) === page) locks.held.delete(name);
    }
  },
};

const timers: ReturnType<typeof setInterval>[] = []; // a page that went leaves its recorder's timer in this process
afterEach(() => timers.splice(0).forEach(clearInterval));

function openTab() {
  const every = globalThis.setInterval;
  mock.method(globalThis, "setInterval", (...args: Parameters<typeof every>) => {
    const timer = every(...args);
    timers.push(timer);
    return timer;
  });
  for (const file of Object.keys(require.cache)) {
    if (/[\\/]src[\\/]lib[\\/](drafts|phone-store|note-box|use-recorder|elder-note)\.ts/.test(file)) delete require.cache[file];
  }
  const store: typeof import("./phone-store") = require("./phone-store");
  const box: typeof import("./note-box") = require("./note-box");
  const lib: typeof import("./elder-note") = require("./elder-note");
  const recorder: typeof import("./use-recorder") = require("./use-recorder");
  const page = {};
  let now = 0;
  let mic!: FakeMediaRecorder;
  const rec = recorder.createRecorder(
    120,
    {
      openMicrophone: async () => ({ getTracks: () => [{ stop() {}, addEventListener() {} }] }) as never,
      newRecorder: () => (mic = new FakeMediaRecorder()) as never,
      hidden: () => false,
    },
    () => {}
  );
  const here = <T>(work: () => T): T => {
    locks.as = page;
    mock.method(performance, "now", () => now);
    return work();
  };
  return {
    ...store,
    ...box,
    ...lib,
    rec,
    talk: (me: string) => here(() => lib.recordAndSend(rec, me)),
    /** Another second goes by, with these words in it. */
    async say(text: string) {
      now += 1000;
      here(() => mic.ondataavailable!({ data: new Blob([text]) }));
      for (let i = 0; i < 8; i++) await new Promise(setImmediate);
    },
    stop: () => here(() => rec.stop()),
    /** What opening the page does. Gives how often it was told to look again. */
    async open(me: string) {
      let again = 0;
      const rows = await store.load(me, () => again++);
      box.restoreNotes(rows);
      return { again, cut: rows.some((row) => row.kind === "note" && row.talking), sent: await lib.sendWaiting(me) };
    },
    /** Closed, reloaded or killed: nothing more runs, and the browser lets go of its locks. */
    gone() {
      for (const [name, whose] of locks.held) if (whose === page) locks.held.delete(name);
    },
  };
}
const soundOf = (note: { audioUrl?: string }) =>
  fs.readFileSync(path.join(process.env.DATA_DIR!, "media", note.audioUrl!.replace("/api/media/", "")), "utf8");
const useLocks = (value: unknown) => Object.defineProperty(navigator, "locks", { configurable: true, value });

test("the page goes while she talks: what she had said is sent the next time, and says it was cut short", async () => {
  useLocks(locks);
  const { me, notes } = elder();
  const page = openTab();
  void page.talk(me);
  await until(() => page.rec.state === "recording", "it never recorded");
  for (const second of ["a", "b", "c", "d", "e"]) await page.say(second);
  assert.deepEqual([page.waitingNotes(me).length, posts, phone.rows.size], [0, 0, 1]); // nothing says "not sent" while she talks
  page.gone();
  const next = openTab();
  assert.deepEqual(await next.open(me), { again: 0, cut: true, sent: "sent" });
  assert.deepEqual(notes().map((n) => [soundOf(n), n.durationSec]), [["abcd", 4]]);
  await next.load(me);
  assert.equal(phone.rows.size, 0);
});

test("a part is never sent while its recording runs, here or in another tab, and Stop sends all of it once", async () => {
  for (const kind of ["locks", "no locks"]) {
    useLocks(kind === "locks" ? locks : undefined);
    const { me, notes } = elder();
    const first = openTab();
    const done = first.talk(me);
    await until(() => first.rec.state === "recording", "it never recorded");
    for (const second of ["a", "b", "c", "d"]) await first.say(second);
    const second = openTab();
    assert.deepEqual(await second.open(me), { again: 1, cut: false, sent: null }, kind);
    assert.deepEqual([await first.sendWaiting(me), (await first.load(me)).length], [null, 0], kind);
    assert.equal(notes().length, 0, kind);
    words = "z";
    first.stop();
    assert.equal(await done, "sent", kind);
    await second.open(me);
    assert.deepEqual(notes().map(soundOf), ["abcdz"], kind);
    first.gone();
  }
});

test("a recording that ends just as another tab looks is sent whole", async () => {
  const { me, notes } = elder();
  useLocks(locks);
  const first = openTab();
  const done = first.talk(me);
  await until(() => first.rec.state === "recording", "it never recorded");
  for (const second of ["a", "b", "c", "d"]) await first.say(second);
  const ask = async (name: string, options: { ifAvailable?: boolean }, work: (lock: object | null) => unknown) => {
    net = "dead"; // the second tab has read the part. Now the first one ends, and can't send.
    words = "z";
    first.stop();
    assert.equal(await done, "failed");
    net = "ok";
    return locks.request(name, options, work);
  };
  const second = openTab();
  useLocks({ request: ask });
  assert.equal((await second.open(me)).sent, "sent");
  assert.deepEqual(notes().map(soundOf), ["abcdz"]);
});

test("without locks a part is sent once no recording can still be running", async () => {
  useLocks(undefined);
  const { me, notes } = elder();
  const page = openTab();
  void page.talk(me);
  await until(() => page.rec.state === "recording", "it never recorded");
  for (const second of ["a", "b", "c", "d"]) await page.say(second);
  const later = Date.now() + 119_000;
  const clock = mock.method(Date, "now", () => later);
  assert.equal((await openTab().open(me)).sent, null);
  clock.mock.mockImplementation(() => later + 60_000);
  assert.equal((await openTab().open(me)).sent, "sent");
  assert.deepEqual(notes().map(soundOf), ["abcd"]);
});

test("the end couldn't be stored and isn't sent: another tab leaves the part alone", async () => {
  useLocks(locks);
  const { me, notes } = elder();
  const first = openTab();
  const done = first.talk(me);
  await until(() => first.rec.state === "recording", "it never recorded");
  for (const second of ["a", "b", "c", "d"]) await first.say(second);
  phone.works = "off";
  net = "dead";
  words = "z";
  first.stop();
  assert.equal(await done, "failed");
  phone.works = "yes";
  net = "ok";
  assert.equal((await openTab().open(me)).sent, null);
  assert.equal(await first.sendWaiting(me), "sent");
  assert.deepEqual(notes().map(soundOf), ["abcdz"]);
});

test("a check that comes due while she records again is made later, so an older part still goes", async () => {
  useLocks(undefined); // then only waiting tells that the older recording is over
  const { me, notes } = elder();
  const old = openTab();
  void old.talk(me);
  await until(() => old.rec.state === "recording", "it never recorded");
  for (const second of ["a", "b", "c", "d"]) await old.say(second);

  const page = openTab();
  let checks: (() => void)[] = [];
  mock.method(globalThis, "setTimeout", ((fn: () => void, ms: number) => (ms === 3000 ? checks.push(fn) : 0)) as never);
  const due = () => checks.splice(0).forEach((check) => check());
  const found: [boolean, unknown][] = [];
  const left = page.sendLeft(page.rec, me, (cut, sent) => void sent.then((outcome) => found.push([cut, outcome])));
  await until(() => checks.length === 1, "it doesn't look again");
  page.rec.state = "recording";
  due();
  assert.equal(checks.length, 1, "no check is left");
  const later = Date.now() + 200_000;
  mock.method(Date, "now", () => later);
  due();
  page.rec.state = "idle";
  due();
  await until(() => found.some(([, outcome]) => outcome === "sent"), "the older part was never sent");
  assert.deepEqual([found.at(-1), notes().map(soundOf)], [[true, "sent"], ["abcd"]]);
  left.stop();
});

test("a phone that can't store the parts records and sends as before", async () => {
  useLocks(locks);
  for (phone.works of ["off", "full"] as const) {
    const { me, notes } = elder();
    const page = openTab();
    const done = page.talk(me);
    await until(() => page.rec.state === "recording", "it never recorded");
    for (const second of ["a", "b", "c", "d"]) await page.say(second);
    words = "z";
    page.stop();
    assert.equal(await done, "sent");
    assert.deepEqual(notes().map(soundOf), ["abcdz"]);
  }
});

test("Stop does nothing in the first second, so a double tap is one tap", async () => {
  const { me } = elder();
  const page = openTab();
  const done = page.talk(me);
  await until(() => page.rec.state === "recording", "it never recorded");
  assert.equal(page.canStop(page.rec), false);
  page.rec.seconds = 1;
  assert.equal(page.canStop(page.rec), true);
  page.stop();
  assert.equal(await done, "short");
  assert.equal(phone.rows.size, 0);
});

test("only an answer with a note in it means sent", async () => {
  const { me, notes } = elder();
  const real = globalThis.fetch;
  for (const junk of ["{}", "[]", '{"ok":true}', '{"note":{}}', '{"note":{"id":""}}', '{"note":{"id":7}}', "null", '"ok"', "<html>"]) {
    globalThis.fetch = (async () => new Response(junk)) as typeof fetch;
    const outcome = waitingNotes(me).length ? await sendWaiting(me) : await talk(microphone(), me);
    assert.deepEqual([outcome, waitingNotes(me).length, notes().length], ["failed", 1, 0], junk);
  }
  globalThis.fetch = real;
  assert.equal(await sendWaiting(me), "sent");
  assert.equal(notes().length, 1);
});
