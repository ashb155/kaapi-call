import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { keepNote } from "@/lib/note-box";
import { boxOf, keepRecording, saveRecap } from "@/lib/recap-box";
import { next } from "@/lib/say";
import { MAX_UPLOAD_BYTES, type CallLogEntry, type FamilyMember } from "@/lib/types";
import { Unsaved } from "./AfterCall";
import { GroupChatTab } from "./GroupChatTab";
import { KaapiCallApp } from "./KaapiCallApp";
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

test("the app opens on Radar", () => {
  const lit = [...html(KaapiCallApp, {}).matchAll(/<button[^>]*class="([^"]*)"[^>]*>(?:(?!<\/button>).)*>(Radar|Notes)<\/span><\/button>/g)];
  assert.deepEqual(lit.map(([, look, name]) => [name, look.includes("text-[#C2522D]")]), [["Radar", true], ["Notes", false]]);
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

test("the same problem again isn't read aloud twice while it is on screen. The same news is.", () => {
  const shown = next({ text: "", n: 0 }, "Couldn't send.", true);
  assert.deepEqual(next(shown, "Couldn't send.", true), shown);
  assert.notEqual(next(shown, "Couldn't save.", true).n, shown.n);
  assert.notEqual(next({ ...shown, text: "" }, "Couldn't send.", true).n, shown.n); // it had gone
  assert.notEqual(next(shown, "Couldn't send.").n, shown.n);
});
