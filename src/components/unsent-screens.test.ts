import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, mock, test } from "node:test";
import React, { createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { dropNote, keepNote, waitingNotes } from "@/lib/note-box";
import { boxOf, keepRecording, removeUnsaved, saveRecap, unsavedIn, waitingBoxes } from "@/lib/recap-box";
import { SEED_MEMORIES } from "@/lib/seed";
import { MAX_UPLOAD_BYTES, type CallLogEntry, type FamilyMember, type VoiceNote } from "@/lib/types";
import { Unsaved } from "./AfterCall";
import { FamilySheet } from "./FamilySheet";
import { GroupChatTab } from "./GroupChatTab";
import { KaapiCallApp } from "./KaapiCallApp";
import { MemoriesTab } from "./MemoriesTab";
import { useProblem } from "./Message";
import { RadarCard } from "./RadarCard";
import { RemoveButton } from "./RemoveButton";
import { TodayTab } from "./TodayTab";

const none = () => {};
const ajji = { id: "ajji", name: "Ajji", relation: "", phone: "", preferredLang: "kn-IN" } as FamilyMember;
const session = { memberId: "me", familyId: "f", role: "caller", kind: "real" } as const;
const log = (id: string): CallLogEntry => ({ id, memberId: "ajji", callerId: "me", outcome: "spoke", calledAt: "2026-12-25T10:00:00.000Z", recaps: [] });

/** Everything a component draws, with its handlers, so a test can use them without a browser. */
function drawn<P>(component: (props: P) => ReactNode, props: P): ReactElement<Record<string, any>>[] {
  const all: ReactElement<Record<string, any>>[] = [];
  const look = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(look);
    if (!isValidElement<Record<string, any>>(node)) return;
    all.push(node);
    look(node.props.children);
  };
  renderToStaticMarkup(createElement(() => (look(component(props)), null)));
  return all;
}
const html = <P extends object>(component: ComponentType<P>, props: P) => renderToStaticMarkup(createElement(component, props));

// A recording left here would be asked about
afterEach(() => {
  for (const me of ["me", "small", "big", "first", "second", "early", "next"]) {
    waitingNotes(me).forEach((n) => dropNote(n.id));
    waitingBoxes(me).forEach((box) => unsavedIn(box).forEach((i) => removeUnsaved(me, box.call, i.id)));
  }
});

test("the app opens on Radar", () => {
  const lit = [...html(KaapiCallApp, {}).matchAll(/<button[^>]*class="([^"]*)"[^>]*>(?:(?!<\/button>).)*>(Radar|Notes)<\/span><\/button>/g)];
  assert.deepEqual(lit.map(([, look, name]) => [name, look.includes("text-[#9F3E1E]")]), [["Radar", true], ["Notes", false]]);
});

test("We spoke sends the id made when Call was tapped", async () => {
  const saved = JSON.stringify({ meId: "me", memberId: "ajji", at: Date.now(), callId: "made-on-the-phone" });
  const before = globalThis.fetch;
  let body = "";
  Object.assign(globalThis, {
    sessionStorage: { getItem: () => saved, removeItem: none },
    fetch: async (_: string, init: RequestInit) => ((body = String(init.body)), Response.json({ callId: "c" })),
  });
  try {
    const card = drawn(TodayTab, {
      session, members: [ajji], notes: [], callLogs: [], reminders: [], stats: null, displayLang: "en-IN", seniorMode: false,
      radar: [{ memberId: "ajji", group: "good", callNow: false, unread: false, noteId: null, quote: null, followUpId: null, daysSinceCall: 1, waitingSince: null, listening: false, more: [] }],
      onOpenDrop: none, onOpenFamily: none, onData: none, onDeleteNote: none, onRetryNote: none, onRemindersChanged: none, onSay: none,
    } as unknown as Parameters<typeof TodayTab>[0]).find((e) => e.type === RadarCard)!;
    await card.props.onLog("spoke");
    assert.deepEqual(JSON.parse(body), { memberId: "ajji", outcome: "spoke", id: "made-on-the-phone" });
  } finally {
    globalThis.fetch = before;
    Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("Memories: a blocked or missing microphone, or no key, says so and sends nothing", async () => {
  const said: string[] = [];
  let sent = 0;
  let asked = 0;
  const before = globalThis.fetch;
  globalThis.fetch = async () => (sent++, Response.json({ memories: [] }));
  const refuse = (name: string) =>
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => { asked++; throw new DOMException("no", name); } },
    });
  const tapRecord = (appMode: "live" | "demo") =>
    drawn(MemoriesTab, {
      meId: "me", canChange: true, members: [ajji], displayLang: "kn-IN", seniorMode: false, appMode,
      memories: [{ id: "m", title: "Photo", memberId: "ajji", yearLabel: "", placeLabel: "", interviewPrompt: { "en-IN": "Who?" }, createdAt: "", sourceMode: "live" }],
      onMemoriesUpdated: () => said.push("SAVED"), onDeleteMemory: none, onError: (msg: string) => said.push(msg),
    } as unknown as Parameters<typeof MemoriesTab>[0])
      .find((e) => e.type === "button" && JSON.stringify(e.props.children).includes("Story"))!
      .props.onClick();
  try {
    refuse("NotAllowedError");
    await tapRecord("live");
    refuse("NotFoundError");
    await tapRecord("live");
    assert.equal(asked, 2);
    await tapRecord("demo"); // no key
  } finally {
    globalThis.fetch = before;
    Reflect.deleteProperty(navigator, "mediaDevices");
  }
  assert.deepEqual([asked, sent], [2, 0]);
  assert.match(said[0], /microphone is blocked.*Nothing was saved/);
  assert.match(said[1], /No microphone is working.*Nothing was saved/);
  assert.match(said[2], /can't be recorded/);
  assert.equal(said.length, 3);
});

test("a held key on Remove is one tap", () => {
  const button = drawn(RemoveButton, { onRemove: none, next: () => null }).find((e) => e.type === "button")!;
  const stopped = (repeat: boolean) => {
    let was = false;
    button.props.onKeyDown({ repeat, preventDefault: () => (was = true) });
    return was;
  };
  assert.deepEqual([stopped(false), stopped(true)], [false, true]);
});

test("a recording that is too big can be played and removed, and has no Send", () => {
  const notes = (meId: string, size: number) => {
    keepNote({ id: meId, meId, memberId: "ajji", audioBlob: new Blob([new Uint8Array(size)]), filename: "a.ogg", sourceLabel: "mic", durationSec: 1 });
    return html(GroupChatTab, {
      session: { ...session, memberId: meId }, members: [ajji], notes: [], displayLang: "en-IN", seniorMode: false,
      onMessageCreated: none, onDeleteNote: none, onRetryNote: none, onNotSent: none, onOpenDrop: none,
    });
  };
  assert.match(notes("small", 1), /Listen to your recording.*>Remove<.*>Send</);
  const big = notes("big", MAX_UPLOAD_BYTES + 1);
  assert.match(big, /15 MB.*Listen to your recording.*>Remove</);
  assert.doesNotMatch(big, />Send</);
});

test("nothing can be removed while it is being saved", () => {
  keepRecording("me", log("c1"), new Blob(["x"]));
  const box = boxOf("me", "c1")!;
  const show = () => html(Unsaved, { box, items: [{ id: "i", text: "Hello.", audio: null }], next: () => null });
  assert.match(show(), />Remove</);
  saveRecap("me", log("c1"), none);
  assert.match(show(), /Hello\./);
  assert.doesNotMatch(show(), />Remove</);
});

test("the same problem is a new one each time it is set, and not when the screen is only drawn again", () => {
  let seen: unknown[] = [];
  const Form = ({ sets }: { sets: (string | null)[] }) => {
    const [error, setError, tries] = useProblem();
    if (sets.length) setError(sets.shift()!); // React draws it again for each one
    seen = [error, tries];
    return null;
  };
  html(Form, { sets: ["Couldn't send.", "Couldn't send.", "Couldn't send."] });
  assert.deepEqual(seen, ["Couldn't send.", 3]);
  html(Form, { sets: ["Couldn't send.", null] });
  assert.deepEqual(seen, [null, 1]); // taking it away is no news

  // A new number has to draw a new Problem, because that is what says it
  for (const name of ["VoiceDropSheet", "GroupChatTab", "AfterCall", "FamilySheet", "TodayTab", "RadioTab"]) {
    const source = fs.readFileSync(path.join(__dirname, `${name}.tsx`), "utf8");
    assert.match(source, /tries\] = useProblem\(\)/, name);
    assert.match(source, /<Problem key=\{tries\}/, name);
  }
});

test("the open app asks before a recording is lost, never in front of a call, and forgets only what a sample's visitor left", async () => {
  const effects: (() => void | (() => void))[] = [];
  const real = React.useEffect;
  React.useEffect = (effect) => void effects.push(effect); // a server render leaves them out
  try {
    html(KaapiCallApp, {});
  } finally {
    React.useEffect = real;
  }
  let me = "first";
  let now = 100_000;
  const globals = {
    window: Object.assign(new EventTarget(), { location: { search: "", pathname: "/" }, fetch: none, setTimeout: (fn: () => void) => setTimeout(fn, 5), clearTimeout, setInterval, clearInterval }),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    EventSource: class { close() {} },
  };
  const before = globalThis.fetch;
  Object.assign(globalThis, globals, {
    fetch: async () => Response.json({ session: { ...session, memberId: me, kind: "sample" } }),
  });
  const clock = mock.method(performance, "now", () => now);
  const settled = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  const asks = () => !globals.window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  const tap = (href: string) => {
    const link = { closest: (what: string) => (what === 'a[href^="tel:"]' && href.startsWith("tel:") ? link : null) };
    globals.document.dispatchEvent(Object.defineProperty(new Event("click"), "target", { value: link }));
  };
  const cleanups = effects.map((effect) => effect());
  try {
    await settled();
    assert.equal(asks(), false);
    keepNote({ id: "r", meId: "first", memberId: "first", audioBlob: new Blob(["x"]), filename: "a.webm", sourceLabel: "mic", durationSec: 1 });
    assert.equal(asks(), true);
    tap("https://example.org");
    assert.equal(asks(), true);
    tap("tel:+447700900123");
    now += 500;
    assert.equal(asks(), false);
    now += 2500;
    assert.equal(asks(), true); // a real reload, 3 seconds later

    globals.window.dispatchEvent(new Event("focus"));
    await settled();
    assert.equal(waitingNotes("first").length, 1); // the same visitor
    me = "second";
    globals.window.dispatchEvent(new Event("focus"));
    await settled();
    assert.deepEqual([waitingNotes("second"), waitingNotes("first"), asks()], [[], [], false]); // their sample is closed for good

    const left = (id: string, meId: string) =>
      keepNote({ id, meId, memberId: meId, audioBlob: new Blob(["x"]), filename: "a.webm", sourceLabel: "mic", durationSec: 1 });
    left("r2", "second");
    left("r3", "me"); // of a real family, on the same phone
    const look = async (res: () => Response | Promise<Response>) => {
      globalThis.fetch = async () => res();
      globals.window.dispatchEvent(new Event("focus"));
      await settled();
      await new Promise((r) => setTimeout(r, 20)); // it looks twice before it believes that a link stopped
      await settled();
    };
    const refused = (more: object) => () => Response.json({ code: "no_session", error: "", ...more }, { status: 401 });
    for (const answer of [() => Promise.reject(new TypeError("Failed to fetch")), () => new Response("", { status: 502 }), () => Response.json({ code: "password" }, { status: 401 }), refused({})]) {
      await look(answer);
      assert.deepEqual([waitingNotes("second").length, waitingNotes("me").length], [1, 1]);
    }
    await look(refused({ ended: true }));
    assert.deepEqual([waitingNotes("second").length, waitingNotes("me").length], [0, 1]);
    // The real family opens on this page, and then one more sample
    for (const [memberId, kind] of [["me", "real"], ["third", "sample"]]) {
      await look(() => Response.json({ session: { ...session, memberId, kind } }));
      assert.equal(waitingNotes("me").length, 1, kind);
    }
  } finally {
    cleanups.forEach((undo) => undo?.());
    clock.mock.restore();
    globalThis.fetch = before;
    for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name);
  }
});

test("a recording that ends after the next sample visitor came is the first one's, and isn't sent", async () => {
  let recorder!: { ondataavailable(ev: { data: Blob }): void; onstop(): void; state: string };
  const microphone = Object.assign(new EventTarget(), { stop: none });
  let sent = 0;
  const before = globalThis.fetch;
  globalThis.fetch = async () => (sent++, Response.json({}));
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [microphone] }) } });
  Object.assign(globalThis, {
    document: { hidden: false },
    MediaRecorder: class {
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable = none;
      onstop = none;
      constructor() { recorder = this as never; }
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; } // and the last piece comes later
    },
  });
  const props = (memberId: string) => ({
    session: { ...session, memberId, kind: "sample" as const }, members: [{ ...ajji, id: memberId }], notes: [], displayLang: "en-IN" as const, seniorMode: false,
    onMessageCreated: none, onDeleteNote: none, onRetryNote: none, onNotSent: none, onOpenDrop: none,
  });
  const settled = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  try {
    drawn(GroupChatTab, props("early")).find((e) => e.props["aria-label"] === "Record a voice note")!.props.onClick();
    await settled();
    assert.equal(recorder.state, "recording");
    drawn(GroupChatTab, props("next")); // the page is theirs now
    microphone.dispatchEvent(new Event("ended"));
    assert.equal(recorder.state, "inactive");
    await settled();
    assert.deepEqual(waitingNotes("early"), []); // still waiting for the last piece
    recorder.ondataavailable({ data: new Blob(["hers"]) });
    recorder.onstop();
    await settled();
    assert.deepEqual([await waitingNotes("early")[0].audioBlob.text(), waitingNotes("next"), sent], ["hers", [], 0]);
    assert.doesNotMatch(html(GroupChatTab, props("next")), /Not sent yet/);
  } finally {
    globalThis.fetch = before;
    Reflect.deleteProperty(navigator, "mediaDevices");
    for (const name of ["document", "MediaRecorder"]) Reflect.deleteProperty(globalThis, name);
  }
});

test("everything pre-made says Sample, and an AI voice is never called somebody's own", () => {
  const note = { id: "n", memberId: "ajji", createdAt: "2026-12-25T10:00:00.000Z", durationSec: 0, language: "kn-IN", originalTranscript: "Words.", englishSummary: "", translations: {}, mood: "", urgency: "calm", sourceLabel: "mic", sourceMode: "demo", status: "ready" } as VoiceNote;
  const notes = (over: Partial<VoiceNote>) =>
    html(GroupChatTab, {
      session: { ...session, kind: "sample" }, members: [ajji], notes: [{ ...note, ...over }], displayLang: "kn-IN", seniorMode: false,
      onMessageCreated: none, onDeleteNote: none, onRetryNote: none, onNotSent: none, onOpenDrop: none,
    });
  assert.match(notes({}), />Sample<.*>AI voice</);
  assert.match(notes({ audioUrl: "/sample/ajji.wav" }), />Sample<.*>Sample recording, AI voice</);
  assert.doesNotMatch(notes({ sourceMode: "live", audioUrl: "/api/media/notes/a.webm" }), />Sample<|AI voice/);

  const people = (kind: "real" | "sample") =>
    html(FamilySheet, { session: { ...session, kind }, open: true, onClose: none, family: null, members: [ajji], onFamilyRenamed: none, onMembersChanged: none });
  assert.match(people("sample"), /Sample · /);
  assert.doesNotMatch(people("real"), /Sample/);

  const photos = html(MemoriesTab, {
    meId: "me", canChange: false, members: [ajji], displayLang: "en-IN", seniorMode: false, appMode: "live", onMemoriesUpdated: none, onDeleteMemory: none,
    memories: SEED_MEMORIES.map((m) => ({ ...m, createdAt: "" })),
  });
  assert.equal(photos.match(/>Sample photo, made by AI</g)?.length, SEED_MEMORIES.length);
});
