import assert from "node:assert/strict";
import { test } from "node:test";
import { answerFrom, familyLines, isEnglish, type AskState } from "./ask";

const NOW = new Date("2026-12-26T10:00:00Z");
const person = (id: string, name: string, extra = {}) =>
  ({ id, name, relation: "", city: "", phone: "+44 7700 900999", lastCalledDaysAgo: 0, neverCalled: true, ...extra });
const note = (i: number, extra = {}) =>
  ({ id: `n${i}`, memberId: "a", createdAt: new Date(Date.UTC(2026, 10, 1, i)).toISOString(), status: "ready", language: "kn-IN",
    originalTranscript: `ಮಾತು ${i}`, englishSummary: "", translations: { "en-IN": `words ${i}` }, ...extra });
const empty = { members: [person("a", "Ajji")], notes: [], radar: [], callLogs: [], reminders: [], memories: [] };
const lines = (state: object) => familyLines({ ...empty, ...state } as unknown as AskState, "me", NOW);

test("the newest 40 ready notes, each capped, quoted as they were said", () => {
  const notes = [note(99, { status: "failed" }), ...Array.from({ length: 45 }, (_, i) => note(45 - i, { translations: { "en-IN": "x".repeat(900) } }))];
  const got = lines({ notes }).filter((l) => l.type === "note");
  assert.equal(got.length, 40);
  assert.deepEqual([got[0].id, got[0].noteId, got[0].quote, got[0].language], ["n45", "n45", "ಮಾತು 45", "kn-IN"]);
  assert.ok(got[0].text.includes("x".repeat(400)) && !got[0].text.includes("x".repeat(401)));
});

test("people carry no phone number and no made-up details", () => {
  const [ajji] = lines({});
  assert.equal(ajji.text, "Ajji. No call with them has been logged yet.");
  const text = lines({ members: [person("a", "Ajji", { relation: "Grandmother", city: "Mysuru", neverCalled: false, lastCalledDaysAgo: 3 })] })[0].text;
  assert.equal(text, "Ajji (Grandmother), lives in Mysuru. Last spoken to 3 days ago.");
});

test("recaps, pending reminders and memories are capped, and Radar keeps only who needs a call", () => {
  const many = (n: number, make: (i: number) => object) => Array.from({ length: n }, (_, i) => make(i));
  const got = lines({
    radar: [{ memberId: "a", group: "good", noteId: null, quote: null }, { memberId: "a", group: "worry", noteId: "n1", quote: "My knee hurts." }],
    notes: [note(1)],
    callLogs: many(20, (i) => ({ memberId: "a", recaps: [{ id: `r${i}`, text: `recap ${i}`, status: "ready", createdAt: note(i).createdAt }] })),
    reminders: [{ id: "done", memberId: "a", title: "Old", status: "done", dueAt: NOW.toISOString() },
      ...many(20, (i) => ({ id: `m${i}`, memberId: "a", title: `Call ${i}`, status: "pending", dueAt: NOW.toISOString() }))],
    memories: many(25, (i) => ({ id: `p${i}`, memberId: "a", title: `Photo ${i}`, yearLabel: "", placeLabel: "", createdAt: NOW.toISOString(),
      storyTranscript: "A story", extractedText: "Made up", docAiStatus: "demo" })),
  });
  const of = (type: string) => got.filter((l) => l.type === type);
  assert.deepEqual([of("radar").length, of("recap").length, of("reminder").length, of("memory").length], [1, 15, 15, 20]);
  assert.equal(of("recap")[0].id, "r19");
  assert.deepEqual([of("radar")[0].quote, of("radar")[0].noteId], ["My knee hurts.", "n1"]);
  assert.equal(of("memory")[0].quote, "Photo 0: A story");
  assert.ok(!of("memory")[0].text.includes("Made up"));
});

test("sources come from our lines, and no valid number means not found", () => {
  const ours = lines({ notes: [note(1), note(2), note(3), note(4)] });
  const got = answerFrom({ answer: " Yes. ", used: [99, 2, 2, 1.5, "3", 3, 4, 5], sources: [{ quote: "invented" }] }, ours)!;
  assert.equal(got.answer, "Yes.");
  assert.deepEqual(got.sources.map((s) => s.quote), ["ಮಾತು 1", "ಮಾತು 2", "ಮಾತು 3"]);
  assert.ok(!("text" in got.sources[0]));
  for (const bad of [null, {}, { answer: "Yes", used: [] }, { answer: "Yes", used: [99] }, { answer: "", used: [1] }, { answer: "Yes", used: "1" }]) {
    assert.equal(answerFrom(bad, ours), null);
  }
});

test("an English answer is noticed, also with a name in another script", () => {
  assert.ok(isEnglish("ಅಜ್ಜಿ said that she is fine today."));
  assert.ok(!isEnglish("Ajji ಅವರು ಚೆನ್ನಾಗಿದ್ದೇನೆ ಎಂದು ಹೇಳಿದರು."));
});
