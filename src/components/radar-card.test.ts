import assert from "node:assert/strict";
import { MemberAvatar } from "./MemberAvatar";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { COUNTRIES } from "@/lib/countries";
import { boxOf, keepRecording, writeWords } from "@/lib/recap-box";
import type { RadarCard as Card } from "@/lib/radar";
import type { CallLogEntry, CallReminder, FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";
import { AfterCall } from "./AfterCall";
import { RadarCard, recapSource } from "./RadarCard";
import { StartForm } from "./StartForm";
import { TodayTab } from "./TodayTab";

const KANNADA = "ನನಗೆ ಎದೆ ನೋವು ಇದೆ.";
const card = (over: Partial<Card> = {}): Card => ({
  memberId: "ajji", group: "worry", callNow: true, unread: false, noteId: "n", quote: KANNADA,
  followUpId: null, daysSinceCall: 3, waitingSince: "2026-12-25T10:00:00.000Z", listening: false, more: [], ...over,
});
const member = (over: Partial<FamilyMember> = {}): FamilyMember => ({
  id: "ajji", name: "Ajji Rao", relation: "Grandmother", city: "Leeds", phone: "+447700900123", preferredLang: "kn-IN",
  avatarInitials: "AR", accentColor: "#000", lastCalledDaysAgo: 3, targetEveryDays: 4, bio: "", country: "GB", ...over,
});
const note = (over: Partial<VoiceNote> = {}): VoiceNote => ({
  id: "n", memberId: "ajji", createdAt: "2026-12-25T10:00:00.000Z", durationSec: 5, language: "kn-IN",
  originalTranscript: `ಮಳೆ ಬಂತು. ${KANNADA}`, englishSummary: "AI SUMMARY", mood: "worried", urgency: "today", sourceLabel: "mic",
  translations: { "en-IN": "It rained. My chest hurts." }, quoteTranslations: { "en-IN": "My chest hurts." },
  audioUrl: "/api/media/notes/a.webm", sourceMode: "live", status: "ready", ...over,
});
const none = () => {};
function show({ note: only, notes, ...props }: { card?: Card; member?: FamilyMember; note?: VoiceNote; notes?: VoiceNote[]; followUp?: CallReminder; followUpFrom?: string; isSample?: boolean; asking?: boolean; paused?: boolean; displayLang?: SupportedLang } = {}) {
  const html = renderToStaticMarkup(
    createElement(RadarCard, {
      card: card(), member: member(), notes: notes ?? [only ?? note()], isSample: false, displayLang: "en-IN" as const, seniorMode: false,
      asking: false, inView: false, paused: false, onCall: none, onSkip: none, onLog: async () => {}, onRetryNote: none, onEditFamily: none, ...props,
    })
  );
  return { html, text: html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ") };
}

test("a worry now: her words, the labelled translation, where it came from, and Call now with her country's number", () => {
  const { html, text } = show();
  for (const words of [`“${KANNADA}”`, "In English My chest hurts.", "From Ajji's voice note in Kannada, Fri 25 Dec", "Listen to Ajji",
    "Call now: Ajji", "Emergency number (United Kingdom): 999", "This app can miss things."]) {
    assert.ok(text.includes(words), `${words} is missing from: ${text}`);
  }
  assert.ok(html.includes('href="tel:+447700900123"'));
  assert.doesNotMatch(text, /AI SUMMARY|ambulance/i);
});

test("no emergency number: none is shown, whatever the country", () => {
  for (const country of ["CA", "", "XX"]) assert.doesNotMatch(show({ member: member({ country }) }).text, /emergency/);
});

test("Call now and the emergency number appear only for a worry now", () => {
  const past = show({ card: card({ callNow: false }) }).text;
  assert.match(past, /Call Ajji/);
  assert.match(past, /This app can miss things/);
  assert.doesNotMatch(past, /Call now|emergency/);
  const wants = show({ card: card({ group: "wants_call", callNow: false }) }).text;
  assert.doesNotMatch(wants, /Call now|emergency|miss things/);
});

test("only a real person with a whole number opens the dialler", () => {
  assert.ok(!show({ isSample: true }).html.includes("tel:"));
  assert.match(show({ isSample: true }).text, /Sample/);
  const local = show({ member: member({ phone: "98450 11220", country: "" }) });
  assert.ok(!local.html.includes("tel:"));
  assert.match(local.text, /number isn't complete/);
  const missing = show({ member: member({ phone: "" }) });
  assert.ok(!missing.html.includes("tel:"));
  assert.match(missing.text, /no phone number for Ajji yet.*Add number/);
});

test("a failed translation is never replaced by the original", () => {
  const { text } = show({ note: note({ translations: { "kn-IN": KANNADA }, quoteTranslations: {} }) });
  assert.match(text, /We couldn't translate this/);
  assert.equal(text.split(KANNADA).length, 2);
  assert.match(show({ note: note({ quoteTranslations: {} }) }).text, /The whole note in English It rained/);
  assert.match(show({ displayLang: "ta-IN" }).text, /In English My chest hurts/); // no Tamil saved
  assert.doesNotMatch(show({ displayLang: "kn-IN" }).text, /In English|translate/); // they can read it
});

test("no quote: it says so, and offers the recording or the whole note", () => {
  const heard = show({ card: card({ group: "wants_call", callNow: false, quote: null }) }).text;
  assert.match(heard, /couldn't pick out one sentence. Please listen/);
  assert.match(heard, /Listen to Ajji/);
  const typed = show({ card: card({ group: "wants_call", callNow: false, quote: null }), note: note({ audioUrl: undefined }) }).text;
  assert.match(typed, /Here is the whole note/);
  assert.ok(typed.includes(KANNADA));
  const unread = show({ card: card({ group: "wants_call", callNow: false, quote: null, unread: true }), note: note({ status: "failed", originalTranscript: "" }) }).text;
  assert.match(unread, /We couldn't read Ajji's note. Please listen to it/);
  assert.match(unread, /Try again/);
});

test("less than 24 hours is never called today", () => {
  const { text } = show({ card: card({ group: "good", callNow: false, noteId: null, quote: null, daysSinceCall: 0 }), note: undefined });
  assert.match(text, /Last call: less than a day ago/);
  assert.doesNotMatch(text, /today/i);
  assert.match(show({ card: card({ daysSinceCall: null }) }).text, /No call saved yet/);
});

test("another worry is on the card with its own words and recording, and the count is above Call", () => {
  const more = [
    { noteId: "fell", group: "worry", callNow: true, unread: false, listening: false, quote: "I fell in the bathroom." },
    { noteId: "past", group: "worry", callNow: false, unread: false, listening: false, quote: "I had a fever." },
    { noteId: "bad", group: "wants_call", callNow: false, unread: true, listening: false, quote: null },
    { noteId: "unsure", group: "wants_call", callNow: false, unread: false, listening: false, quote: null },
    { noteId: "w1", group: "wants_call", callNow: false, unread: false, listening: false, quote: "Call me." },
    { noteId: "w2", group: "wants_call", callNow: false, unread: false, listening: false, quote: "Ring me." },
  ] satisfies Card["more"];
  const said = (id: string, text: string) => note({ id, language: "en-IN", originalTranscript: text, translations: {}, quoteTranslations: {}, audioUrl: `/api/media/notes/${id}.webm` });
  const { html, text } = show({
    card: card({ more }),
    notes: [note(), said("fell", "I fell in the bathroom."), said("past", "I had a fever."), note({ id: "bad", status: "failed", originalTranscript: "" }), said("unsure", "The lamp is odd."), said("w1", "Call me."), said("w2", "Ring me.")],
  });
  assert.match(text, /3 worries, 1 note we couldn't read, 3 other notes since the last call. More below.*Call now: Ajji.*I fell in the bathroom.*I had a fever.*couldn't read.*The lamp is odd/);
  assert.equal(html.split("Listen to Ajji").length - 1, 5); // the first note, and four more
  assert.match(text, /2 more notes sound like Ajji would like a call/);
  assert.doesNotMatch(text, /Ring me/);
  assert.doesNotMatch(show().text, /since the last call|below/); // one note needs no count
  const plain = show({ card: card({ group: "wants_call", callNow: false, more: [more[4]] }) }).text;
  assert.match(plain, / 2 notes since the last call. More below/); // counting the one at the top, so not "other"
});

test("a note being read says so, keeps its recording, and is never all good", () => {
  const { text } = show({
    card: card({ group: "wants_call", callNow: false, quote: null, listening: true }),
    note: note({ status: "processing", originalTranscript: "" }),
  });
  assert.match(text, /Listening to Ajji's new note/);
  assert.match(text, /Listen to Ajji/);
  assert.doesNotMatch(text, /All good|Try again|couldn't/);
});

test("a follow-up says whose recap it is from", () => {
  const { text } = show({
    card: card({ group: "follow_up", callNow: false, noteId: null, quote: null, followUpId: "r" }),
    followUp: { id: "r", title: 'Ask about: "the doctor"' } as CallReminder, followUpFrom: "from Ravi's recap", notes: [],
  });
  assert.match(text, /Ask about: "the doctor" From Ravi's recap/i);
  const reminder = { source: "recap", callerId: "ravi" } as CallReminder;
  const family = [member({ id: "ravi", name: "Ravi K" })];
  assert.equal(recapSource(reminder, "ravi", family), "from your recap");
  assert.equal(recapSource(reminder, "asha", family), "from Ravi's recap");
  assert.equal(recapSource({ ...reminder, callerId: "" }, "asha", family), "from a call recap");
  assert.equal(recapSource(reminder, "asha", []), "from a call recap");
  assert.equal(recapSource({ ...reminder, source: "manual" }, "asha", family), undefined);
});

test("after Call, the next step takes its place, with the emergency number and a way to call again", () => {
  const { html, text } = show({ asking: true });
  assert.match(text, /This app can miss things\. Emergency number \(United Kingdom\): 999 How did it go\? We spoke No answer Call again Skip/);
  assert.doesNotMatch(text, /Call now: Ajji/);
  assert.equal(html.split("tel:").length, 2);
  assert.match(show({ asking: true, isSample: true }).text, /nothing is dialled.*We spoke No answer Skip/);
  assert.ok(!show({ asking: true, isSample: true }).html.includes("tel:"));
  assert.match(show({ asking: true, member: member({ phone: "" }) }).text, /We spoke No answer Skip/);
});

test("Call is marked as off for the moment after somebody else came to the top", () => {
  assert.match(show({ paused: true }).html, /aria-disabled="true"/);
  assert.doesNotMatch(show().html, /aria-disabled="true"/);
});

test("the emergency line reads right for every country", () => {
  for (const { code, name, emergency } of COUNTRIES) {
    const { text } = show({ member: member({ country: code, phone: "" }) });
    assert.equal(text.includes(`Emergency number (${name}): ${emergency}`), emergency !== null, name);
  }
});

test("the recap form shows what isn't saved, also when it is opened again", () => {
  const call: CallLogEntry = { id: "c", memberId: "ajji", callerId: "me", outcome: "spoke", calledAt: "2026-12-25T10:00:00.000Z", recaps: [] };
  const recap = { id: "r", text: "Hello.", createdAt: "", triedAt: "", status: "ready" as const };
  const open = (recaps: CallLogEntry["recaps"], meId = "me") =>
    renderToStaticMarkup(createElement(AfterCall, { meId, kind: "real", call: { ...call, recaps }, member: member(), onData: none, onClose: none, onSay: none }));
  assert.match(open([]), /<textarea/);
  assert.doesNotMatch(open([recap]), /<textarea/);
  writeWords("me", call, "And more.");
  assert.match(open([recap]), /<textarea[^>]*>And more\./);
  assert.doesNotMatch(open([recap], "ravi"), /And more/);
  keepRecording("me", call, new Blob(["x"]));
  assert.match(open([recap]), /Recording ready.*Remove/);
});

test("someone removed: nothing is said to be unsaved when nothing is", () => {
  const call: CallLogEntry = { id: "done", memberId: "ajji", callerId: "me", outcome: "spoke", calledAt: "2026-12-25T10:00:00.000Z", recaps: [] };
  const html = renderToStaticMarkup(createElement(AfterCall, { meId: "me", kind: "real", call, onData: none, onClose: none, onSay: none }));
  assert.match(html, /This person was removed from your family\./);
  assert.doesNotMatch(html, /can&#x27;t be saved/);
});

test("a refused recap says why, never that the call is saved, and its recordings can be heard", () => {
  const call: CallLogEntry = { id: "gone", memberId: "ajji", callerId: "me", outcome: "spoke", calledAt: "2026-12-25T10:00:00.000Z", recaps: [] };
  const open = (who?: FamilyMember) =>
    renderToStaticMarkup(createElement(AfterCall, { meId: "me", kind: "real", call, member: who, onData: none, onClose: none, onSay: none }));
  keepRecording("me", call, new Blob(["one"]));
  keepRecording("me", call, new Blob(["two"]));
  writeWords("me", call, "She is well.");
  assert.match(open(member()), /Saved: you spoke with Ajji/);
  assert.equal(open(member()).split("Listen to your recording").length, 3);

  boxOf("me", "gone")!.refused = "no_call";
  assert.match(open(member()), /Your call with Ajji was undone.*>Save</);
  assert.doesNotMatch(open(member()), /Saved:|Undo</);

  // Removed, whether the page knows it from the family or only from the server's answer
  const answered = () => ((boxOf("me", "gone")!.refused = "no_member"), open(member()));
  for (const html of [open(), answered()]) {
    assert.match(html, /can&#x27;t be saved, because they were removed from your family/);
    assert.match(html, /She is well\./);
    assert.equal(html.split("Listen to your recording").length, 3);
    assert.doesNotMatch(html, /Saved:|Someone|Undo<|Try again|>Save<|<textarea/);
  }
});

function today(members: FamilyMember[], radar: Card[]) {
  return renderToStaticMarkup(
    createElement(TodayTab, {
      session: { memberId: "me", kind: "family", features: {} } as never, members, radar, notes: [], callLogs: [], reminders: [], stats: null,
      displayLang: "en-IN", seniorMode: false, onOpenDrop: none, onOpenFamily: none, onData: none, onDeleteNote: none, onRetryNote: none,
      onRemindersChanged: none, onSay: none,
    })
  );
}

test("Recent calls plays what isn't saved, and never says You and Someone", () => {
  assert.match(today([member()], []), /You and.*Ajji.*isn&#x27;t saved yet.*Listen to your recording/);
  const removed = today([], []);
  assert.match(removed, /removed from your family.*>Remove</);
  assert.match(removed, /removed from your family.*Listen to your recording/);
  assert.doesNotMatch(removed, /Someone|You and/);
});

test("a new worry goes above the person I'm calling, who keeps the question for 2 hours", () => {
  const thatha = member({ id: "thatha", name: "Thatha" });
  const cards = [card(), card({ memberId: "ravi", group: "wants_call", callNow: false }), card({ memberId: "thatha", group: "good", callNow: false, noteId: null, quote: null })];
  const people = [member(), member({ id: "ravi", name: "Ravi" }), thatha];
  const names = (html: string) => [...html.matchAll(/<article aria-label="(\w+)/g)].map((m) => m[1]);
  const asked = (hours: number) => {
    const saved = JSON.stringify({ meId: "me", memberId: "thatha", at: Date.now() - hours * 3600_000 });
    Object.assign(globalThis, { sessionStorage: { getItem: () => saved } });
    return today(people, cards);
  };
  try {
    assert.deepEqual(names(asked(1.9)), ["Ajji", "Thatha", "Ravi"]);
    assert.match(asked(1.9), /Call now: Ajji.*How did it go\?.*We spoke.*Call Ravi/);
    assert.deepEqual(names(asked(2.1)), ["Ajji", "Ravi", "Thatha"]);
    assert.doesNotMatch(asked(2.1), /How did it go/);
  } finally {
    Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("a judge's own copy of the sample has its portraits, and a real person never gets one", () => {
  const html = (id: string) => renderToStaticMarkup(createElement(MemberAvatar, { member: { id, avatarInitials: "AJ", accentColor: "#C2522D" } }));
  assert.match(html("ajji"), /avatar-ajji\.jpg/);
  assert.match(html("sample-3f0c9a52-0b1e-4c55-9d1e-2f6a7b8c9d0e-ajji"), /avatar-ajji\.jpg/);
  assert.doesNotMatch(html("3f0c9a52-0b1e-4c55-9d1e-2f6a7b8c9d0e"), /<img/);
});

test("the setup screen says where recordings go, before a family or a sample is opened", () => {
  for (const mayStart of [true, false]) {
    const html = renderToStaticMarkup(createElement(StartForm, { signedIn: false, sampleFirst: !mayStart, mayStart, openedAs: null, sampleOver: false }));
    assert.match(html, /is sent to Sarvam AI/);
  }
});
