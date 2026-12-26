import assert from "node:assert/strict";
import { test } from "node:test";
import { MADE_UP_NOTES } from "./radar-notes.fixture";
import { callingFirst, decideRadar, splitSentences } from "./radar";
import type { NoteReading, RadarInput, RadarNote } from "./radar";

const NOW = new Date("2026-12-26T12:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const CALM: NoteReading = { worry: "none", wantsCall: false, quoteIndex: null };
const WORRY_NOW: NoteReading = { worry: "now", wantsCall: false, quoteIndex: 0 };
const WORRY_PAST: NoteReading = { worry: "past", wantsCall: false, quoteIndex: 0 };
const WANTS_CALL: NoteReading = { worry: "none", wantsCall: true, quoteIndex: 0 };

const member = (id: string, over: Partial<RadarInput["members"][number]> = {}) => ({
  id,
  everyDays: 7,
  addedAt: daysAgo(1),
  ...over,
});
const note = (memberId: string, reading: NoteReading | null, over: Partial<RadarNote> = {}): RadarNote => ({
  id: `note-${memberId}`,
  memberId,
  createdAt: daysAgo(0.5),
  status: "ready",
  transcript: `First from ${memberId}. Second.`,
  reading,
  ...over,
});
const spoke = (memberId: string, at: string) => ({ memberId, at, outcome: "spoke" as const });
const radar = (over: Partial<RadarInput>) =>
  decideRadar({ me: "me", now: NOW, members: [member("a")], notes: [], calls: [], followUps: [], ...over });
const order = (over: Partial<RadarInput>) => radar(over).map((c) => c.memberId);

test("order is worry, wants_call, follow_up, overdue, good", () => {
  const cards = radar({
    members: [
      member("good"),
      member("overdue", { addedAt: daysAgo(30) }),
      member("follow"),
      member("wants"),
      member("worry"),
    ],
    notes: [note("worry", WORRY_PAST), note("wants", WANTS_CALL), note("good", CALM)],
    followUps: [{ id: "f1", memberId: "follow", dueAt: daysAgo(0.1), done: false }],
  });
  assert.deepEqual(cards.map((c) => c.group), ["worry", "wants_call", "follow_up", "overdue", "good"]);
  assert.deepEqual(cards.map((c) => c.memberId), ["worry", "wants", "follow", "overdue", "good"]);
  assert.deepEqual(cards.map((c) => c.followUpId), [null, null, "f1", null, null]);
  assert.deepEqual(cards.map((c) => c.noteId), ["note-worry", "note-wants", null, null, null]);
});

test("worry now sorts above worry past, and only now sets callNow", () => {
  const cards = radar({
    members: [member("past"), member("now")],
    notes: [note("past", WORRY_PAST, { createdAt: daysAgo(3) }), note("now", WORRY_NOW)],
  });
  assert.deepEqual(cards.map((c) => [c.memberId, c.callNow]), [["now", true], ["past", false]]);
});

test("inside a group the longest wait comes first", () => {
  assert.deepEqual(
    order({
      members: [member("new"), member("old"), member("middle")],
      notes: [
        note("new", WORRY_NOW, { createdAt: daysAgo(0.1) }),
        note("old", WORRY_NOW, { createdAt: daysAgo(3) }),
        // The same instant as 1 day ago, written in another time zone
        note("middle", WORRY_NOW, { createdAt: "2026-12-25T17:30:00+05:30" }),
      ],
    }),
    ["old", "middle", "new"]
  );
});

test("a called card does not come back the next day", () => {
  const [card] = radar({
    notes: [note("a", WORRY_NOW, { createdAt: daysAgo(2) })],
    calls: [spoke("a", daysAgo(1))],
    followUps: [{ id: "f1", memberId: "a", dueAt: daysAgo(1.5), done: false }],
  });
  assert.equal(card.group, "good");
  assert.equal(card.callNow, false);
  assert.equal(card.quote, null);
  assert.equal(card.daysSinceCall, 1);
});

test("after a call, overdue returns once the chosen gap passes", () => {
  const after = (days: number) =>
    radar({ members: [member("a", { everyDays: 3, addedAt: daysAgo(99) })], calls: [spoke("a", daysAgo(days))] })[0];
  assert.equal(after(2.9).group, "good");
  assert.equal(after(3).group, "overdue");
  assert.equal(after(3).daysSinceCall, 3);
  assert.equal(after(3).waitingSince, daysAgo(3));
});

test("no_answer keeps the card", () => {
  const [card] = radar({
    members: [member("a", { addedAt: daysAgo(30) })],
    notes: [note("a", WORRY_NOW)],
    calls: [{ memberId: "a", at: daysAgo(0.1), outcome: "no_answer" }],
  });
  assert.equal(card.group, "worry");
  assert.equal(card.daysSinceCall, null);
});

test("a cheerful note after a worrying one keeps the worry on top", () => {
  const [card] = radar({
    notes: [
      note("a", CALM, { id: "cheerful", createdAt: daysAgo(0.1) }),
      note("a", WANTS_CALL, { id: "wants", createdAt: daysAgo(4) }),
      note("a", WORRY_PAST, { id: "past", createdAt: daysAgo(3) }),
      note("a", WORRY_NOW, { id: "now", createdAt: daysAgo(1), transcript: "Hello. My chest hurts.", reading: { ...WORRY_NOW, quoteIndex: 1 } }),
    ],
  });
  assert.equal(card.group, "worry");
  assert.equal(card.callNow, true);
  // The note, its words and its wait all come from the note that put them here
  assert.equal(card.noteId, "now");
  assert.equal(card.quote, "My chest hurts.");
  assert.equal(card.waitingSince, daysAgo(1));
});

test("an unread note is wants_call with unread true", () => {
  const [failed] = radar({ notes: [note("a", null, { status: "failed", transcript: "" })] });
  assert.deepEqual([failed.group, failed.unread, failed.quote], ["wants_call", true, null]);
  // Heard but not understood: same place, but the words can be read
  const [notUnderstood] = radar({ notes: [note("a", null)] });
  assert.deepEqual([notUnderstood.group, notUnderstood.unread], ["wants_call", false]);
});

test("a note being read is never all good, and doesn't push a worry down", () => {
  const listening = note("a", null, { id: "new", status: "processing", transcript: "", createdAt: daysAgo(0.1) });
  const [card] = radar({ notes: [listening] });
  assert.deepEqual([card.group, card.listening, card.unread, card.noteId], ["wants_call", true, false, "new"]);
  const [worry] = radar({ notes: [listening, note("a", WORRY_NOW)] });
  assert.deepEqual([worry.noteId, worry.listening], ["note-a", false]);
  assert.deepEqual(worry.more.map((m) => [m.noteId, m.listening]), [["new", true]]);
  // Tried again: it waits exactly where it waited when it couldn't be read
  const place = (status: RadarNote["status"]) =>
    order({
      members: [member("a"), member("b")],
      notes: [note("a", WANTS_CALL), note("b", null, { status, createdAt: daysAgo(2) })],
    });
  assert.deepEqual(place("processing"), ["b", "a"]);
  assert.deepEqual(place("processing"), place("failed"));
  assert.equal(radar({ notes: [listening], calls: [spoke("a", daysAgo(0))] })[0].group, "good");
});

test("every other uncleared note is on the card: worries now, then past, then unread, then the rest", () => {
  const at = (days: number, id: string, over: Partial<RadarNote> = {}) => ({ id, createdAt: daysAgo(days), ...over });
  const [card] = radar({
    notes: [
      note("a", WANTS_CALL, at(6, "wants")),
      note("a", null, at(5, "unread", { status: "failed", transcript: "" })),
      note("a", null, at(5.5, "listening", { status: "processing", transcript: "" })),
      note("a", WORRY_PAST, at(4, "past", { transcript: "I had a fever." })),
      note("a", CALM, at(3, "calm")),
      note("a", WORRY_NOW, at(1, "fell", { transcript: "I fell in the bathroom." })),
      note("a", WORRY_NOW, at(2, "chest", { transcript: "My chest hurts." })),
      note("a", WORRY_NOW, at(9, "cleared")),
    ],
    calls: [spoke("a", daysAgo(8))],
  });
  assert.deepEqual([card.noteId, card.quote, card.callNow], ["chest", "My chest hurts.", true]);
  assert.deepEqual(card.more.map((m) => m.noteId), ["fell", "past", "listening", "unread", "wants"]);
  assert.deepEqual(card.more.map((m) => m.quote), ["I fell in the bathroom.", "I had a fever.", null, null, "First from a."]);
  assert.deepEqual(card.more.map((m) => [m.group, m.callNow, m.unread]), [
    ["worry", true, false], ["worry", false, false], ["wants_call", false, false], ["wants_call", false, true], ["wants_call", false, false],
  ]);
});

test("an older past worry never hides a newer one happening now, and nobody else's note is on the card", () => {
  const [a, b] = radar({
    members: [member("a"), member("b")],
    notes: [
      note("a", WORRY_PAST, { id: "past", createdAt: daysAgo(5) }),
      note("a", WORRY_NOW, { id: "now", createdAt: daysAgo(1) }),
      note("b", WANTS_CALL),
    ],
  });
  assert.deepEqual([a.noteId, a.callNow, a.more.map((m) => m.noteId)], ["now", true, ["past"]]);
  assert.deepEqual([b.noteId, b.more], ["note-b", []]);
});

test("I never appear in my own Radar", () => {
  const members = [member("me"), member("a")];
  assert.deepEqual(order({ members, notes: [note("me", WORRY_NOW)] }), ["a"]);
  // Someone who isn't in the list still sees everybody
  assert.deepEqual(order({ me: "stranger", members }), ["me", "a"]);
});

test("notes, calls and follow-ups for people not in the family are ignored", () => {
  const cards = radar({
    notes: [note("ghost", WORRY_NOW)],
    calls: [spoke("ghost", daysAgo(0))],
    followUps: [{ id: "f1", memberId: "ghost", dueAt: daysAgo(1), done: false }],
  });
  assert.deepEqual(cards.map((c) => [c.memberId, c.group, c.daysSinceCall]), [["a", "good", null]]);
});

test("the quote is a sentence copied from the transcript, for every fixture", () => {
  for (const made of MADE_UP_NOTES) {
    const sentences = splitSentences(made.transcript);
    assert.ok(sentences.length > 0, made.id);
    // Every sentence the AI could pick
    for (const [quoteIndex, sentence] of sentences.entries()) {
      const reading = { worry: made.worry, wantsCall: made.kind === "call", quoteIndex };
      const [card] = radar({ notes: [note("a", reading, { transcript: made.transcript })] });
      assert.equal(card.group, made.group, made.id);
      assert.equal(card.callNow, made.worry === "now", made.id);
      assert.equal(card.quote, made.group === "good" ? null : sentence, made.id);
      assert.ok(made.transcript.includes(sentence), made.id);
    }
  }
});

test("a sentence number that isn't there keeps the card and shows no quote", () => {
  for (const quoteIndex of [null, 99, -1, 0.5]) {
    const [card] = radar({ notes: [note("a", { ...WORRY_NOW, quoteIndex })] });
    assert.deepEqual([card.group, card.quote], ["worry", null]);
  }
  const [empty] = radar({ notes: [note("a", WORRY_NOW, { transcript: "" })] });
  assert.deepEqual([empty.group, empty.quote], ["worry", null]);
});

test("someone never called counts from the day they were added", () => {
  const added = (days: number) => radar({ members: [member("a", { addedAt: daysAgo(days) })] })[0];
  assert.equal(added(6.9).group, "good");
  assert.equal(added(7).group, "overdue");
  assert.equal(added(7).daysSinceCall, null);
  assert.equal(added(7).waitingSince, daysAgo(7));
});

test("a call at the same moment as a note does not clear it", () => {
  const at = daysAgo(1);
  assert.equal(radar({ notes: [note("a", WORRY_NOW, { createdAt: at })], calls: [spoke("a", at)] })[0].group, "worry");
});

test("a follow-up shows when due, until it is done or they spoke after it", () => {
  const group = (dueAt: string, done = false, calls: RadarInput["calls"] = []) =>
    radar({ followUps: [{ id: "f1", memberId: "a", dueAt, done }], calls })[0].group;
  assert.equal(group(daysAgo(0)), "follow_up");
  assert.equal(group(daysAgo(-0.1)), "good");
  assert.equal(group(daysAgo(1), true), "good");
  assert.equal(group(daysAgo(1), false, [spoke("a", daysAgo(2))]), "follow_up");
  assert.equal(group(daysAgo(1), false, [spoke("a", daysAgo(0.5))]), "good");
});

test("a date we can't read never hides anyone", () => {
  for (const bad of ["", "yesterday", "2026-12-25T10:00:00", "12-26-2026"]) {
    const m = member("a");
    const [worry] = radar({ notes: [note("a", WORRY_NOW, { createdAt: bad })], calls: [spoke("a", daysAgo(0))] });
    // We can't tell how long they waited, so assume the longest: since they were added
    assert.deepEqual([worry.group, worry.waitingSince], ["worry", m.addedAt]);
    // Nor can we show that this call came after the note
    assert.equal(radar({ notes: [note("a", WORRY_NOW)], calls: [spoke("a", bad)] })[0].group, "worry");
    const [overdue] = radar({ members: [member("a", { addedAt: bad })] });
    assert.deepEqual([overdue.group, overdue.waitingSince], ["overdue", NOW.toISOString()]);
    assert.equal(radar({ followUps: [{ id: "f", memberId: "a", dueAt: bad, done: false }] })[0].group, "follow_up");
  }
});

test("a call dated in the future clears nothing", () => {
  assert.equal(radar({ notes: [note("a", WORRY_NOW)], calls: [spoke("a", daysAgo(-5))] })[0].group, "worry");
});

test("sentences split in every script, and are never rewritten", () => {
  const cases: [string, string[]][] = [
    ["कल दर्द था। अब ठीक हूँ॥ तुम कैसे हो?", ["कल दर्द था।", "अब ठीक हूँ॥", "तुम कैसे हो?"]],
    ["ಎದೆ ನೋವಿತ್ತು.ಈಗ ಪರವಾಗಿಲ್ಲ", ["ಎದೆ ನೋವಿತ್ತು.", "ಈಗ ಪರವಾಗಿಲ್ಲ"]],
    // An English word after the full stop, as speech to text writes mixed speech
    ["నొప్పి ఉంది. tablet వేసుకున్నా. BP 160.5 ఉంది", ["నొప్పి ఉంది.", "tablet వేసుకున్నా.", "BP 160.5 ఉంది"]],
    ["வலி இருக்கு!\nசரியாயிடும்\r\n\r\n  நீ எப்படி இருக்க?  ", ["வலி இருக்கு!", "சரியாயிடும்", "நீ எப்படி இருக்க?"]],
    ["I woke at 5.30 a.m. today. All well", ["I woke at 5.30 a.m. today.", "All well"]],
    ["no punctuation at all here", ["no punctuation at all here"]],
    ["  \n ... 😭 ", []],
    ["", []],
  ];
  for (const [text, expected] of cases) assert.deepEqual(splitSentences(text), expected);
});

test("the person being called goes first, but never above a worry or a note nobody has read", () => {
  const card = (memberId: string, reading: NoteReading | null | undefined, status: RadarNote["status"] = "ready") =>
    radar({ members: [member(memberId)], notes: reading === undefined ? [] : [note(memberId, reading, { status })] })[0];
  const [now, past, wants, good, thatha] = [card("now", WORRY_NOW), card("past", WORRY_PAST), card("wants", WANTS_CALL), card("good", undefined), card("thatha", undefined)];
  const [failed, listening, unjudged] = [card("failed", null, "failed"), card("listening", null, "processing"), card("unjudged", null)];
  const ids = (cards: typeof now[], who: string | null = "thatha") => callingFirst(cards, who).map((c) => c.memberId).join(" ");

  assert.equal(ids([wants, good, thatha]), "thatha wants good");
  assert.equal(ids([now, past, wants, thatha, good]), "now past thatha wants good");
  for (const unread of [failed, listening, unjudged]) {
    assert.equal(ids([wants, unread, good, thatha]), `wants ${unread.memberId} thatha good`); // the rest keep their places
  }
  // A worry or an unread note of their own doesn't take them past somebody else's
  assert.equal(ids([now, past, wants], "past"), "now past wants");
  assert.equal(ids([wants, failed], "failed"), "failed wants");
  // An unread note behind one that was read counts too
  const both = { ...wants, more: [{ ...failed, noteId: "n" }] };
  assert.equal(ids([both, thatha]), "wants thatha");
  // Nobody, or somebody who isn't here
  assert.equal(ids([wants, thatha], null), "wants thatha");
  assert.equal(ids([wants, thatha], "gone"), "wants thatha");
});

test("the made-up notes cover what we need", () => {
  const count = (kind: string) => MADE_UP_NOTES.filter((n) => n.kind === kind).length;
  assert.equal(MADE_UP_NOTES.length, 20);
  assert.ok(count("now") >= 4 && count("past") >= 4 && count("joke") >= 3 && count("call") >= 3 && count("ordinary") >= 6);
  assert.deepEqual([...new Set(MADE_UP_NOTES.map((n) => n.language))].sort(), ["en-IN", "hi-IN", "kn-IN", "ta-IN", "te-IN"]);
});
