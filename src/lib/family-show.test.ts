import assert from "node:assert/strict";
import { test } from "node:test";
import { appendVisitorNotesToShow, stillWhole, familyShow, SHOW_TEXT } from "./family-show";
import { LANGUAGE_LIST } from "./languages";
import type { FamilyMember, VoiceNote } from "./types";

const NOW = new Date("2026-12-27T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const member = (id: string) => ({ id, name: `name-${id}` }) as FamilyMember;
const family = ["a", "b", "c", "d"].map(member);
const note = (id: string, memberId: string, days: number, more: Partial<VoiceNote> = {}): VoiceNote => ({
  id,
  memberId,
  createdAt: ago(days),
  durationSec: 12,
  language: "kn-IN",
  originalTranscript: ` words of ${id} `,
  englishSummary: `summary of ${id}`,
  translations: { "en-IN": `english ${id}`, "hi-IN": `hindi ${id}` },
  mood: "",
  urgency: "soon",
  sourceLabel: "mic",
  audioUrl: `/api/media/notes/${id}.webm`,
  sourceMode: "live",
  status: "ready",
  ...more,
});
const show = (notes: VoiceNote[], lang: VoiceNote["language"] = "hi-IN", members = family) =>
  familyShow(notes, members, lang, NOW);
const played = (notes: VoiceNote[]) => show(notes)?.segments.filter((s) => s.recording).map((s) => s.audioUrl!.slice(17, -5));

test("only the last 7 days, and a phone clock that is behind loses nothing", () => {
  assert.deepEqual(played([note("edge", "a", 7), note("old", "b", 7.001), note("next", "c", -0.01), note("odd", "d", -2)]), ["edge", "next"]);
});

test("a show goes on when a note comes in, and not when one of its notes or people is gone", () => {
  const [one, two] = [note("one", "a", 2), note("two", "b", 1)];
  const now = show([one, two])!;
  assert.ok(stillWhole(now, now.language, [note("new", "c", 0), two, one], family));
  assert.ok(!stillWhole(now, now.language, [two], family));
  assert.ok(!stillWhole(now, now.language, [one, two], family.filter((m) => m.id !== "b")));
  assert.ok(!stillWhole(now, "ta-IN", [one, two], family));
});

test("one per person first, then the next newest, played oldest first, 3 at most", () => {
  const talkative = [note("a1", "a", 0.1), note("a2", "a", 0.2), note("a3", "a", 0.3), note("b1", "b", 5)];
  assert.deepEqual(played(talkative), ["b1", "a2", "a1"]);
  const many = [note("a1", "a", 1), note("b1", "b", 2), note("c1", "c", 3), note("d1", "d", 4), note("a2", "a", 1.5)];
  assert.deepEqual(played(many), ["c1", "b1", "a1"]);
});

test("a removed person, a typed note, an unread note and a made-up one are left out, and no notes is no show", () => {
  const left = [
    note("gone", "z", 1),
    note("typed", "a", 1, { audioUrl: undefined }),
    note("reading", "b", 1, { status: "processing" }),
    note("sample", "c", 1, { sourceMode: "demo" }),
  ];
  assert.equal(show(left), null);
  assert.equal(show([]), null);
});

test("the recording, then the translation word for word", () => {
  const segments = show([note("a1", "a", 1)])!.segments;
  assert.deepEqual(segments.map((s) => s.role), ["host", "host", "update", "update", "outro"]);
  const [, next, rec, tr] = segments;
  assert.equal(next.text, "अब, name-a।");
  assert.deepEqual([rec.text, rec.audioUrl, rec.durationHintSec, rec.memberId], [" words of a1 ", "/api/media/notes/a1.webm", 12, "a"]);
  assert.deepEqual([tr.text, tr.translation, tr.audioUrl, tr.language], ["hindi a1", true, undefined, "hi-IN"]);
});

test("without the listener's language it is English, and never the summary", () => {
  const english = show([note("a1", "a", 1)], "ta-IN")!.segments[3];
  assert.deepEqual([english.text, english.language], ["english a1", "en-IN"]);
  for (const n of [note("a1", "a", 1, { translations: {} }), note("a1", "a", 1, { language: "en-IN", translations: { "en-IN": "x" } })]) {
    const made = show([n], "ta-IN")!;
    assert.ok(!made.segments.some((s) => s.translation));
    assert.match(made.segments[2].englishCaption, /no translation yet/i);
    assert.ok(made.segments[2].speakerLabel.includes(SHOW_TEXT["ta-IN"].noTranslation));
    assert.ok(!JSON.stringify(made).includes("summary of"));
  }
  const own = show([note("a1", "a", 1)], "kn-IN")!; // their own language needs none
  assert.ok(!own.segments.some((s) => s.translation));
  assert.doesNotMatch(JSON.stringify(own), /no translation/i);
});

test("the id stays for the same notes and language, and changes with either", () => {
  const notes = [note("a1", "a", 1)];
  assert.equal(show(notes)!.id, familyShow(notes, family, "hi-IN", new Date(NOW.getTime() + 1000))!.id);
  const others = [show(notes, "en-IN"), show([...notes, note("b1", "b", 2)]), show([note("a1", "a", 1, { translations: {} })])];
  for (const other of others) assert.notEqual(other!.id, show(notes)!.id);
});

test("every line is there in all 11 languages", () => {
  assert.deepEqual(Object.keys(SHOW_TEXT).sort(), LANGUAGE_LIST.map((l) => l.code).sort());
  const lines = Object.keys(SHOW_TEXT["en-IN"]).sort();
  for (const [lang, words] of Object.entries(SHOW_TEXT)) {
    assert.deepEqual(Object.keys(words).sort(), lines, lang);
    for (const [line, text] of Object.entries(words)) {
      assert.ok(text.trim(), `${lang} ${line}`);
      if (lang !== "en-IN") assert.doesNotMatch(text.replace("{name}", ""), /[a-z]/i, `${lang} ${line}`);
    }
    assert.ok(words.next.includes("{name}"), lang);
  }
});

test("appendVisitorNotesToShow keeps the pre-made show and adds host-narrated info about new notes", () => {
  const base = {
    id: "seed-en",
    editionLabel: "Sample",
    title: "Sunday Edition",
    subtitle: "Sample episode",
    dateLabel: "Sunday",
    language: "en-IN" as const,
    hostName: "Ananya",
    sourceMode: "demo" as const,
    createdAt: NOW.toISOString(),
    segments: [
      { id: "s1", role: "host" as const, speakerLabel: "Host", text: "Welcome!", englishCaption: "Welcome!", durationHintSec: 5 },
      { id: "s2", role: "outro" as const, speakerLabel: "Host", text: "Bye!", englishCaption: "Bye!", durationHintSec: 4 },
    ],
  };

  // Pre-made demo notes without audioUrl are ignored — base stays untouched
  assert.equal(
    appendVisitorNotesToShow(base, [note("seed-note", "a", 1, { audioUrl: undefined, sourceMode: "demo" })], family, "en-IN"),
    base
  );

  // Visitor note adds a host-narrated update segment with the summary (not raw audioUrl) right before outro
  const mine = note("my-1", "a", 0, {
    language: "hi-IN",
    audioUrl: "/api/media/notes/my-1.webm",
    originalTranscript: "नमस्ते सब लोग, कल मैं मैसूर जा रही हूँ।",
    englishSummary: "Going to Mysuru tomorrow.",
    translations: { "en-IN": "Hello everyone, I am going to Mysuru tomorrow." },
  });
  const merged = appendVisitorNotesToShow(base, [mine], family, "en-IN");
  assert.equal(merged.segments[0].id, "s1");
  assert.equal(merged.segments[merged.segments.length - 1].id, "s2");
  const added = merged.segments[1];
  assert.equal(added.audioUrl, undefined);
  assert.equal(added.recording, undefined);
  assert.match(added.text, /Going to Mysuru tomorrow\./);
  assert.match(merged.subtitle, /\+1 new update/);
});
