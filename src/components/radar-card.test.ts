import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RadarCard as Card } from "@/lib/radar";
import type { FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";
import { RadarCard } from "./RadarCard";

const KANNADA = "ನನಗೆ ಎದೆ ನೋವು ಇದೆ.";
const card = (over: Partial<Card> = {}): Card => ({
  memberId: "ajji", group: "worry", callNow: true, unread: false, noteId: "n", quote: KANNADA,
  followUpId: null, daysSinceCall: 3, waitingSince: "2026-12-25T10:00:00.000Z", ...over,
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
function show(props: { card?: Card; member?: FamilyMember; note?: VoiceNote; isSample?: boolean; displayLang?: SupportedLang } = {}) {
  const html = renderToStaticMarkup(
    createElement(RadarCard, {
      card: card(), member: member(), note: note(), isSample: false, displayLang: "en-IN" as const, seniorMode: false,
      onLog: async () => {}, onRetryNote: none, onEditFamily: none, ...props,
    })
  );
  return { html, text: html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ") };
}

test("a worry now: her words, the labelled translation, where it came from, and Call now with her country's number", () => {
  const { html, text } = show();
  for (const words of [`“${KANNADA}”`, "In English My chest hurts.", "From Ajji's voice note in Kannada, Fri 25 Dec", "Listen to Ajji",
    "Call now: Ajji", "United Kingdom's emergency number: 999", "This app can miss things."]) {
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
