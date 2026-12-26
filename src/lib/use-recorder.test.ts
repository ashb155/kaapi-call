import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { createRecorder, recordClip } from "./use-recorder";

const settle = () => new Promise<void>((done) => setImmediate(done));

class FakeTrack extends EventTarget {
  readyState = "live";
  stop() {
    this.readyState = "ended"; // as in a browser, stopping it ourselves sends no "ended" event
  }
}

let words = "hello"; // what the next recording holds
let type = "audio/webm;codecs=opus";
let started = 0;
/** "cut": gives an empty last piece, as Safari does when the microphone goes away. "stuck": never says it stopped.
 * "late": a slow phone takes 9 seconds over the last piece. */
let ending: "normal" | "cut" | "stuck" | "late" = "normal";

/** Like the real one, it hands over the audio a moment after it stops. */
class FakeMediaRecorder extends EventTarget {
  state = "inactive";
  mimeType = "";
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(readonly stream: { getTracks(): FakeTrack[] }) {
    super();
    // By the standard it also stops by itself when its microphone goes away
    for (const t of stream.getTracks()) t.addEventListener("ended", () => this.state === "recording" && this.stop());
  }
  start(slice?: number) {
    started++;
    if (slice && ending !== "normal") {
      setInterval(() => this.state === "recording" && this.ondataavailable?.({ data: new Blob(["bit "]) }), slice);
    }
    this.state = "recording";
    this.mimeType = type;
  }
  stop() {
    if (this.state === "inactive") throw new Error("InvalidStateError");
    this.state = "inactive";
    if (ending === "stuck") return;
    (ending === "late" ? (fn: () => void) => setTimeout(fn, 9000) : setImmediate)(() => {
      this.ondataavailable?.({ data: new Blob([ending === "cut" ? "" : words]) });
      this.onstop?.();
    });
  }
}

/** A phone whose person has to answer the microphone question, or has answered already. */
function phone(maxSeconds = 120, { ask = false } = {}) {
  const tracks: FakeTrack[] = [];
  const answers: (() => void)[] = [];
  const page = { hidden: false };
  const rec = createRecorder(
    maxSeconds,
    {
      openMicrophone: async () => {
        if (ask) await new Promise<void>((yes) => answers.push(yes));
        const track = new FakeTrack();
        tracks.push(track);
        return { getTracks: () => [track] } as never;
      },
      newRecorder: (stream) => new FakeMediaRecorder(stream as never) as never,
      hidden: () => page.hidden,
    },
    () => {}
  );
  return { rec, tracks, answers, page, micOn: () => tracks.some((t) => t.readyState === "live") };
}

beforeEach(() => {
  words = "hello";
  type = "audio/webm;codecs=opus";
  started = 0;
  ending = "normal";
  mock.timers.reset();
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
  const began = Date.now();
  mock.method(performance, "now", () => Date.now() - began); // it goes with the faked time
});

test("a recording is kept with its true length until it is cleared", async () => {
  const { rec, micOn } = phone();
  rec.start();
  await settle();
  assert.deepEqual([rec.state, rec.blob, micOn()], ["recording", null, true]);
  mock.timers.tick(7000);
  assert.equal(rec.seconds, 7);
  mock.timers.tick(600);
  rec.stop();
  await settle();
  assert.deepEqual([rec.state, rec.seconds, await rec.blob?.text(), micOn()], ["stopped", 8, "hello", false]);
  await rec.start(); // must not replace what nobody has taken yet
  assert.equal(await rec.blob?.text(), "hello");
  assert.equal(started, 1);
  rec.clear();
  assert.deepEqual([rec.state, rec.seconds, rec.blob], ["idle", 0, null]);
});

test("after Stop it still counts as recording until the audio is in hand, so Send stays off", async () => {
  const { rec } = phone();
  rec.start();
  await settle();
  rec.stop();
  assert.deepEqual([rec.state, rec.finishing, rec.blob], ["recording", true, null]);
  rec.stop(); // a second tap
  rec.clear(); // nothing finished to clear, and the audio on its way must survive
  await settle();
  assert.deepEqual([rec.state, rec.finishing], ["stopped", false]);
  assert.equal(await rec.blob?.text(), "hello");
});

test("at the limit it stops by itself, turns the microphone off and keeps the recording", async () => {
  const { rec, micOn } = phone(2);
  const clip = recordClip(rec);
  await settle();
  mock.timers.tick(1750);
  assert.equal(rec.state, "recording");
  mock.timers.tick(250);
  const got = await clip;
  assert.deepEqual([await got?.blob.text(), got?.seconds, micOn()], ["hello", 2, false]);
});

test("two taps on Record open one microphone and give one recording", async () => {
  const { rec, tracks, answers } = phone(120, { ask: true });
  const clips = [recordClip(rec), recordClip(rec)];
  assert.equal(answers.length, 1);
  answers[0]();
  await settle();
  clips.push(recordClip(rec)); // and once more while it records
  await settle();
  rec.stop();
  const got = await Promise.all(clips);
  assert.equal(got.filter(Boolean).length, 1);
  assert.deepEqual([tracks.length, started], [1, 1]);
});

test("stop before the microphone opens records nothing and leaves it off", async () => {
  const { rec, answers, micOn } = phone(120, { ask: true });
  rec.stop(); // never started: does nothing
  const first = recordClip(rec);
  rec.stop();
  const second = recordClip(rec); // tapped again before answering
  answers[1]();
  await settle();
  assert.equal(rec.state, "recording");
  answers[0](); // the first answer comes late
  await settle();
  assert.equal(await first, null);
  assert.equal(rec.state, "recording", "the late answer must not disturb the second try");
  assert.equal(started, 1);
  rec.stop();
  assert.equal(await (await second)?.blob.text(), "hello");
  assert.equal(micOn(), false);
});

test("a refused, missing or unusable microphone is said, and can be tried again", async () => {
  const refuse = (name: string) => async () => {
    throw new DOMException("x", name);
  };
  const track = new FakeTrack();
  const open = async () => ({ getTracks: () => [track] }) as never;
  const rows = [
    ["blocked", refuse("NotAllowedError"), FakeMediaRecorder],
    ["unsupported", refuse("NotFoundError"), FakeMediaRecorder],
    ["unsupported", refuse("NotReadableError"), FakeMediaRecorder], // another app is using it
    ["unsupported", open, undefined], // no MediaRecorder on this phone
  ] as const;
  for (const [error, openMicrophone, Recorder] of rows) {
    const rec = createRecorder(
      120,
      { openMicrophone, newRecorder: (stream) => new Recorder!(stream as never) as never, hidden: () => false },
      () => {}
    );
    assert.equal(await recordClip(rec), null);
    assert.deepEqual([rec.state, rec.error], ["idle", error]);
  }
  assert.equal(track.readyState, "ended", "a microphone that opened is turned off again");

  let blocked = true;
  const rec = createRecorder(
    120,
    {
      openMicrophone: () => (blocked ? refuse("NotAllowedError")() : open()),
      newRecorder: (stream) => new FakeMediaRecorder(stream as never) as never,
      hidden: () => false,
    },
    () => {}
  );
  await rec.start();
  assert.equal(rec.error, "blocked");
  rec.clear();
  assert.equal(rec.error, null);
  blocked = false;
  rec.start();
  await settle();
  assert.deepEqual([rec.state, rec.error], ["recording", null]);
  rec.stop();
});

test("losing the microphone, or a phone call taking it, keeps what was said", async () => {
  for (const event of ["ended", "mute"]) {
    const { rec, tracks, micOn } = phone();
    const clip = recordClip(rec);
    await settle();
    mock.timers.tick(3000);
    tracks[0].dispatchEvent(new Event(event));
    tracks[0].dispatchEvent(new Event("ended"));
    const got = await clip;
    assert.deepEqual([await got?.blob.text(), got?.seconds, micOn()], ["hello", 3, false], event);
  }
});

test("an empty recording gives nothing to send", async () => {
  words = "";
  const { rec, micOn } = phone();
  const clip = recordClip(rec);
  await settle();
  rec.stop();
  assert.equal(await clip, null);
  assert.deepEqual([rec.state, rec.blob, micOn()], ["stopped", null, false]);
  words = "hello";
  rec.start(); // at once, because the screen has just asked for another try, and it doesn't block the next try
  await settle();
  assert.equal(rec.state, "recording");
  rec.stop();
});

test("the recording says which format the phone really used", async () => {
  type = "audio/mp4"; // iPhone
  const { rec } = phone();
  const clip = recordClip(rec);
  await settle();
  rec.stop();
  assert.equal((await clip)?.blob.type, "audio/mp4");
});

test("leaving while recording turns the microphone off and keeps the recording once", async () => {
  for (const stopFirst of [true, false]) {
    const { rec, micOn } = phone();
    const kept: string[] = [];
    const done = recordClip(rec).then(async (clip) => clip && kept.push(await clip.blob.text()));
    await settle();
    rec.stop(); // the page changed
    if (stopFirst) rec.stop(); // and Stop was tapped just before
    await done;
    await settle();
    assert.deepEqual([kept, micOn()], [["hello"], false]);
  }
});

test("a late second tap on Stop, or one just after the limit, doesn't start another recording", async () => {
  for (const limitCameFirst of [false, true]) {
    started = 0;
    const { rec, micOn } = phone(4);
    const clip = recordClip(rec);
    await settle();
    mock.timers.tick(limitCameFirst ? 4000 : 3000);
    rec.stop(); // with the limit, this tap lands before the audio has arrived
    assert.equal(await (await clip)?.blob.text(), "hello");
    mock.timers.tick(250);
    assert.equal(await recordClip(rec), null); // the button is Record again by now
    assert.deepEqual([rec.state, started, micOn()], ["idle", 1, false]);
    mock.timers.tick(1000);
    rec.start(); // a tap that means it
    await settle();
    assert.equal(rec.state, "recording");
    rec.stop();
    await settle();
  }
});

test("a microphone that opens after the person left the app is turned off, and Record works when they return", async () => {
  const { rec, page, answers, micOn } = phone(120, { ask: true });
  const clip = recordClip(rec);
  page.hidden = true;
  answers[0]();
  assert.equal(await clip, null);
  assert.deepEqual([rec.state, rec.error, started, micOn()], ["idle", null, 0, false]);

  page.hidden = false;
  rec.start();
  page.hidden = true; // some phones hide the page behind their own permission question
  page.hidden = false;
  answers[1]();
  await settle();
  assert.deepEqual([rec.state, micOn()], ["recording", true]);
  rec.stop();
});

test("the microphone goes off the moment it is stopped, and the last words still arrive", async () => {
  const { rec, micOn } = phone();
  const clip = recordClip(rec);
  await settle();
  rec.stop();
  assert.equal(micOn(), false);
  assert.equal(await (await clip)?.blob.text(), "hello");
});

test("what was said so far is kept when the phone gives no last piece, or never says it stopped", async () => {
  for (const how of ["cut", "stuck"] as const) {
    ending = how;
    const { rec, tracks, micOn } = phone();
    const clip = recordClip(rec);
    await settle();
    mock.timers.tick(3000);
    tracks[0].dispatchEvent(new Event("ended"));
    await settle();
    assert.equal(micOn(), false);
    mock.timers.tick(10_000);
    const got = await clip;
    assert.deepEqual([await got?.blob.text(), got?.seconds], ["bit bit bit ", 3], how);
  }
});

test("a slow phone's last piece is waited for, and Send stays off until then", async () => {
  ending = "late";
  const { rec, micOn } = phone();
  const clip = recordClip(rec);
  await settle();
  mock.timers.tick(2000);
  rec.stop();
  mock.timers.tick(8900);
  await settle();
  assert.deepEqual([rec.state, rec.blob, micOn()], ["recording", null, false]);
  mock.timers.tick(100);
  const got = await clip;
  assert.deepEqual([await got?.blob.text(), got?.seconds], ["bit bit hello", 2]);
});

test("the length is right when the phone's clock is changed meanwhile", async () => {
  const { rec } = phone();
  let now = 0;
  mock.method(performance, "now", () => now);
  const clip = recordClip(rec);
  await settle();
  mock.method(Date, "now", () => -3_600_000); // an hour back
  now = 5000;
  rec.stop();
  const got = await clip;
  assert.deepEqual([got?.seconds, got?.brief], [5, false]);
});

test("whoever asks gets what was recorded so far, about every 3 seconds, and nothing after Stop", async () => {
  ending = "cut";
  const { rec } = phone();
  const parts: [string, number][] = [];
  const reading: Promise<unknown>[] = [];
  const clip = recordClip(rec, (audio, seconds) => reading.push(audio.text().then((text) => parts.push([text, seconds]))));
  await settle();
  mock.timers.tick(900);
  assert.equal(reading.length, 0); // not a slip of the finger
  mock.timers.tick(100);
  for (let i = 0; i < 6; i++) mock.timers.tick(1000);
  rec.stop();
  await clip;
  await Promise.all(reading);
  assert.deepEqual(parts, [["bit ", 1], ["bit bit bit bit ", 4], ["bit bit bit bit bit bit bit ", 7]]);
});
