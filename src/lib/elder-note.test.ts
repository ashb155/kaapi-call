import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, beforeEach, mock, test } from "node:test";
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
  let now = Date.now();
  const clock = mock.method(Date, "now", () => now);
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
