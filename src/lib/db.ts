import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  SEED_EPISODE,
  SEED_EPISODE_KN,
  SEED_FAMILY,
  SEED_MEMORIES,
  SEED_NOTES,
  SEED_NUDGES,
} from "./seed";
import { emitLiveUpdate } from "./events";
import { getDataRoot } from "./storage";
import type {
  BackendStats,
  CallLogEntry,
  CallNudge,
  CallReminder,
  EpisodeSegment,
  FamilyMember,
  FamilyProfile,
  MemoryItem,
  MoodTag,
  SupportedLang,
  UrgencyLevel,
  VoiceNote,
  WeeklyEpisode,
} from "./types";

const DEFAULT_FAMILY_ID = "fam-kaapi-default";

let _db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (_db) return _db;
  const dbPath = path.join(getDataRoot(), "kaapi-and-call.db");
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  initSchema(db);
  seedIfEmpty(db);
  _db = db;
  failInterruptedNotes(db);
  return db;
}

// Once per server process, not per module: the dev server reloads this file while notes are running.
const globalForDb = globalThis as unknown as { __kaapiCheckedInterrupted?: boolean };

function failInterruptedNotes(db: DatabaseSync): void {
  if (globalForDb.__kaapiCheckedInterrupted) return;
  globalForDb.__kaapiCheckedInterrupted = true;
  failNotesStartedBefore(db, "9999");
}

const STUCK_AFTER_MS = 5 * 60000; // Sarvam's own time limits add up to about 2 minutes

function failStuckNotes(db: DatabaseSync): void {
  failNotesStartedBefore(db, new Date(Date.now() - STUCK_AFTER_MS).toISOString());
}

function failNotesStartedBefore(db: DatabaseSync, cutoff: string): void {
  const rows = db
    .prepare(
      `SELECT id FROM voice_notes
       WHERE status = 'processing' AND COALESCE(processing_started_at, created_at) < ?
       ORDER BY created_at ASC`
    )
    .all(cutoff) as Array<{ id: string }>;
  for (const { id } of rows) {
    try {
      failVoiceNote(id, "interrupted");
    } catch (err) {
      // The family's data must still load. The next read tries again.
      console.error(`Voice note ${id} could not be marked interrupted:`, err);
    }
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS families (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS members (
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
      last_called_at TEXT NOT NULL,
      FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS voice_notes (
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
      source_mode TEXT NOT NULL,
      FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS call_nudges (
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

    CREATE TABLE IF NOT EXISTS call_logs (
      id TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      nudge_id TEXT,
      called_at TEXT NOT NULL,
      note TEXT,
      FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS episodes (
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

    CREATE TABLE IF NOT EXISTS memories (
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

    CREATE TABLE IF NOT EXISTS tts_cache (
      hash TEXT PRIMARY KEY,
      language TEXT NOT NULL,
      text_preview TEXT NOT NULL,
      audio_url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS call_reminders (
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
  `);

  // Safe migration for existing SQLite DBs created before target_every_days existed
  try {
    db.exec("ALTER TABLE members ADD COLUMN target_every_days INTEGER NOT NULL DEFAULT 4;");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE members ADD COLUMN voice_gender TEXT NOT NULL DEFAULT 'female';");
    // Ensure seeded Papa immediately gets a warm male voice on existing DBs
    db.prepare("UPDATE members SET voice_gender = 'male' WHERE id = 'papa'").run();
  } catch {
    // Column already exists
  }
  // Safe migration: replace old realistic-looking sample phone numbers with non-dialable placeholders
  db.prepare("UPDATE members SET phone = '+91 00000 00001' WHERE id = 'ajji' AND phone = '+91 98450 11220'").run();
  db.prepare("UPDATE members SET phone = '+91 00000 00002' WHERE id = 'amma' AND phone = '+91 98451 33441'").run();
  db.prepare("UPDATE members SET phone = '+91 00000 00003' WHERE id = 'papa' AND phone = '+91 98290 77812'").run();
  db.prepare("UPDATE members SET phone = '+91 00000 00004' WHERE id = 'diya' AND phone = '+91 98201 55690'").run();
  // Ensure existing DBs also have the seeded Kannada Sunday edition so Ajji View opens in Kannada
  try {
    const knRow = db
      .prepare("SELECT COUNT(*) as cnt FROM episodes WHERE id = ?")
      .get(SEED_EPISODE_KN.id) as { cnt: number };
    if (Number(knRow?.cnt || 0) === 0) {
      db.prepare(`
        INSERT OR IGNORE INTO episodes (id, family_id, week_key, edition_label, title, subtitle, date_label, language, host_name, segments_json, source_mode, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        SEED_EPISODE_KN.id,
        DEFAULT_FAMILY_ID,
        getCurrentWeekKey(),
        SEED_EPISODE_KN.editionLabel,
        SEED_EPISODE_KN.title,
        SEED_EPISODE_KN.subtitle,
        SEED_EPISODE_KN.dateLabel,
        SEED_EPISODE_KN.language,
        SEED_EPISODE_KN.hostName,
        JSON.stringify(SEED_EPISODE_KN.segments),
        SEED_EPISODE_KN.sourceMode,
        SEED_EPISODE_KN.createdAt
      );
    }
  } catch {
    // Ignore on brand-new DB before family row exists; seedIfEmpty handles it
  }
  try {
    db.exec("ALTER TABLE voice_notes ADD COLUMN status TEXT NOT NULL DEFAULT 'ready';");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE voice_notes ADD COLUMN fail_reason TEXT;");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE voice_notes ADD COLUMN processing_started_at TEXT;");
  } catch {
    // Column already exists
  }
}

function getCurrentWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function daysSinceIso(iso: string): number {
  const diffMs = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diffMs / 86400000));
}

function seedIfEmpty(db: DatabaseSync): void {
  const row = db
    .prepare("SELECT COUNT(*) as cnt FROM families WHERE id = ?")
    .get(DEFAULT_FAMILY_ID) as { cnt: number };
  if (row && Number(row.cnt) > 0) return;

  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO families (id, code, name, created_at) VALUES (?, ?, ?, ?)"
  ).run(DEFAULT_FAMILY_ID, "KAAPI-2026", "Our Family Circle", now);

  const insertMember = db.prepare(`
    INSERT INTO members (id, family_id, name, relation, city, phone, preferred_lang, avatar_initials, accent_color, bio, last_called_at, voice_gender)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const m of SEED_FAMILY) {
    const lastCalledAt = new Date(Date.now() - m.lastCalledDaysAgo * 86400000).toISOString();
    insertMember.run(
      m.id,
      DEFAULT_FAMILY_ID,
      m.name,
      m.relation,
      m.city,
      m.phone,
      m.preferredLang,
      m.avatarInitials,
      m.accentColor,
      m.bio,
      lastCalledAt,
      m.voiceGender || "female"
    );
  }

  const insertNote = db.prepare(`
    INSERT INTO voice_notes (id, family_id, member_id, created_at, duration_sec, language, original_transcript, english_summary, translations_json, mood, urgency, source_label, audio_url, source_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const n of SEED_NOTES) {
    insertNote.run(
      n.id,
      DEFAULT_FAMILY_ID,
      n.memberId,
      n.createdAt,
      n.durationSec,
      n.language,
      n.originalTranscript,
      n.englishSummary,
      JSON.stringify(n.translations),
      n.mood,
      n.urgency,
      n.sourceLabel,
      null,
      n.sourceMode
    );
  }

  const insertNudge = db.prepare(`
    INSERT INTO call_nudges (id, family_id, member_id, urgency, headline, reason, best_window, starters_json, linked_note_id, called_at, created_at, source_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const ng of SEED_NUDGES) {
    insertNudge.run(
      ng.id,
      DEFAULT_FAMILY_ID,
      ng.memberId,
      ng.urgency,
      ng.headline,
      ng.reason,
      ng.bestWindow,
      JSON.stringify(ng.starters),
      ng.linkedNoteId ?? null,
      null,
      now,
      ng.sourceMode
    );
  }

  db.prepare(`
    INSERT INTO episodes (id, family_id, week_key, edition_label, title, subtitle, date_label, language, host_name, segments_json, source_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    SEED_EPISODE.id,
    DEFAULT_FAMILY_ID,
    getCurrentWeekKey(),
    SEED_EPISODE.editionLabel,
    SEED_EPISODE.title,
    SEED_EPISODE.subtitle,
    SEED_EPISODE.dateLabel,
    SEED_EPISODE.language,
    SEED_EPISODE.hostName,
    JSON.stringify(SEED_EPISODE.segments),
    SEED_EPISODE.sourceMode,
    SEED_EPISODE.createdAt
  );

  db.prepare(`
    INSERT OR IGNORE INTO episodes (id, family_id, week_key, edition_label, title, subtitle, date_label, language, host_name, segments_json, source_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    SEED_EPISODE_KN.id,
    DEFAULT_FAMILY_ID,
    getCurrentWeekKey(),
    SEED_EPISODE_KN.editionLabel,
    SEED_EPISODE_KN.title,
    SEED_EPISODE_KN.subtitle,
    SEED_EPISODE_KN.dateLabel,
    SEED_EPISODE_KN.language,
    SEED_EPISODE_KN.hostName,
    JSON.stringify(SEED_EPISODE_KN.segments),
    SEED_EPISODE_KN.sourceMode,
    SEED_EPISODE_KN.createdAt
  );

  const insertMem = db.prepare(`
    INSERT INTO memories (id, family_id, title, year_label, place_label, member_id, image_url, illustration_key, extracted_text, doc_ai_status, interview_prompt_json, story_language, story_transcript, story_translations_json, story_audio_url, created_at, source_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const mem of SEED_MEMORIES) {
    insertMem.run(
      mem.id,
      DEFAULT_FAMILY_ID,
      mem.title,
      mem.yearLabel,
      mem.placeLabel,
      mem.memberId,
      null,
      mem.illustrationKey ?? null,
      mem.extractedText ?? null,
      mem.docAiStatus ?? null,
      JSON.stringify(mem.interviewPrompt),
      mem.storyLanguage ?? null,
      mem.storyTranscript ?? null,
      mem.storyTranslations ? JSON.stringify(mem.storyTranslations) : null,
      null,
      mem.createdAt,
      mem.sourceMode
    );
  }

  seedDefaultReminders(db);
}

function seedDefaultReminders(db: DatabaseSync): void {
  const existing = db
    .prepare("SELECT COUNT(*) as cnt FROM call_reminders WHERE family_id = ?")
    .get(DEFAULT_FAMILY_ID) as { cnt: number };
  if (Number(existing?.cnt || 0) > 0) return;

  const now = new Date();
  const todayEvening = new Date(now);
  todayEvening.setHours(18, 30, 0, 0);
  if (todayEvening.getTime() < now.getTime()) {
    todayEvening.setDate(todayEvening.getDate() + 1);
  }

  const todayNight = new Date(now);
  todayNight.setHours(21, 15, 0, 0);
  if (todayNight.getTime() < now.getTime()) {
    todayNight.setDate(todayNight.getDate() + 1);
  }

  const sundayMorning = new Date(now);
  const daysToSun = (7 - sundayMorning.getDay()) % 7 || 7;
  sundayMorning.setDate(sundayMorning.getDate() + daysToSun);
  sundayMorning.setHours(10, 0, 0, 0);

  const insertRem = db.prepare(`
    INSERT INTO call_reminders (id, family_id, member_id, title, due_at, recurrence, status, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const createdAt = now.toISOString();
  insertRem.run(
    "rem-ajji-evening",
    DEFAULT_FAMILY_ID,
    "ajji",
    "Ask Ajji how her knee feels after the rain",
    todayEvening.toISOString(),
    "once",
    "pending",
    "auto",
    createdAt
  );
  insertRem.run(
    "rem-diya-night",
    DEFAULT_FAMILY_ID,
    "diya",
    "2-min hype call for Diya's Monday jury",
    todayNight.toISOString(),
    "once",
    "pending",
    "auto",
    createdAt
  );
  insertRem.run(
    "rem-sunday-ritual",
    DEFAULT_FAMILY_ID,
    "amma",
    "Weekly Kaapi & Call — listen to Sunday Radio together",
    sundayMorning.toISOString(),
    "weekly",
    "pending",
    "auto",
    createdAt
  );
}

function rowToNote(r: Record<string, unknown>): VoiceNote {
  return {
    id: String(r.id),
    memberId: String(r.member_id),
    createdAt: String(r.created_at),
    durationSec: Number(r.duration_sec),
    language: String(r.language) as SupportedLang,
    originalTranscript: String(r.original_transcript),
    englishSummary: String(r.english_summary),
    translations: JSON.parse(String(r.translations_json || "{}")),
    mood: String(r.mood) as MoodTag | "",
    urgency: String(r.urgency) as UrgencyLevel,
    sourceLabel: String(r.source_label) === "whatsapp" ? "whatsapp" : "mic",
    audioUrl: r.audio_url ? String(r.audio_url) : undefined,
    sourceMode: String(r.source_mode) === "live" ? "live" : "demo",
    status: String(r.status) as VoiceNote["status"],
    failReason: r.fail_reason ? (String(r.fail_reason) as VoiceNote["failReason"]) : undefined,
    processingStartedAt: r.processing_started_at ? String(r.processing_started_at) : undefined,
  };
}

export function getFullState(): {
  family: FamilyProfile;
  members: FamilyMember[];
  notes: VoiceNote[];
  nudges: CallNudge[];
  reminders: CallReminder[];
  callLogs: CallLogEntry[];
  episode: WeeklyEpisode;
  episodes: WeeklyEpisode[];
  memories: MemoryItem[];
  stats: BackendStats;
} {
  const db = getDb();
  failStuckNotes(db);

  const famRow = db
    .prepare("SELECT * FROM families WHERE id = ?")
    .get(DEFAULT_FAMILY_ID) as Record<string, string>;
  const family: FamilyProfile = {
    id: famRow.id,
    code: famRow.code,
    name: famRow.name,
    createdAt: famRow.created_at,
  };

  const memberRows = db
    .prepare("SELECT * FROM members WHERE family_id = ? ORDER BY rowid ASC")
    .all(DEFAULT_FAMILY_ID) as Array<Record<string, unknown>>;
  const members: FamilyMember[] = memberRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    relation: String(r.relation),
    city: String(r.city),
    phone: String(r.phone),
    preferredLang: String(r.preferred_lang) as SupportedLang,
    avatarInitials: String(r.avatar_initials),
    accentColor: String(r.accent_color),
    bio: String(r.bio),
    lastCalledDaysAgo: daysSinceIso(String(r.last_called_at)),
    targetEveryDays: Number(r.target_every_days || 4),
    voiceGender: String(r.voice_gender) === "male" ? "male" : "female",
  }));

  const noteRows = db
    .prepare("SELECT * FROM voice_notes WHERE family_id = ? ORDER BY created_at DESC LIMIT 50")
    .all(DEFAULT_FAMILY_ID) as Array<Record<string, unknown>>;
  const notes: VoiceNote[] = noteRows.map(rowToNote);

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const nudgeRows = db
    .prepare("SELECT * FROM call_nudges WHERE family_id = ? ORDER BY created_at DESC")
    .all(DEFAULT_FAMILY_ID) as Array<Record<string, unknown>>;
  const nudges: CallNudge[] = [];
  for (const r of nudgeRows) {
    const calledAt = r.called_at ? String(r.called_at) : null;
    // Retire cards called on an earlier day so stale text doesn't reappear or block overdue nudges
    if (calledAt && !calledAt.startsWith(todayPrefix)) continue;
    nudges.push({
      id: String(r.id),
      memberId: String(r.member_id),
      urgency: String(r.urgency) as UrgencyLevel,
      headline: String(r.headline),
      reason: String(r.reason),
      bestWindow: String(r.best_window),
      starters: JSON.parse(String(r.starters_json || "{}")),
      linkedNoteId: r.linked_note_id ? String(r.linked_note_id) : undefined,
      calledToday: Boolean(calledAt && calledAt.startsWith(todayPrefix)),
      sourceMode: String(r.source_mode) === "live" ? "live" : "demo",
    });
  }

  // Dynamic auto-nudge: surface any family member overdue past their target cadence
  const coveredMembers = new Set(nudges.map((n) => n.memberId));
  for (const m of members) {
    const target = m.targetEveryDays || 4;
    if (!coveredMembers.has(m.id) && m.lastCalledDaysAgo >= target) {
      const firstName = m.name.split(" ")[0];
      nudges.push({
        id: `auto-nudge-${m.id}`,
        memberId: m.id,
        urgency: m.lastCalledDaysAgo >= target + 2 ? "today" : "soon",
        headline: `Been ${m.lastCalledDaysAgo} days since you called ${firstName}`,
        reason: `Auto-generated from your ${target}-day rhythm — even 2 warm minutes counts.`,
        bestWindow: "Today · Evening chai / walk window",
        starters: {
          "en-IN": [
            `Realised it's been ${m.lastCalledDaysAgo} days — what's one good thing from your week in ${m.city}?`,
            `No big agenda, just wanted to hear your voice for two minutes!`,
          ],
          "hi-IN": [
            `${m.lastCalledDaysAgo} दिन हो गए बात किए — ${m.city} में इस हफ़्ते क्या अच्छा हुआ?`,
            `कोई खास काम नहीं, बस 2 मिनट आपकी आवाज़ सुनने का मन किया।`,
          ],
          "kn-IN": [
            `ಮಾತಾಡಿ ${m.lastCalledDaysAgo} ದಿನ ಆಯ್ತು — ${m.city} ನಲ್ಲಿ ಈ ವಾರ ಹೇಗಿತ್ತು?`,
            `ಏನೂ ವಿಷಯ ಇಲ್ಲ, ಸುಮ್ಮನೆ 2 ನಿಮಿಷ ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳೋಣ ಅಂತ ಕಾಲ್ ಮಾಡಿದೆ!`,
          ],
        },
        sourceMode: "live",
      });
    }
  }

  // Sort: uncalled first, then urgency, then most overdue relative to target cadence
  const urgencyRank: Record<UrgencyLevel, number> = { today: 0, soon: 1, calm: 2 };
  nudges.sort((a, b) => {
    if (Boolean(a.calledToday) !== Boolean(b.calledToday)) {
      return a.calledToday ? 1 : -1;
    }
    const ma = memberById.get(a.memberId);
    const mb = memberById.get(b.memberId);
    const ratioA = (ma?.lastCalledDaysAgo ?? 0) / Math.max(1, ma?.targetEveryDays ?? 4);
    const ratioB = (mb?.lastCalledDaysAgo ?? 0) / Math.max(1, mb?.targetEveryDays ?? 4);
    if (ratioB !== ratioA) return ratioB - ratioA;
    return (urgencyRank[a.urgency] ?? 1) - (urgencyRank[b.urgency] ?? 1);
  });

  const epRows = db
    .prepare("SELECT * FROM episodes WHERE family_id = ? ORDER BY created_at DESC LIMIT 12")
    .all(DEFAULT_FAMILY_ID) as Array<Record<string, unknown>>;
  const episodes: WeeklyEpisode[] = epRows.map((r) => ({
    id: String(r.id),
    editionLabel: String(r.edition_label),
    title: String(r.title),
    subtitle: String(r.subtitle),
    dateLabel: String(r.date_label),
    language: String(r.language) as SupportedLang,
    hostName: String(r.host_name),
    segments: JSON.parse(String(r.segments_json || "[]")) as EpisodeSegment[],
    sourceMode: String(r.source_mode) === "live" ? "live" : "demo",
    createdAt: String(r.created_at),
  }));

  const memRows = db
    .prepare("SELECT * FROM memories WHERE family_id = ? ORDER BY created_at DESC")
    .all(DEFAULT_FAMILY_ID) as Array<Record<string, unknown>>;
  const memories: MemoryItem[] = memRows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    yearLabel: String(r.year_label),
    placeLabel: String(r.place_label),
    memberId: String(r.member_id),
    imageUrl: r.image_url ? String(r.image_url) : undefined,
    illustrationKey: r.illustration_key
      ? (String(r.illustration_key) as MemoryItem["illustrationKey"])
      : undefined,
    extractedText: r.extracted_text ? String(r.extracted_text) : undefined,
    docAiStatus: r.doc_ai_status
      ? (String(r.doc_ai_status) as MemoryItem["docAiStatus"])
      : undefined,
    interviewPrompt: JSON.parse(String(r.interview_prompt_json || "{}")),
    storyLanguage: r.story_language ? (String(r.story_language) as SupportedLang) : undefined,
    storyTranscript: r.story_transcript ? String(r.story_transcript) : undefined,
    storyTranslations: r.story_translations_json
      ? JSON.parse(String(r.story_translations_json))
      : undefined,
    storyAudioUrl: r.story_audio_url ? String(r.story_audio_url) : undefined,
    createdAt: String(r.created_at),
    sourceMode: String(r.source_mode) === "live" ? "live" : "demo",
  }));

  const logRows = db
    .prepare("SELECT * FROM call_logs WHERE family_id = ? ORDER BY called_at DESC LIMIT 30")
    .all(DEFAULT_FAMILY_ID) as Array<Record<string, unknown>>;
  const callLogs: CallLogEntry[] = logRows.map((r) => ({
    id: String(r.id),
    memberId: String(r.member_id),
    nudgeId: r.nudge_id ? String(r.nudge_id) : undefined,
    calledAt: String(r.called_at),
    note: r.note ? String(r.note) : undefined,
  }));

  const remRows = db
    .prepare(
      `SELECT * FROM call_reminders WHERE family_id = ?
       ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'snoozed' THEN 1 ELSE 2 END, due_at ASC LIMIT 40`
    )
    .all(DEFAULT_FAMILY_ID) as Array<Record<string, unknown>>;
  const reminders: CallReminder[] = remRows.map((r) => ({
    id: String(r.id),
    memberId: String(r.member_id),
    title: String(r.title),
    dueAt: String(r.due_at),
    recurrence: String(r.recurrence) as CallReminder["recurrence"],
    status: String(r.status) as CallReminder["status"],
    source: String(r.source) as CallReminder["source"],
    createdAt: String(r.created_at),
  }));

  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const callsWeekRow = db
    .prepare("SELECT COUNT(*) as cnt FROM call_logs WHERE family_id = ? AND called_at >= ?")
    .get(DEFAULT_FAMILY_ID, sevenDaysAgo) as { cnt: number };
  const reachedRow = db
    .prepare(
      "SELECT COUNT(DISTINCT member_id) as cnt FROM call_logs WHERE family_id = ? AND called_at >= ?"
    )
    .get(DEFAULT_FAMILY_ID, sevenDaysAgo) as { cnt: number };
  const ttsRow = db.prepare("SELECT COUNT(*) as cnt FROM tts_cache").get() as { cnt: number };
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const pendingRemindersToday = reminders.filter(
    (r) => r.status === "pending" && new Date(r.dueAt).getTime() <= endOfToday.getTime()
  ).length;

  const stats: BackendStats = {
    totalNotes: notes.length,
    callsThisWeek: Number(callsWeekRow?.cnt || 0),
    membersReachedThisWeek: Number(reachedRow?.cnt || 0),
    totalMembers: members.length,
    pendingRemindersToday,
    memoriesTotal: memories.length,
    memoriesWithStories: memories.filter((m) => Boolean(m.storyTranscript)).length,
    cachedTtsClips: Number(ttsRow?.cnt || 0),
    episodesCount: episodes.length,
  };

  return {
    family,
    members,
    notes,
    nudges,
    reminders,
    callLogs,
    episode: episodes[0] || SEED_EPISODE,
    episodes,
    memories,
    stats,
  };
}

export function insertMember(input: {
  name: string;
  relation: string;
  city: string;
  phone: string;
  preferredLang: SupportedLang;
  targetEveryDays?: number;
  voiceGender?: "female" | "male";
  bio?: string;
}): FamilyMember {
  const db = getDb();
  const id = `mem-${Date.now()}`;
  const initials = input.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "F")
    .join("");
  const palette = ["#C2522D", "#2F6B55", "#8C5E2A", "#5C4D7D", "#3E6B89"];
  const accentColor = palette[Math.floor(Math.random() * palette.length)];
  const now = new Date().toISOString();
  const targetEveryDays = Math.max(1, Math.min(30, Number(input.targetEveryDays || 4)));
  const voiceGender: "female" | "male" = input.voiceGender === "male" ? "male" : "female";

  db.prepare(`
    INSERT INTO members (id, family_id, name, relation, city, phone, preferred_lang, avatar_initials, accent_color, bio, last_called_at, target_every_days, voice_gender)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    DEFAULT_FAMILY_ID,
    input.name.trim(),
    input.relation.trim() || "Family",
    input.city.trim() || "India",
    input.phone.trim() || "+91",
    input.preferredLang,
    initials || "FM",
    accentColor,
    input.bio?.trim() || "Part of the Kaapi & Call circle.",
    now,
    targetEveryDays,
    voiceGender
  );
  emitLiveUpdate("members");

  return {
    id,
    name: input.name.trim(),
    relation: input.relation.trim() || "Family",
    city: input.city.trim() || "India",
    phone: input.phone.trim() || "+91",
    preferredLang: input.preferredLang,
    avatarInitials: initials || "FM",
    accentColor,
    bio: input.bio?.trim() || "Part of the Kaapi & Call circle.",
    lastCalledDaysAgo: 0,
    targetEveryDays,
    voiceGender,
  };
}

export function getMemberById(memberId: string): FamilyMember | null {
  const db = getDb();
  const r = db
    .prepare("SELECT * FROM members WHERE family_id = ? AND id = ?")
    .get(DEFAULT_FAMILY_ID, memberId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    name: String(r.name),
    relation: String(r.relation),
    city: String(r.city),
    phone: String(r.phone),
    preferredLang: String(r.preferred_lang) as SupportedLang,
    avatarInitials: String(r.avatar_initials),
    accentColor: String(r.accent_color),
    bio: String(r.bio),
    lastCalledDaysAgo: daysSinceIso(String(r.last_called_at)),
    targetEveryDays: Number(r.target_every_days || 4),
    voiceGender: String(r.voice_gender) === "male" ? "male" : "female",
  };
}

export function insertPendingNote(note: VoiceNote): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO voice_notes (id, family_id, member_id, created_at, duration_sec, language, original_transcript, english_summary, translations_json, mood, urgency, source_label, audio_url, source_mode, status, processing_started_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?)
  `).run(
    note.id,
    DEFAULT_FAMILY_ID,
    note.memberId,
    note.createdAt,
    note.durationSec,
    note.language,
    note.originalTranscript,
    note.englishSummary,
    JSON.stringify(note.translations),
    note.mood,
    note.urgency,
    note.sourceLabel,
    note.audioUrl ?? null,
    note.sourceMode,
    new Date().toISOString()
  );
  emitLiveUpdate("notes");
}

export function getVoiceNote(id: string): VoiceNote | null {
  const r = getDb()
    .prepare("SELECT * FROM voice_notes WHERE family_id = ? AND id = ?")
    .get(DEFAULT_FAMILY_ID, id) as Record<string, unknown> | undefined;
  return r ? rowToNote(r) : null;
}

// Ends a note's processing and writes its card together, or does neither.
// A note deleted in the meantime matches no row, so it gets no card either.
function settleNote(
  updateNote: (db: DatabaseSync) => number | bigint,
  nudge: CallNudge,
  keepCardAboutReadNote = false
): void {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const settled = Number(updateNote(db)) > 0;
    const kept =
      keepCardAboutReadNote &&
      db
        .prepare(
          `SELECT 1 FROM call_nudges c JOIN voice_notes v ON v.id = c.linked_note_id
           WHERE c.family_id = ? AND c.member_id = ? AND c.called_at IS NULL AND v.status = 'ready'`
        )
        .get(DEFAULT_FAMILY_ID, nudge.memberId);
    if (settled && !kept) {
      // Replace older nudge for the same family member so Call Radar stays crisp and de-duplicated
      db.prepare("DELETE FROM call_nudges WHERE family_id = ? AND member_id = ?").run(
        DEFAULT_FAMILY_ID,
        nudge.memberId
      );
      db.prepare(`
        INSERT INTO call_nudges (id, family_id, member_id, urgency, headline, reason, best_window, starters_json, linked_note_id, called_at, created_at, source_mode)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        nudge.id,
        DEFAULT_FAMILY_ID,
        nudge.memberId,
        nudge.urgency,
        nudge.headline,
        nudge.reason,
        nudge.bestWindow,
        JSON.stringify(nudge.starters),
        nudge.linkedNoteId ?? null,
        null,
        new Date().toISOString(),
        nudge.sourceMode
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // SQLite already rolled back by itself
    }
    throw err;
  }
  emitLiveUpdate("notes");
}

export function finishVoiceNote(note: VoiceNote, nudge: CallNudge): void {
  settleNote(
    (db) =>
      db
        .prepare(
          `UPDATE voice_notes
           SET status = 'ready', fail_reason = NULL, language = ?, original_transcript = ?, english_summary = ?, translations_json = ?, mood = ?, urgency = ?
           WHERE family_id = ? AND id = ? AND status = 'processing'
             AND processing_started_at IS COALESCE(?, processing_started_at)`
        )
        .run(
          note.language,
          note.originalTranscript,
          note.englishSummary,
          JSON.stringify(note.translations),
          note.mood,
          note.urgency,
          DEFAULT_FAMILY_ID,
          note.id,
          note.processingStartedAt ?? null
        ).changes,
    { ...nudge, linkedNoteId: note.id }
  );
}

// startedAt names the try that failed, so a late one can't fail a newer one.
// A card about a note we could read stays: this note still shows in Group with Try again.
export function failVoiceNote(
  id: string,
  reason: NonNullable<VoiceNote["failReason"]>,
  startedAt?: string
): void {
  const note = getVoiceNote(id);
  if (!note) return;
  settleNote(
    (db) =>
      db
        .prepare(
          `UPDATE voice_notes SET status = 'failed', fail_reason = ?, urgency = 'today'
           WHERE family_id = ? AND id = ? AND status = 'processing'
             AND processing_started_at IS COALESCE(?, processing_started_at)`
        )
        .run(reason, DEFAULT_FAMILY_ID, id, startedAt ?? null).changes,
    {
      id: crypto.randomUUID(),
      memberId: note.memberId,
      urgency: "today",
      headline: newNoteHeadline(note.memberId),
      reason: "We couldn't read it. Tap to listen.",
      bestWindow: "",
      starters: { "en-IN": [], "hi-IN": [], "kn-IN": [] },
      linkedNoteId: id,
      sourceMode: note.sourceMode,
    },
    true
  );
}

export function newNoteHeadline(memberId: string): string {
  return `New note from ${getMemberById(memberId)?.name.split(" ")[0] || "your family"}`;
}

// Only a failed or stuck note can restart, so a double tap starts it once.
export function restartVoiceNote(id: string): boolean {
  const db = getDb();
  failStuckNotes(db);
  const res = db
    .prepare(
      `UPDATE voice_notes SET status = 'processing', fail_reason = NULL, processing_started_at = ?
       WHERE family_id = ? AND id = ? AND status = 'failed'`
    )
    .run(new Date().toISOString(), DEFAULT_FAMILY_ID, id);
  if (Number(res.changes) === 0) return false;
  emitLiveUpdate("notes");
  return true;
}

export function logFamilyCall(input: {
  memberId: string;
  nudgeId?: string;
  called: boolean;
  note?: string;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  const todayPrefix = now.slice(0, 10);

  if (input.called) {
    // Avoid double-counting if already logged today for this member
    const existingToday = db
      .prepare(
        "SELECT id FROM call_logs WHERE family_id = ? AND member_id = ? AND called_at LIKE ? ORDER BY called_at DESC LIMIT 1"
      )
      .get(DEFAULT_FAMILY_ID, input.memberId, `${todayPrefix}%`) as { id: string } | undefined;

    if (!existingToday) {
      db.prepare(
        "INSERT INTO call_logs (id, family_id, member_id, nudge_id, called_at, note) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(
        `call-${Date.now()}`,
        DEFAULT_FAMILY_ID,
        input.memberId,
        input.nudgeId ?? null,
        now,
        input.note ?? null
      );
    } else if (input.note) {
      db.prepare("UPDATE call_logs SET note = ? WHERE id = ?").run(input.note, existingToday.id);
    }

    db.prepare("UPDATE members SET last_called_at = ? WHERE family_id = ? AND id = ?").run(
      now,
      DEFAULT_FAMILY_ID,
      input.memberId
    );

    if (input.nudgeId?.startsWith("auto-nudge-")) {
      // Persist an auto-nudge row for today so the card stays visible showing "Called" + recap box
      const member = getMemberById(input.memberId);
      const firstName = member?.name.split(" ")[0] || "Family";
      db.prepare("DELETE FROM call_nudges WHERE family_id = ? AND member_id = ?").run(
        DEFAULT_FAMILY_ID,
        input.memberId
      );
      db.prepare(`
        INSERT INTO call_nudges (id, family_id, member_id, urgency, headline, reason, best_window, starters_json, linked_note_id, called_at, created_at, source_mode)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'live')
      `).run(
        input.nudgeId,
        DEFAULT_FAMILY_ID,
        input.memberId,
        "calm",
        `Called ${firstName} today`,
        "Add a quick recap so next time's opener writes itself.",
        "Logged today",
        JSON.stringify({ "en-IN": [], "hi-IN": [], "kn-IN": [] }),
        now,
        now
      );
    } else if (input.nudgeId) {
      db.prepare("UPDATE call_nudges SET called_at = ? WHERE family_id = ? AND id = ?").run(
        now,
        DEFAULT_FAMILY_ID,
        input.nudgeId
      );
    }
  } else {
    // Undo today's call log so the count decrements cleanly
    db.prepare(
      "DELETE FROM call_logs WHERE family_id = ? AND member_id = ? AND called_at LIKE ?"
    ).run(DEFAULT_FAMILY_ID, input.memberId, `${todayPrefix}%`);

    if (input.nudgeId) {
      db.prepare("UPDATE call_nudges SET called_at = NULL WHERE family_id = ? AND id = ?").run(
        DEFAULT_FAMILY_ID,
        input.nudgeId
      );
    }
    // Restore last_called_at to the latest remaining call log (if any)
    const prevLog = db
      .prepare(
        "SELECT called_at FROM call_logs WHERE family_id = ? AND member_id = ? ORDER BY called_at DESC LIMIT 1"
      )
      .get(DEFAULT_FAMILY_ID, input.memberId) as { called_at: string } | undefined;
    if (prevLog) {
      db.prepare("UPDATE members SET last_called_at = ? WHERE family_id = ? AND id = ?").run(
        prevLog.called_at,
        DEFAULT_FAMILY_ID,
        input.memberId
      );
    }
  }
  emitLiveUpdate("calls");
}

export function saveEpisodeRecord(episode: WeeklyEpisode): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO episodes (id, family_id, week_key, edition_label, title, subtitle, date_label, language, host_name, segments_json, source_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    episode.id,
    DEFAULT_FAMILY_ID,
    getCurrentWeekKey(),
    episode.editionLabel,
    episode.title,
    episode.subtitle,
    episode.dateLabel,
    episode.language,
    episode.hostName,
    JSON.stringify(episode.segments),
    episode.sourceMode,
    episode.createdAt
  );
  emitLiveUpdate("episode");
}

export function insertMemoryRecord(memory: MemoryItem): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO memories (id, family_id, title, year_label, place_label, member_id, image_url, illustration_key, extracted_text, doc_ai_status, interview_prompt_json, story_language, story_transcript, story_translations_json, story_audio_url, created_at, source_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    memory.id,
    DEFAULT_FAMILY_ID,
    memory.title,
    memory.yearLabel,
    memory.placeLabel,
    memory.memberId,
    memory.imageUrl ?? null,
    memory.illustrationKey ?? null,
    memory.extractedText ?? null,
    memory.docAiStatus ?? null,
    JSON.stringify(memory.interviewPrompt),
    memory.storyLanguage ?? null,
    memory.storyTranscript ?? null,
    memory.storyTranslations ? JSON.stringify(memory.storyTranslations) : null,
    memory.storyAudioUrl ?? null,
    memory.createdAt,
    memory.sourceMode
  );
  emitLiveUpdate("memories");
}

export function attachMemoryStoryRecord(
  memoryId: string,
  payload: {
    storyLanguage: SupportedLang;
    storyTranscript: string;
    storyTranslations: Partial<Record<SupportedLang, string>>;
    storyAudioUrl?: string;
    sourceMode: "live" | "demo";
  }
): MemoryItem | null {
  const db = getDb();
  db.prepare(`
    UPDATE memories
    SET story_language = ?, story_transcript = ?, story_translations_json = ?, story_audio_url = ?, source_mode = ?
    WHERE family_id = ? AND id = ?
  `).run(
    payload.storyLanguage,
    payload.storyTranscript,
    JSON.stringify(payload.storyTranslations),
    payload.storyAudioUrl ?? null,
    payload.sourceMode,
    DEFAULT_FAMILY_ID,
    memoryId
  );

  const r = db
    .prepare("SELECT * FROM memories WHERE family_id = ? AND id = ?")
    .get(DEFAULT_FAMILY_ID, memoryId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    title: String(r.title),
    yearLabel: String(r.year_label),
    placeLabel: String(r.place_label),
    memberId: String(r.member_id),
    imageUrl: r.image_url ? String(r.image_url) : undefined,
    illustrationKey: r.illustration_key
      ? (String(r.illustration_key) as MemoryItem["illustrationKey"])
      : undefined,
    extractedText: r.extracted_text ? String(r.extracted_text) : undefined,
    docAiStatus: r.doc_ai_status
      ? (String(r.doc_ai_status) as MemoryItem["docAiStatus"])
      : undefined,
    interviewPrompt: JSON.parse(String(r.interview_prompt_json || "{}")),
    storyLanguage: r.story_language ? (String(r.story_language) as SupportedLang) : undefined,
    storyTranscript: r.story_transcript ? String(r.story_transcript) : undefined,
    storyTranslations: r.story_translations_json
      ? JSON.parse(String(r.story_translations_json))
      : undefined,
    storyAudioUrl: r.story_audio_url ? String(r.story_audio_url) : undefined,
    createdAt: String(r.created_at),
    sourceMode: String(r.source_mode) === "live" ? "live" : "demo",
  };
}

export function updateFamilyName(name: string): FamilyProfile {
  const db = getDb();
  const clean = name.trim().slice(0, 60) || "Our Family Circle";
  db.prepare("UPDATE families SET name = ? WHERE id = ?").run(clean, DEFAULT_FAMILY_ID);
  const r = db.prepare("SELECT * FROM families WHERE id = ?").get(DEFAULT_FAMILY_ID) as Record<
    string,
    string
  >;
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    createdAt: r.created_at,
  };
}

export function updateMember(
  memberId: string,
  input: {
    name?: string;
    relation?: string;
    city?: string;
    phone?: string;
    preferredLang?: SupportedLang;
    targetEveryDays?: number;
    voiceGender?: "female" | "male";
    bio?: string;
  }
): FamilyMember | null {
  const db = getDb();
  const existing = getMemberById(memberId);
  if (!existing) return null;

  const name = input.name?.trim() || existing.name;
  const relation = input.relation?.trim() || existing.relation;
  const city = input.city?.trim() || existing.city;
  const phone = input.phone?.trim() || existing.phone;
  const preferredLang = input.preferredLang || existing.preferredLang;
  const targetEveryDays =
    input.targetEveryDays !== undefined
      ? Math.max(1, Math.min(30, Number(input.targetEveryDays)))
      : existing.targetEveryDays || 4;
  const voiceGender: "female" | "male" =
    input.voiceGender === "male" || input.voiceGender === "female"
      ? input.voiceGender
      : existing.voiceGender || "female";
  const bio = input.bio !== undefined ? input.bio.trim() : existing.bio;
  const avatarInitials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "F")
      .join("") || existing.avatarInitials;

  db.prepare(`
    UPDATE members
    SET name = ?, relation = ?, city = ?, phone = ?, preferred_lang = ?, target_every_days = ?, voice_gender = ?, avatar_initials = ?, bio = ?
    WHERE family_id = ? AND id = ?
  `).run(
    name,
    relation,
    city,
    phone,
    preferredLang,
    targetEveryDays,
    voiceGender,
    avatarInitials,
    bio,
    DEFAULT_FAMILY_ID,
    memberId
  );
  emitLiveUpdate("members");

  return getMemberById(memberId);
}

export function deleteMember(memberId: string): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM members WHERE family_id = ? AND id = ?")
    .run(DEFAULT_FAMILY_ID, memberId);
  if (Number(res.changes) > 0) {
    db.prepare("DELETE FROM call_nudges WHERE family_id = ? AND member_id = ?").run(
      DEFAULT_FAMILY_ID,
      memberId
    );
    return true;
  }
  return false;
}

export function deleteVoiceNote(noteId: string): { deleted: boolean; audioUrl?: string | null } {
  const db = getDb();
  const row = db
    .prepare("SELECT audio_url FROM voice_notes WHERE family_id = ? AND id = ?")
    .get(DEFAULT_FAMILY_ID, noteId) as { audio_url?: string | null } | undefined;
  if (!row) return { deleted: false };

  // Remove any Radar card linked to this deleted voice note so stale cards never linger
  db.prepare("DELETE FROM call_nudges WHERE family_id = ? AND linked_note_id = ?").run(
    DEFAULT_FAMILY_ID,
    noteId
  );
  db.prepare("DELETE FROM voice_notes WHERE family_id = ? AND id = ?").run(
    DEFAULT_FAMILY_ID,
    noteId
  );
  emitLiveUpdate("notes");
  return { deleted: true, audioUrl: row.audio_url ?? null };
}

export function deleteMemory(memoryId: string): {
  deleted: boolean;
  imageUrl?: string | null;
  storyAudioUrl?: string | null;
} {
  const db = getDb();
  const row = db
    .prepare("SELECT image_url, story_audio_url FROM memories WHERE family_id = ? AND id = ?")
    .get(DEFAULT_FAMILY_ID, memoryId) as
    | { image_url?: string | null; story_audio_url?: string | null }
    | undefined;
  if (!row) return { deleted: false };

  db.prepare("DELETE FROM memories WHERE family_id = ? AND id = ?").run(
    DEFAULT_FAMILY_ID,
    memoryId
  );
  return {
    deleted: true,
    imageUrl: row.image_url ?? null,
    storyAudioUrl: row.story_audio_url ?? null,
  };
}

export function getCachedTtsUrl(hash: string): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT audio_url FROM tts_cache WHERE hash = ?")
    .get(hash) as { audio_url: string } | undefined;
  return row?.audio_url ?? null;
}

export function setCachedTtsUrl(
  hash: string,
  language: SupportedLang,
  text: string,
  audioUrl: string
): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO tts_cache (hash, language, text_preview, audio_url, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(hash, language, text.slice(0, 80), audioUrl, new Date().toISOString());
}

export function createReminder(input: {
  memberId: string;
  title: string;
  dueAt: string;
  recurrence?: CallReminder["recurrence"];
  source?: CallReminder["source"];
}): CallReminder {
  const db = getDb();
  const rem: CallReminder = {
    id: `rem-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    memberId: input.memberId,
    title: input.title.trim().slice(0, 140),
    dueAt: input.dueAt,
    recurrence: input.recurrence || "once",
    status: "pending",
    source: input.source || "manual",
    createdAt: new Date().toISOString(),
  };

  db.prepare(`
    INSERT INTO call_reminders (id, family_id, member_id, title, due_at, recurrence, status, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rem.id,
    DEFAULT_FAMILY_ID,
    rem.memberId,
    rem.title,
    rem.dueAt,
    rem.recurrence,
    rem.status,
    rem.source,
    rem.createdAt
  );
  emitLiveUpdate("reminders");
  return rem;
}

export function updateReminder(
  id: string,
  patch: { status?: CallReminder["status"]; dueAt?: string }
): CallReminder | null {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM call_reminders WHERE family_id = ? AND id = ?")
    .get(DEFAULT_FAMILY_ID, id) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const status = patch.status || (String(existing.status) as CallReminder["status"]);
  let dueAt = patch.dueAt || String(existing.due_at);

  // If a recurring reminder is marked done, roll it forward automatically
  const recurrence = String(existing.recurrence) as CallReminder["recurrence"];
  let finalStatus = status;
  if (status === "done" && recurrence !== "once") {
    const next = new Date(dueAt);
    if (recurrence === "daily") next.setDate(next.getDate() + 1);
    if (recurrence === "weekly") next.setDate(next.getDate() + 7);
    dueAt = next.toISOString();
    finalStatus = "pending";
  }

  db.prepare("UPDATE call_reminders SET status = ?, due_at = ? WHERE family_id = ? AND id = ?").run(
    finalStatus,
    dueAt,
    DEFAULT_FAMILY_ID,
    id
  );
  emitLiveUpdate("reminders");

  return {
    id: String(existing.id),
    memberId: String(existing.member_id),
    title: String(existing.title),
    dueAt,
    recurrence,
    status: finalStatus,
    source: String(existing.source) as CallReminder["source"],
    createdAt: String(existing.created_at),
  };
}

export function deleteReminder(id: string): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM call_reminders WHERE family_id = ? AND id = ?")
    .run(DEFAULT_FAMILY_ID, id);
  if (Number(res.changes) > 0) {
    emitLiveUpdate("reminders");
    return true;
  }
  return false;
}

export function attachRecapFollowup(input: {
  memberId: string;
  recapText: string;
  nextHeadline: string;
  nextStarterEn: string;
  nextStarterHi: string;
  nextStarterKn: string;
  followUpDays: number;
  reminderTitle: string;
}): void {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const todayPrefix = nowIso.slice(0, 10);

  // Reuse today's call_logs entry if the user already tapped "Called", so recap doesn't double-count
  const existingToday = db
    .prepare(
      "SELECT id FROM call_logs WHERE family_id = ? AND member_id = ? AND called_at LIKE ? ORDER BY called_at DESC LIMIT 1"
    )
    .get(DEFAULT_FAMILY_ID, input.memberId, `${todayPrefix}%`) as { id: string } | undefined;

  if (existingToday) {
    db.prepare("UPDATE call_logs SET note = ? WHERE id = ?").run(input.recapText, existingToday.id);
  } else {
    db.prepare(
      "INSERT INTO call_logs (id, family_id, member_id, nudge_id, called_at, note) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(`call-${Date.now()}`, DEFAULT_FAMILY_ID, input.memberId, null, nowIso, input.recapText);
  }

  db.prepare("UPDATE members SET last_called_at = ? WHERE family_id = ? AND id = ?").run(
    nowIso,
    DEFAULT_FAMILY_ID,
    input.memberId
  );

  // Update existing Radar card or create one if this recap came from an auto-overdue card
  const starters = {
    "en-IN": [input.nextStarterEn],
    "hi-IN": [input.nextStarterHi],
    "kn-IN": [input.nextStarterKn],
  };

  const upd = db
    .prepare(
      `UPDATE call_nudges
       SET headline = ?, reason = ?, starters_json = ?, called_at = ?
       WHERE family_id = ? AND member_id = ?`
    )
    .run(
      input.nextHeadline,
      `From your last call recap: ${input.recapText.slice(0, 120)}`,
      JSON.stringify(starters),
      nowIso,
      DEFAULT_FAMILY_ID,
      input.memberId
    );

  if (Number(upd.changes) === 0) {
    db.prepare(`
      INSERT INTO call_nudges (id, family_id, member_id, urgency, headline, reason, best_window, starters_json, linked_note_id, called_at, created_at, source_mode)
      VALUES (?, ?, ?, 'calm', ?, ?, 'Logged today', ?, NULL, ?, ?, 'live')
    `).run(
      `recap-nudge-${input.memberId}-${Date.now()}`,
      DEFAULT_FAMILY_ID,
      input.memberId,
      input.nextHeadline,
      `From your last call recap: ${input.recapText.slice(0, 120)}`,
      JSON.stringify(starters),
      nowIso,
      nowIso
    );
  }

  // Schedule the follow-up daily/weekly reminder automatically
  const due = new Date(now);
  due.setDate(due.getDate() + Math.max(1, Math.min(14, input.followUpDays || 3)));
  due.setHours(18, 30, 0, 0);

  createReminder({
    memberId: input.memberId,
    title: input.reminderTitle,
    dueAt: due.toISOString(),
    recurrence: "once",
    source: "recap",
  });
  emitLiveUpdate("calls");
}
