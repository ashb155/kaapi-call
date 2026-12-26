import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ELDER_TEXT } from "./elder-text";
import { canSpeak, hush, speak } from "./elder-voice";

let voices: string[];
let said: string[];
let files: string[];
let fileWorks: boolean;
let finish: (() => void) | undefined; // ends what the phone is saying now

beforeEach(() => {
  voices = [];
  said = [];
  files = [];
  fileWorks = true;
  Object.assign(globalThis, {
    speechSynthesis: {
      getVoices: () => voices.map((lang) => ({ lang })),
      cancel: () => said.push("(quiet)"),
      speak(u: { text: string; voice: { lang: string }; onend: () => void }) {
        said.push(`${u.voice.lang}: ${u.text}`);
        finish = () => u.onend();
      },
    },
    SpeechSynthesisUtterance: class { constructor(public text: string) {} },
    Audio: class {
      src = "";
      onended = () => {};
      pause() {}
      async play() {
        files.push(this.src);
        if (!fileWorks) throw new DOMException("no", "NotSupportedError");
        setImmediate(() => this.onended());
      }
    },
  });
});
afterEach(() => {
  ELDER_TEXT["od-IN"].checked = false;
  for (const name of ["speechSynthesis", "SpeechSynthesisUtterance", "Audio"]) Reflect.deleteProperty(globalThis, name);
});
const settled = () => new Promise((done) => setTimeout(done, 20));

test("without a voice for the language there is no Listen, and another language's voice is never used", async () => {
  voices = ["en-US", "hi-IN", "ka-GE"];
  assert.deepEqual([canSpeak("kn-IN"), canSpeak("hi-IN")], [false, true]);
  await speak("kn-IN", ["start", "safety"]);
  assert.deepEqual([said.filter((s) => s !== "(quiet)"), files], [[], []]);
  Reflect.deleteProperty(globalThis, "speechSynthesis"); // WhatsApp's own browser on some phones
  assert.equal(canSpeak("hi-IN"), false);
  await speak("hi-IN", ["start"]);
});

test("the phone's voice reads the lines one after the other, and stops for good when told to", async () => {
  voices = ["en-US", "or_IN"]; // Android's way of writing it, and Odia's other code
  assert.equal(canSpeak("od-IN"), true);
  const { start, safety, hear } = ELDER_TEXT["od-IN"];
  speak("od-IN", ["start", "safety", "hear"]);
  await settled();
  finish!();
  await settled();
  assert.deepEqual(said.slice(1), [`or_IN: ${start}`, `or_IN: ${safety}`]);
  hush();
  finish!();
  await settled();
  assert.ok(!said.some((s) => s.includes(hear)));
});

test("a checked language plays its recording, or the phone's voice while there is none", async () => {
  ELDER_TEXT["od-IN"].checked = true;
  await speak("od-IN", ["start", "sent"]);
  assert.deepEqual(files, ["/elder/od-IN/start.wav", "/elder/od-IN/sent.wav"]);
  assert.equal(said.filter((s) => s !== "(quiet)").length, 0);
  fileWorks = false;
  voices = ["or-IN"];
  speak("od-IN", ["sent"]);
  await settled();
  assert.equal(said.at(-1), `or-IN: ${ELDER_TEXT["od-IN"].sent}`);
});
