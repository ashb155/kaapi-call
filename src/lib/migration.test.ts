import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SEED_EPISODE_KN } from "./seed";

// The tables exactly as the app made them just before private links (commit ed0f48f)
const OLD_SCHEMA = `
  CREATE TABLE families (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE members (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    name TEXT NOT NULL,
    relation TEXT NOT NULL,
    city TEXT NOT NULL,
    phone TEXT NOT NULL,
    preferred_lang TEXT NOT NULL,
    avatar_initials TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    bio TEXT NOT NULL,
    last_called_at TEXT NOT NULL, target_every_days INTEGER NOT NULL DEFAULT 4, voice_gender TEXT NOT NULL DEFAULT 'female',
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
  );
  CREATE TABLE voice_notes (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    duration_sec INTEGER NOT NULL,
    language TEXT NOT NULL,
    original_transcript TEXT NOT NULL,
    english_summary TEXT NOT NULL,
    translations_json TEXT NOT NULL,
    mood TEXT NOT NULL,
    urgency TEXT NOT NULL,
    source_label TEXT NOT NULL,
    audio_url TEXT,
    source_mode TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ready', fail_reason TEXT, processing_started_at TEXT,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
  );
  CREATE TABLE call_nudges (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    urgency TEXT NOT NULL,
    headline TEXT NOT NULL,
    reason TEXT NOT NULL,
    best_window TEXT NOT NULL,
    starters_json TEXT NOT NULL,
    linked_note_id TEXT,
    called_at TEXT,
    created_at TEXT NOT NULL,
    source_mode TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
  );
  CREATE TABLE call_logs (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    nudge_id TEXT,
    called_at TEXT NOT NULL,
    note TEXT,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
  );
  CREATE TABLE episodes (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    week_key TEXT NOT NULL,
    edition_label TEXT NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    date_label TEXT NOT NULL,
    language TEXT NOT NULL,
    host_name TEXT NOT NULL,
    segments_json TEXT NOT NULL,
    source_mode TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
  );
  CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    title TEXT NOT NULL,
    year_label TEXT NOT NULL,
    place_label TEXT NOT NULL,
    member_id TEXT NOT NULL,
    image_url TEXT,
    illustration_key TEXT,
    extracted_text TEXT,
    doc_ai_status TEXT,
    interview_prompt_json TEXT NOT NULL,
    story_language TEXT,
    story_transcript TEXT,
    story_translations_json TEXT,
    story_audio_url TEXT,
    created_at TEXT NOT NULL,
    source_mode TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
  );
  CREATE TABLE tts_cache (
    hash TEXT PRIMARY KEY,
    language TEXT NOT NULL,
    text_preview TEXT NOT NULL,
    audio_url TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE call_reminders (
    id TEXT PRIMARY KEY,
    family_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    title TEXT NOT NULL,
    due_at TEXT NOT NULL,
    recurrence TEXT NOT NULL,
    status TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
  );
`;

test("a database from before private links keeps every row, and its family becomes the sample", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-migrate-"));
  const file = path.join(dir, "kaapi-and-call.db");
  const old = new DatabaseSync(file);
  old.exec(OLD_SCHEMA);
  const F = "fam-kaapi-default";
  const at = "2026-12-20T10:00:00.000Z";
  // What the old recap route saved when it heard nothing
  const madeUp = "Caught up warmly with Ajji Shanta — schedule a friendly follow-up check-in.";
  old.exec(`
    INSERT INTO families VALUES ('${F}', 'KAAPI-2026', 'Old Name', '${at}');
    INSERT INTO members VALUES ('ajji', '${F}', 'Ajji', 'Grandmother', 'Mysuru', '+91 1', 'kn-IN', 'AJ', '#000', 'bio', '${at}', 5, 'female');
    INSERT INTO members VALUES ('mem-1', '${F}', 'Ravi', 'Uncle', 'Pune', '+91 2', 'mr-IN', 'RA', '#111', '', '${at}', 7, 'male');
    INSERT INTO voice_notes VALUES ('note-1', '${F}', 'ajji', '${at}', 9, 'kn-IN', 'words', 'sum', '{}', 'warm', 'soon', 'mic', '/api/media/notes/a.webm', 'live', 'ready', NULL, NULL);
    INSERT INTO call_nudges VALUES ('nudge-1', '${F}', 'ajji', 'soon', 'h', 'r', '', '{}', 'note-1', NULL, '${at}', 'live');
    INSERT INTO call_logs VALUES ('call-1', '${F}', 'ajji', NULL, '${at}', 'recap');
    INSERT INTO call_logs VALUES ('call-made-up', '${F}', 'ajji', NULL, '2026-12-02T10:00:00.000Z', '${madeUp}');
    INSERT INTO call_logs VALUES ('call-real', '${F}', 'ajji', NULL, '2026-12-01T10:00:00.000Z', '${madeUp} And her knee is better.');
    INSERT INTO call_reminders VALUES ('rem-made-up', '${F}', 'ajji', '${`Follow up with Ajji Shanta: ${madeUp.slice(0, 60)}`.trim()}', '${at}', 'once', 'pending', 'recap', '2026-12-05T10:00:00.000Z');
    INSERT INTO call_reminders VALUES ('rem-made-up-by-ai', '${F}', 'ajji', 'Friendly check-in', '${at}', 'once', 'pending', 'recap', '2026-12-02T10:00:00.004Z');
    INSERT INTO call_reminders VALUES ('rem-real', '${F}', 'ajji', 'Follow up with Ajji: Knee is better', '${at}', 'once', 'pending', 'recap', '2026-12-01T10:00:00.004Z');
    INSERT INTO call_reminders VALUES ('rem-mine', '${F}', 'ajji', '${madeUp}', '${at}', 'once', 'pending', 'manual', '2026-12-01T10:00:00.004Z');
    INSERT INTO episodes VALUES ('ep-1', '${F}', '2026-W51', 'e', 'Show', 's', 'd', 'en-IN', 'Ananya', '[]', 'live', '${at}');
    INSERT INTO memories (id, family_id, title, year_label, place_label, member_id, image_url, interview_prompt_json, created_at, source_mode)
      VALUES ('mem-9', '${F}', 'Photo', '1990', 'Home', 'ajji', '/api/media/memories/p.jpg', '{}', '${at}', 'live');
    INSERT INTO tts_cache VALUES ('abc', 'kn-IN', 'words', '/api/media/tts/abc.wav', '${at}');
    INSERT INTO call_reminders VALUES ('rem-1', '${F}', 'ajji', 'Ring', '${at}', 'once', 'pending', 'manual', '${at}');
  `);
  const tables = ["families", "members", "voice_notes", "call_nudges", "call_logs", "episodes", "memories", "tts_cache", "call_reminders"];
  const rows = (from: DatabaseSync) => tables.map((t) => from.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r })));
  const before = rows(old);
  old.close();

  process.env.DATA_DIR = dir;
  const db = await import("./db");
  const state = db.getFullState(F);
  assert.equal(state.family.name, "Old Name");
  assert.deepEqual(state.members.map((m) => [m.id, m.phone, m.role, m.timezone, m.country, m.neverCalled]), [
    ["ajji", "+91 1", "", "", "", false],
    ["mem-1", "+91 2", "", "", "", false],
  ]);

  // Every old column still holds what it held, and nothing was dropped. Only the Kannada sample show was added.
  const now = new DatabaseSync(file, { readOnly: true });
  rows(now).forEach((all, i) => {
    const table = all.filter((r) => r.id !== SEED_EPISODE_KN.id);
    assert.equal(all.length - table.length, tables[i] === "episodes" ? 1 : 0, tables[i]);
    assert.equal(table.length, before[i].length, tables[i]);
    table.forEach((row, j) => {
      const kept = Object.fromEntries(Object.keys(before[i][j]).map((k) => [k, (row as Record<string, unknown>)[k]]));
      assert.deepEqual(kept, before[i][j], tables[i]);
    });
  });
  now.close();
  // The show the family already had still opens first
  assert.deepEqual(state.episodes.map((e) => e.id), ["ep-1", SEED_EPISODE_KN.id]);

  // The old call counts as one where they spoke, and the old card decides nothing. A note from before
  // readings asks for a call until somebody speaks to them later than it.
  const [log] = state.callLogs;
  assert.deepEqual([log.id, log.outcome, log.callerId, log.note, log.recaps], ["call-1", "spoke", "", "recap", []]);
  // Words nobody said are never shown. The calls, and anything a person wrote, are.
  assert.deepEqual(state.callLogs.map((c) => [c.id, c.note]), [
    ["call-1", "recap"],
    ["call-made-up", undefined],
    ["call-real", `${madeUp} And her knee is better.`],
  ]);
  assert.deepEqual(state.reminders.map((r) => [r.id, r.callerId]).sort(), [["rem-1", ""], ["rem-mine", ""], ["rem-real", ""]]);
  assert.equal(state.stats.callsThisWeek, Date.now() - Date.parse(at) < 7 * 86400000 ? 1 : 0);
  const card = () => db.getFullState(F, "mem-1").radar.find((c) => c.memberId === "ajji")!;
  assert.deepEqual([card().group, card().noteId, card().unread], ["wants_call", "note-1", false]);
  const callId = db.logCall(F, "mem-1", "ajji", "spoke");
  assert.equal(card().group, "good");
  assert.equal(db.undoCall(F, "mem-1", callId), "undone");
  assert.equal(card().group, "wants_call");

  // Its own files stay its own, and a visitor gets in as someone who is really there
  for (const url of ["/api/media/notes/a.webm", "/api/media/memories/p.jpg", "/api/media/tts/abc.wav"]) {
    assert.equal(db.mediaBelongsTo(F, url), true, url);
  }
  const visitor = db.getSampleVisitor();
  assert.equal(visitor.memberId, "ajji");
  const session = db.sessionForToken(db.createLink(visitor.familyId, visitor.memberId, "caller"));
  assert.deepEqual({ ...session }, { familyId: F, memberId: "ajji", role: "caller", kind: "sample" });

  // A new real family sees none of it
  const mine = db.createFamily({ name: "New", memberName: "Me", preferredLang: "en-IN", timezone: "" });
  assert.equal(db.getFullState(mine.familyId).notes.length, 0);
  assert.equal(db.mediaBelongsTo(mine.familyId, "/api/media/tts/abc.wav"), false);
});
