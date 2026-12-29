import crypto from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { emitLiveUpdate } from "./events";
import { decideRadar, type NoteReading, type RadarCard } from "./radar";
import { SEED_EPISODE, SEED_EPISODE_KN, SEED_FAMILY, SEED_MEMORIES, SEED_NOTES } from "./seed";
import type { Session } from "./session";
import { deleteMediaByUrl, getDataRoot } from "./storage";
import type {
  BackendStats,
  CallLogEntry,
  CallRecap,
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
import { eveningFor, isSameLocalDay, isTimeZone, repeatsAround } from "./when";

/**
 * The made-up family that visitors once shared. In a database from before private links it is the only one, and
 * may hold a real family's recordings. Nobody new enters it, and it is never deleted.
 */
export const SAMPLE_FAMILY_ID = "fam-kaapi-default";

// Now each visitor gets a copy of their own. Only this file makes ids that begin like this.
const COPY = "sample-";
const IS_COPY = `kind = 'sample' AND id GLOB '${COPY}*'`;
const HOUR_MS = 3600_000;
const COPY_MS = 24 * HOUR_MS; // how long a copy lasts
const COPIES_A_DAY = 200;
/** What samples may use of Sarvam in 24 hours: one copy, and all of them together. SAMPLE_NOTES_A_DAY changes the 40. */
const SAMPLE_SHARE = {
  notes: { copy: 10, day: 40 },
  characters: { copy: 8000, day: 40_000 },
  memories: { copy: 20, day: Infinity },
  questions: { copy: 20, day: Infinity },
  sample_memories: { copy: 5, day: 20 },
  sample_questions: { copy: 5, day: 20 },
};
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const SAMPLE_ZONE = "Asia/Kolkata"; // all of them live in India

let _db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (_db) return _db;
  const dbPath = path.join(getDataRoot(), "kaapi-and-call.db");
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  initSchema(db);
  seedIfEmpty(db);
  addKannadaShow(db);
  _db = db;
  failInterrupted(db);
  deleteEndedCopies(db);
  return db;
}

// Once per server process, not per module: the dev server reloads this file while notes are running.
const globalForDb = globalThis as unknown as { __kaapiCheckedInterrupted?: boolean };

function failInterrupted(db: DatabaseSync): void {
  if (globalForDb.__kaapiCheckedInterrupted) return;
  globalForDb.__kaapiCheckedInterrupted = true;
  failStartedBefore(db, "9999");
}

const STUCK_AFTER_MS = 5 * 60000; // reading a note takes 285 s at most: see process-note.ts

function failStuck(db: DatabaseSync): void {
  failStartedBefore(db, new Date(Date.now() - STUCK_AFTER_MS).toISOString());
}

/** Notes and recaps the server stopped reading. The recording is safe, so they offer Try again. */
function failStartedBefore(db: DatabaseSync, cutoff: string): void {
  for (const [table, topic] of [["voice_notes", "notes"], ["recaps", "calls"]] as const) {
    try {
      const stopped = db
        .prepare(
          `UPDATE ${table} SET status = 'failed', fail_reason = 'interrupted'
           WHERE status = 'processing' AND COALESCE(processing_started_at, created_at) < ?
           RETURNING family_id`
        )
        .all(cutoff) as Array<{ family_id: string }>;
      new Set(stopped.map((r) => r.family_id)).forEach((familyId) => emitLiveUpdate(familyId, topic));
    } catch (err) {
      // The family's data must still load. The next read tries again.
      console.error(`Stuck ${topic} could not be marked interrupted:`, err);
    }
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS families (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      kind TEXT NOT NULL
    );

    -- One row per working private link. Resetting a link deletes the person's rows.
    CREATE TABLE IF NOT EXISTS links (
      token_hash TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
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

    -- The old AI-written cards. Nothing reads or adds to them: Radar is worked out in radar.ts.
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

    -- What was said about a call afterwards. A call can have more than one.
    CREATE TABLE IF NOT EXISTS recaps (
      id TEXT PRIMARY KEY,
      family_id TEXT NOT NULL,
      call_id TEXT NOT NULL,
      text TEXT NOT NULL,
      audio_url TEXT,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,
      fail_reason TEXT,
      processing_started_at TEXT NOT NULL,
      FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
      FOREIGN KEY (call_id) REFERENCES call_logs(id) ON DELETE CASCADE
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
      family_id TEXT NOT NULL,
      language TEXT NOT NULL,
      text_preview TEXT NOT NULL,
      audio_url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- What samples used of Sarvam, and real families' memory readings. A row stays when its note or its family is deleted, because it was paid for.
    CREATE TABLE IF NOT EXISTS sample_costs (
      family_id TEXT NOT NULL,
      at TEXT NOT NULL,
      what TEXT NOT NULL, -- 'notes', 'characters' or 'memories'
      amount INTEGER NOT NULL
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
  // Before private links there was one family, the sample's, so every older row is its own
  for (const column of [
    "families ADD COLUMN kind TEXT NOT NULL DEFAULT 'sample'",
    `tts_cache ADD COLUMN family_id TEXT NOT NULL DEFAULT '${SAMPLE_FAMILY_ID}'`,
    "members ADD COLUMN timezone TEXT NOT NULL DEFAULT ''",
    "members ADD COLUMN country TEXT NOT NULL DEFAULT ''",
    "members ADD COLUMN role TEXT NOT NULL DEFAULT ''",
    "members ADD COLUMN added_at TEXT NOT NULL DEFAULT ''",
    // Every call logged before this was one where they spoke
    "call_logs ADD COLUMN outcome TEXT NOT NULL DEFAULT 'spoke'",
    "call_logs ADD COLUMN caller_id TEXT NOT NULL DEFAULT ''",
    "call_reminders ADD COLUMN caller_id TEXT NOT NULL DEFAULT ''", // whose recap it came from
    "voice_notes ADD COLUMN sender_id TEXT NOT NULL DEFAULT ''", // whose link sent it. member_id is who speaks.
    "voice_notes ADD COLUMN heard_by_json TEXT NOT NULL DEFAULT '[]'", // member IDs who tapped Heard
    "memories ADD COLUMN story_id TEXT", // made on the phone, so a story sent twice is saved once
  ]) {
    try {
      db.exec(`ALTER TABLE ${column};`);
    } catch {
      // Column already exists
    }
  }
  try {
    // Empty for a note nobody has judged. It counts as asking for a call.
    db.exec("ALTER TABLE voice_notes ADD COLUMN reading_json TEXT;");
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
  if (db.prepare("SELECT 1 FROM families WHERE id = ?").get(SAMPLE_FAMILY_ID)) return;
  insertSample(db, SAMPLE_FAMILY_ID, "");
  insertEpisode(db, SAMPLE_FAMILY_ID, SEED_EPISODE);
}

/** One sample family. `own` goes in front of every id in it, so that two of them share none. */
function insertSample(db: DatabaseSync, familyId: string, own: string): void {
  db.prepare(
    "INSERT INTO families (id, code, name, created_at, kind) VALUES (?, ?, 'Sample family', ?, 'sample')"
  ).run(familyId, crypto.randomUUID(), ago(0));

  const insertMember = db.prepare(`
    INSERT INTO members (id, family_id, name, relation, city, phone, preferred_lang, avatar_initials, accent_color, bio, last_called_at, target_every_days, voice_gender, timezone, country)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN')
  `);
  for (const m of SEED_FAMILY) {
    insertMember.run(
      own + m.id,
      familyId,
      m.name,
      m.relation,
      m.city,
      m.phone,
      m.preferredLang,
      m.avatarInitials,
      m.accentColor,
      m.bio,
      ago(m.lastCalledDaysAgo * 24 * HOUR_MS),
      m.targetEveryDays ?? 4,
      m.voiceGender ?? "female",
      SAMPLE_ZONE
    );
  }

  const insertNote = db.prepare(`
    INSERT INTO voice_notes (id, family_id, member_id, created_at, duration_sec, language, original_transcript, english_summary, translations_json, mood, urgency, source_label, audio_url, source_mode, reading_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const n of SEED_NOTES) {
    insertNote.run(
      own + n.id,
      familyId,
      own + n.memberId,
      ago(n.hoursAgo * HOUR_MS),
      n.durationSec ?? 0,
      n.language,
      n.originalTranscript,
      n.englishSummary,
      JSON.stringify(n.translations),
      n.mood,
      n.urgency,
      n.sourceLabel,
      n.audioUrl ?? null,
      n.sourceMode,
      JSON.stringify(n.reading)
    );
  }

  const insertMem = db.prepare(`
    INSERT INTO memories (id, family_id, title, year_label, place_label, member_id, image_url, illustration_key, extracted_text, doc_ai_status, interview_prompt_json, story_language, story_transcript, story_translations_json, story_audio_url, created_at, source_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const mem of SEED_MEMORIES) {
    insertMem.run(
      own + mem.id,
      familyId,
      mem.title,
      mem.yearLabel,
      mem.placeLabel,
      own + mem.memberId,
      null,
      mem.illustrationKey ?? null,
      mem.extractedText ?? null,
      mem.docAiStatus ?? null,
      JSON.stringify(mem.interviewPrompt),
      mem.storyLanguage ?? null,
      mem.storyTranscript ?? null,
      mem.storyTranslations ? JSON.stringify(mem.storyTranslations) : null,
      null,
      ago(mem.hoursAgo * HOUR_MS),
      mem.sourceMode
    );
  }

  insertSampleReminders(db, familyId, own);
}

const ENDED = `${IS_COPY} AND created_at < ?`;

/**
 * Deletes the copies that ended, with their files. Nothing else can match: a real family's kind isn't 'sample',
 * and the old shared one's id doesn't begin like a copy's. A file that anybody else uses stays.
 * It waits 10 minutes after the end, so a note that was just arriving or being read is finished with first.
 */
function deleteEndedCopies(db: DatabaseSync): void {
  const end = ago(COPY_MS + 10 * 60_000);
  try {
    const files = db
      .prepare(
        `WITH ended AS (SELECT id FROM families WHERE ${ENDED}),
         used AS (
           SELECT family_id, audio_url AS url FROM voice_notes
           UNION ALL SELECT family_id, audio_url FROM recaps
           UNION ALL SELECT family_id, image_url FROM memories
           UNION ALL SELECT family_id, story_audio_url FROM memories
           UNION ALL SELECT family_id, audio_url FROM tts_cache
         )
         SELECT DISTINCT url FROM used mine
         WHERE url IS NOT NULL AND family_id IN ended
           AND NOT EXISTS (SELECT 1 FROM used u WHERE u.url = mine.url AND u.family_id NOT IN ended)
           AND NOT EXISTS (SELECT 1 FROM episodes e WHERE instr(e.segments_json, mine.url) > 0 AND e.family_id NOT IN ended)`
      )
      .all(end) as { url: string }[];
    files.forEach(({ url }) => deleteMediaByUrl(url)); // before the rows, so a crash in between leaves none behind
    db.prepare(`DELETE FROM tts_cache WHERE family_id IN (SELECT id FROM families WHERE ${ENDED})`).run(end);
    db.prepare(`DELETE FROM families WHERE ${ENDED}`).run(end); // and with it every row that names it
  } catch (err) {
    console.error("Ended samples could not be deleted:", err instanceof Error ? err.name : err); // the next visitor tries again
  }
}

/**
 * The sample's Kannada show, which came after some databases were made. Added once: user_version remembers
 * that, so one that was deleted doesn't come back with the next restart.
 */
function addKannadaShow(db: DatabaseSync): void {
  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) >= 1) return;
  if (!db.prepare("SELECT 1 FROM episodes WHERE id = ?").get(SEED_EPISODE_KN.id)) {
    // Just behind the newest show, so that one still opens first
    const newest = db.prepare("SELECT MAX(created_at) AS at FROM episodes WHERE family_id = ?").get(SAMPLE_FAMILY_ID)?.at;
    const createdAt = newest ? new Date(Date.parse(String(newest)) - 1).toISOString() : SEED_EPISODE_KN.createdAt;
    insertEpisode(db, SAMPLE_FAMILY_ID, { ...SEED_EPISODE_KN, createdAt });
  }
  db.exec("PRAGMA user_version = 1");
}

function insertSampleReminders(db: DatabaseSync, familyId: string, own: string): void {
  const now = new Date();
  const at = (days: number, hour: number, minute: number) =>
    new Date(eveningFor(SAMPLE_ZONE, days, now).getTime() + (hour * 60 + minute - (18 * 60 + 30)) * 60000);
  const next = (hour: number, minute: number) => (at(0, hour, minute) < now ? at(1, hour, minute) : at(0, hour, minute));
  const isSunday = (date: Date) =>
    new Intl.DateTimeFormat("en", { timeZone: SAMPLE_ZONE, weekday: "short" }).format(date) === "Sun";
  const sundayMorning = [1, 2, 3, 4, 5, 6, 7].map((days) => at(days, 10, 0)).find(isSunday)!;

  const insertRem = db.prepare(`
    INSERT INTO call_reminders (id, family_id, member_id, title, due_at, recurrence, status, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', 'auto', ?)
  `);
  for (const [id, memberId, title, due, recurrence] of [
    ["rem-ajji-evening", "ajji", "Ask Ajji if the dizziness has stopped", next(18, 30), "once"],
    ["rem-papa-night", "papa", "Pick the dupatta colour with Papa", next(21, 15), "once"],
    ["rem-sunday-ritual", "amma", "Weekly Kaapi & Call: listen to Sunday Radio together", sundayMorning, "weekly"],
  ] as const) {
    insertRem.run(own + id, familyId, own + memberId, title, due.toISOString(), recurrence, now.toISOString());
  }
}

/** The two shows, the same for every copy, so nothing of them is stored in one. Only who a part is about is its own. */
const sampleShows = (own: string): WeeklyEpisode[] =>
  [SEED_EPISODE, SEED_EPISODE_KN].map((show) => ({
    ...show,
    segments: show.segments.map((part) => (part.memberId ? { ...part, memberId: own + part.memberId } : part)),
  }));

type StoredReading = NoteReading & Pick<VoiceNote, "quoteTranslations">;
const readingOf = (r: Record<string, unknown>): StoredReading | null =>
  r.reading_json ? JSON.parse(String(r.reading_json)) : null;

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
    quoteTranslations: readingOf(r)?.quoteTranslations ?? {},
    heardBy: (() => {
      try {
        const parsed = JSON.parse(String(r.heard_by_json || "[]"));
        return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
      } catch {
        return [];
      }
    })(),
  };
}

function rowToRecap(r: Record<string, unknown>): CallRecap {
  return {
    id: String(r.id),
    text: String(r.text),
    audioUrl: r.audio_url ? String(r.audio_url) : undefined,
    createdAt: String(r.created_at),
    triedAt: String(r.processing_started_at),
    status: String(r.status) as CallRecap["status"],
    failReason: r.fail_reason ? (String(r.fail_reason) as CallRecap["failReason"]) : undefined,
  };
}

/**
 * When anyone in the family last spoke to them, or null. Always worked out from the calls, so undoing one
 * brings back exactly what was there. last_called_at only holds what was known before calls were logged:
 * it never changes, and equals added_at for someone who hadn't been called.
 */
function lastSpokeAt(r: Record<string, unknown>): string | null {
  const known = [r.last_called_at === r.added_at ? null : r.last_called_at, r.last_spoke];
  return (known.filter(Boolean) as string[]).sort().at(-1) ?? null;
}

function rowToMember(r: Record<string, unknown>): FamilyMember {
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
    lastCalledDaysAgo: daysSinceIso(lastSpokeAt(r) ?? String(r.last_called_at)),
    neverCalled: lastSpokeAt(r) === null,
    targetEveryDays: Number(r.target_every_days || 4),
    voiceGender: String(r.voice_gender) === "male" ? "male" : "female",
    timezone: String(r.timezone),
    country: String(r.country),
    role: String(r.role) as FamilyMember["role"],
    hasLink: Boolean(r.has_link),
  };
}

const SELECT_MEMBER = `SELECT m.*, EXISTS (
    SELECT 1 FROM links l WHERE l.member_id = m.id AND l.family_id = m.family_id
  ) AS has_link, (
    SELECT MAX(c.called_at) FROM call_logs c
    WHERE c.member_id = m.id AND c.family_id = m.family_id AND c.outcome = 'spoke'
  ) AS last_spoke FROM members m WHERE m.family_id = ?`;

const memberRows = (familyId: string) =>
  getDb().prepare(`${SELECT_MEMBER} ORDER BY m.rowid ASC`).all(familyId) as Array<Record<string, unknown>>;

export function getMembers(familyId: string): FamilyMember[] {
  return memberRows(familyId).map(rowToMember);
}

/** When a reminder was last due. One that repeats comes round again even if nobody ticked it off. */
function rowToMemory(r: Record<string, unknown>): MemoryItem {
  const text = (value: unknown) => (value ? String(value) : undefined);
  return {
    id: String(r.id),
    title: String(r.title),
    yearLabel: String(r.year_label),
    placeLabel: String(r.place_label),
    memberId: String(r.member_id),
    imageUrl: text(r.image_url),
    illustrationKey: text(r.illustration_key) as MemoryItem["illustrationKey"],
    extractedText: text(r.extracted_text),
    docAiStatus: text(r.doc_ai_status) as MemoryItem["docAiStatus"],
    interviewPrompt: JSON.parse(String(r.interview_prompt_json || "{}")),
    storyLanguage: text(r.story_language) as SupportedLang | undefined,
    storyTranscript: text(r.story_transcript),
    storyTranslations: r.story_translations_json ? JSON.parse(String(r.story_translations_json)) : undefined,
    storyAudioUrl: text(r.story_audio_url),
    storyId: text(r.story_id),
    createdAt: String(r.created_at),
    sourceMode: String(r.source_mode) === "live" ? "live" : "demo",
  };
}

function lastDue(reminder: CallReminder, now: Date, timeZone?: string): string {
  const due = new Date(reminder.dueAt);
  // Not due yet, or no date at all. The day after the last date there is doesn't exist, so don't ask for it.
  if (reminder.recurrence === "once" || !(due <= now)) return reminder.dueAt;
  return repeatsAround(due, reminder.recurrence === "daily" ? 1 : 7, now, timeZone)[0].toISOString();
}

// Before recaps had their own table, a recap where nothing was heard was saved as this sentence, and a
// follow-up was made from it. Nobody said any of it, so the rows stay but are never shown.
const madeUpRecap = (name: string) => `Caught up warmly with ${name} — schedule a friendly follow-up check-in.`;
const isMadeUpRecap = (note: unknown) => /^Caught up warmly with .+ — schedule a friendly follow-up check-in\.$/.test(String(note));

/** Rebuilds the old title from the name in it, so only that exact title matches. */
function isMadeUpTitle(title: string): boolean {
  const start = "Follow up with ";
  const end = title.indexOf(": Caught up warmly with ");
  if (!title.startsWith(start) || end < 0) return false;
  const name = title.slice(start.length, end);
  return title === `${start}${name}: ${madeUpRecap(name).slice(0, 60)}`.trim().slice(0, 140);
}

/** Everything the family's phones show. With `me`, Radar and its counts leave that person out. */
export function getFullState(familyId: string, me?: string): {
  family: FamilyProfile;
  members: FamilyMember[];
  notes: VoiceNote[];
  radar: RadarCard[];
  reminders: CallReminder[];
  callLogs: CallLogEntry[];
  episodes: WeeklyEpisode[];
  memories: MemoryItem[];
  stats: BackendStats;
} {
  const db = getDb();
  failStuck(db);

  const famRow = db
    .prepare("SELECT * FROM families WHERE id = ?")
    .get(familyId) as Record<string, string>;
  const family: FamilyProfile = {
    id: famRow.id,
    name: famRow.name,
    createdAt: famRow.created_at,
  };

  const people = memberRows(familyId);
  const members = people.map(rowToMember);
  const others = members.filter((m) => m.id !== me);

  // ponytail: reads every note of the family each time. Leave out the ones before the last call if a
  // family ever has thousands.
  const noteRows = db
    .prepare("SELECT * FROM voice_notes WHERE family_id = ? ORDER BY created_at DESC")
    .all(familyId) as Array<Record<string, unknown>>;

  const epRows = db
    .prepare("SELECT * FROM episodes WHERE family_id = ? ORDER BY created_at DESC LIMIT 12")
    .all(familyId) as Array<Record<string, unknown>>;
  const isCopy = famRow.kind === "sample" && familyId.startsWith(COPY);
  const episodes: WeeklyEpisode[] = isCopy ? sampleShows(`${familyId}-`) : epRows.map((r) => ({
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
    .all(familyId) as Array<Record<string, unknown>>;
  const memories = memRows.map(rowToMemory);

  const recapRows = db
    .prepare("SELECT * FROM recaps WHERE family_id = ? ORDER BY created_at ASC")
    .all(familyId) as Array<Record<string, unknown>>;
  const logRows = db
    .prepare(
      `SELECT * FROM call_logs WHERE family_id = ?1 AND (
         id IN (SELECT id FROM call_logs WHERE family_id = ?1 ORDER BY called_at DESC LIMIT 30)
         -- Older ones too while their recap needs someone, or its recording could never be reached.
         -- And for an hour after, so its words are seen when they arrive. callsToList has the same rule.
         OR id IN (SELECT call_id FROM recaps WHERE family_id = ?1 AND (status <> 'ready' OR processing_started_at > ?2))
       ) ORDER BY called_at DESC`
    )
    .all(familyId, new Date(Date.now() - 3600_000).toISOString()) as Array<Record<string, unknown>>;
  const callLogs: CallLogEntry[] = logRows.map((r) => {
    const recaps = recapRows.filter((recap) => recap.call_id === r.id).map(rowToRecap);
    return {
      id: String(r.id),
      memberId: String(r.member_id),
      callerId: String(r.caller_id),
      outcome: String(r.outcome) as CallLogEntry["outcome"],
      calledAt: String(r.called_at),
      // A call from before recaps had their own table keeps its words in `note`
      note: [isMadeUpRecap(r.note) ? null : r.note, ...recaps.map((recap) => recap.text)].filter(Boolean).join("\n") || undefined,
      recaps,
    };
  });

  const madeUpCalls = (
    db
      .prepare("SELECT member_id, called_at, note FROM call_logs WHERE family_id = ? AND note LIKE 'Caught up warmly with %'")
      .all(familyId) as Array<Record<string, unknown>>
  ).filter((c) => isMadeUpRecap(c.note));
  // With a key, the AI wrote the title from the made-up sentence. The call and it were saved in one go.
  const fromMadeUp = (r: Record<string, unknown>) =>
    r.source === "recap" &&
    (isMadeUpTitle(String(r.title)) ||
      madeUpCalls.some((c) => {
        const after = Date.parse(String(r.created_at)) - Date.parse(String(c.called_at));
        return c.member_id === r.member_id && after >= 0 && after < 1000;
      }));
  const remRows = (
    db
      .prepare(
        `SELECT * FROM call_reminders WHERE family_id = ?
           AND member_id IS NOT ?
         ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'snoozed' THEN 1 ELSE 2 END, due_at ASC`
      )
      .all(familyId, me ?? null) as Array<Record<string, unknown>>
  )
    .filter((r) => !fromMadeUp(r))
    .slice(0, 40);
  const reminders: CallReminder[] = remRows.map((r) => ({
    id: String(r.id),
    memberId: String(r.member_id),
    title: String(r.title),
    dueAt: String(r.due_at),
    recurrence: String(r.recurrence) as CallReminder["recurrence"],
    status: String(r.status) as CallReminder["status"],
    source: String(r.source) as CallReminder["source"],
    callerId: String(r.caller_id),
    createdAt: String(r.created_at),
  }));

  const now = new Date(); // after the calls are loaded, or a call made just now would look like the future
  const radar = decideRadar({
    me: me ?? "",
    now,
    members: people.map((r) => ({
      id: String(r.id),
      everyDays: Number(r.target_every_days || 4),
      addedAt: String(r.added_at),
    })),
    notes: noteRows.map((r) => ({
      id: String(r.id),
      memberId: String(r.member_id),
      createdAt: String(r.created_at),
      status: String(r.status) as VoiceNote["status"],
      transcript: String(r.original_transcript),
      reading: readingOf(r),
    })),
    calls: people.flatMap((r) => {
      const at = lastSpokeAt(r);
      return at ? [{ memberId: String(r.id), at, outcome: "spoke" as const }] : [];
    }),
    followUps: reminders.map((r) => ({
      id: r.id,
      memberId: r.memberId,
      dueAt: lastDue(r, now, members.find((m) => m.id === r.memberId)?.timezone),
      done: r.status === "done",
    })),
  });

  // The newest 50, and any older one that is on a card
  const onRadar = new Set(radar.flatMap((card) => [card.noteId, ...card.more.map((m) => m.noteId)]));
  const notes: VoiceNote[] = noteRows
    .filter((r, i) => i < 50 || onRadar.has(String(r.id)))
    .map((r) => ({ ...rowToNote(r), urgency: onRadar.has(String(r.id)) ? "today" : "calm" }));

  const sevenDaysAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
  const callsWeekRow = db
    .prepare("SELECT COUNT(*) as cnt FROM call_logs WHERE family_id = ? AND called_at >= ? AND outcome = 'spoke'")
    .get(familyId, sevenDaysAgo) as { cnt: number };
  // My own today. With no time zone, only what is already due.
  const myZone = members.find((m) => m.id === me)?.timezone;
  const pendingRemindersToday = reminders.filter((r) => {
    const due = new Date(r.dueAt);
    if (r.status !== "pending" || Number.isNaN(due.getTime())) return false;
    return due <= now || (isTimeZone(myZone) && isSameLocalDay(due, now, myZone));
  }).length;

  const stats: BackendStats = {
    totalNotes: notes.length,
    callsThisWeek: Number(callsWeekRow.cnt),
    membersReachedThisWeek: people.filter((r) => r.id !== me && (lastSpokeAt(r) ?? "") >= sevenDaysAgo).length,
    totalMembers: others.length,
    pendingRemindersToday,
  };

  return {
    family,
    members,
    notes,
    radar,
    reminders,
    callLogs,
    episodes,
    memories,
    stats,
  };
}

/** Starts a real family with one person in it, who can call. Only what they told us is saved. */
export function createFamily(input: {
  name: string;
  memberName: string;
  preferredLang: SupportedLang;
  timezone: string;
}): { familyId: string; memberId: string } {
  const familyId = crypto.randomUUID();
  // `code` is left over from before private links. Nothing reads it, but the column needs a value.
  getDb()
    .prepare("INSERT INTO families (id, code, name, created_at, kind) VALUES (?, ?, ?, ?, 'real')")
    .run(familyId, crypto.randomUUID(), input.name, new Date().toISOString());
  const member = insertMember(familyId, {
    name: input.memberName,
    preferredLang: input.preferredLang,
    timezone: input.timezone,
    role: "caller",
  });
  return { familyId, memberId: member.id };
}

/** A sample family of the visitor's own, in which they are Diya. Null once a day's copies have been made. */
export function createSampleCopy(): { familyId: string; memberId: string } | null {
  const db = getDb();
  deleteEndedCopies(db);
  const { made } = db
    .prepare(`SELECT COUNT(*) AS made FROM families WHERE ${IS_COPY} AND created_at >= ?`)
    .get(ago(24 * HOUR_MS)) as { made: number };
  if (made >= COPIES_A_DAY) return null;

  const familyId = COPY + crypto.randomUUID();
  db.exec("BEGIN");
  try {
    insertSample(db, familyId, `${familyId}-`);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return { familyId, memberId: `${familyId}-diya` };
}

/** Counts what a sample is about to use. If it is too much it counts nothing, and says whose share is used up. */
export function spendInSample(familyId: string, what: keyof typeof SAMPLE_SHARE, amount: number): "copy" | "day" | null {
  const db = getDb();
  db.prepare("DELETE FROM sample_costs WHERE at < ?").run(ago(24 * HOUR_MS));
  const used = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS day, COALESCE(SUM(CASE WHEN family_id = ? THEN amount END), 0) AS copy
       FROM sample_costs WHERE what = ?`
    )
    .get(familyId, what) as { day: number; copy: number };
  const share = { ...SAMPLE_SHARE[what] };
  const set = process.env.SAMPLE_NOTES_A_DAY?.trim();
  if (what === "notes" && set && Number(set) >= 0) share.day = Number(set);
  if (used.copy + amount > share.copy) return "copy";
  if (used.day + amount > share.day) return "day";
  db.prepare("INSERT INTO sample_costs (family_id, at, what, amount) VALUES (?, ?, ?, ?)").run(familyId, ago(0), what, amount);
  return null;
}

/** What the database says, whatever a request claims. */
export const isSampleFamily = (familyId: string): boolean =>
  getDb().prepare("SELECT 1 FROM families WHERE id = ? AND kind = 'sample'").get(familyId) !== undefined;

/** A sample's token says that it is one, so that its visitor can still be told it ended once it is deleted. */
export const isSampleToken = (token: string) => token.startsWith(COPY);

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

function insertLink(db: DatabaseSync, familyId: string, memberId: string): string {
  const token = (familyId.startsWith(COPY) ? COPY : "") + crypto.randomBytes(32).toString("base64url");
  // Copied from the person's own row, so nobody can get a link into a family they aren't in
  const added = db
    .prepare(
      `INSERT INTO links (token_hash, family_id, member_id, created_at)
       SELECT ?, family_id, id, ? FROM members WHERE family_id = ? AND id = ?`
    )
    .run(hashToken(token), new Date().toISOString(), familyId, memberId);
  if (Number(added.changes) === 0) throw new Error("That person isn't in this family");
  return token;
}

/** Sets what the person can do and returns a new token. It can't be read again: only its hash is kept. */
export function createLink(familyId: string, memberId: string, role: Session["role"]): string {
  const db = getDb();
  db.prepare("UPDATE members SET role = ? WHERE family_id = ? AND id = ?").run(role, familyId, memberId);
  const token = insertLink(db, familyId, memberId);
  emitLiveUpdate(familyId, "members");
  return token;
}

/** Cancels every link this person has and returns a new token. */
export function resetLink(familyId: string, memberId: string): string {
  const db = getDb();
  db.prepare("DELETE FROM links WHERE family_id = ? AND member_id = ?").run(familyId, memberId);
  const token = insertLink(db, familyId, memberId);
  emitLiveUpdate(familyId, "members"); // open live updates check their link again, and stop
  return token;
}

/** Whose link this is, or null if it was reset, its person was removed, its sample ended, or it never existed. */
export function sessionForToken(token: string): Session | null {
  const r = getDb()
    .prepare(
      `SELECT l.family_id, l.member_id, m.role, f.kind FROM links l
       JOIN members m ON m.id = l.member_id AND m.family_id = l.family_id
       JOIN families f ON f.id = l.family_id
       WHERE l.token_hash = ? AND m.role IN ('caller', 'elder')
         AND l.family_id NOT IN (SELECT id FROM families WHERE ${ENDED})`
    )
    .get(hashToken(token), ago(COPY_MS)) as Record<string, string> | undefined;
  return r
    ? {
        familyId: r.family_id,
        memberId: r.member_id,
        role: r.role as Session["role"],
        kind: r.kind === "sample" ? "sample" : "real",
      }
    : null;
}

/** The owner of the sample's own words read aloud. They are the same for every copy, so they are made once. */
export const SHARED_CLIPS = "shared-sample-clips";

/** True only if one of this family's own notes, recaps, photos, stories or AI clips uses the file. Samples also share some clips. */
export function mediaBelongsTo(familyId: string, url: string): boolean {
  return Boolean(
    getDb()
      .prepare(
        `SELECT 1 FROM voice_notes WHERE family_id = ?1 AND audio_url = ?2
         UNION ALL SELECT 1 FROM recaps WHERE family_id = ?1 AND audio_url = ?2
         UNION ALL SELECT 1 FROM memories WHERE family_id = ?1 AND (image_url = ?2 OR story_audio_url = ?2)
         UNION ALL SELECT 1 FROM tts_cache WHERE family_id = ?1 AND audio_url = ?2
         UNION ALL SELECT 1 FROM tts_cache WHERE family_id = '${SHARED_CLIPS}' AND audio_url = ?2
           AND EXISTS (SELECT 1 FROM families WHERE id = ?1 AND kind = 'sample')
         LIMIT 1`
      )
      .get(familyId, url)
  );
}

export function insertMember(familyId: string, input: {
  name: string;
  relation?: string;
  city?: string;
  phone?: string;
  preferredLang: SupportedLang;
  targetEveryDays?: number;
  voiceGender?: "female" | "male";
  bio?: string;
  timezone?: string;
  country?: string;
  role?: FamilyMember["role"];
}): FamilyMember {
  const db = getDb();
  const id = crypto.randomUUID();
  const initials = input.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "F")
    .join("");
  const palette = ["#C2522D", "#2F6B55", "#8C5E2A", "#5C4D7D", "#3E6B89"];
  const accentColor = palette[Math.floor(Math.random() * palette.length)];
  // Until the first call, "last called" is the day they were added, so an overdue call has a day to count from
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO members (id, family_id, name, relation, city, phone, preferred_lang, avatar_initials, accent_color, bio, last_called_at, added_at, target_every_days, voice_gender, timezone, country, role)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    familyId,
    input.name.trim(),
    input.relation?.trim() ?? "",
    input.city?.trim() ?? "",
    input.phone?.trim() ?? "",
    input.preferredLang,
    initials || "FM",
    accentColor,
    input.bio?.trim() ?? "",
    now,
    now,
    Math.max(1, Math.min(30, Number(input.targetEveryDays || 4))),
    input.voiceGender === "male" ? "male" : "female",
    input.timezone ?? "",
    input.country ?? "",
    input.role ?? ""
  );
  emitLiveUpdate(familyId, "members");
  return getMemberById(familyId, id)!;
}

export function getMemberById(familyId: string, memberId: string): FamilyMember | null {
  const r = getDb().prepare(`${SELECT_MEMBER} AND m.id = ?`).get(familyId, memberId);
  return r ? rowToMember(r as Record<string, unknown>) : null;
}

/** False if the id is taken: this note was already saved, or it is somebody else's id. */
export function insertPendingNote(familyId: string, note: VoiceNote, senderId = ""): boolean {
  const added = getDb().prepare(`
    INSERT INTO voice_notes (id, family_id, member_id, created_at, duration_sec, language, original_transcript, english_summary, translations_json, mood, urgency, source_label, audio_url, source_mode, status, processing_started_at, sender_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?, ?) ON CONFLICT(id) DO NOTHING
  `).run(
    note.id,
    familyId,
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
    new Date().toISOString(),
    senderId
  );
  if (Number(added.changes) === 0) return false;
  emitLiveUpdate(familyId, "notes");
  return true;
}

/** Only for the person who sent it. To anyone else it doesn't exist. */
export function getNoteSentBy(familyId: string, senderId: string, id: string): VoiceNote | null {
  const r = getDb()
    .prepare("SELECT * FROM voice_notes WHERE family_id = ? AND sender_id = ? AND id = ?")
    .get(familyId, senderId, id) as Record<string, unknown> | undefined;
  return r ? rowToNote(r) : null;
}

export function getVoiceNote(familyId: string, id: string): VoiceNote | null {
  const r = getDb()
    .prepare("SELECT * FROM voice_notes WHERE family_id = ? AND id = ?")
    .get(familyId, id) as Record<string, unknown> | undefined;
  return r ? rowToNote(r) : null;
}

/** Saves what was read. A note deleted or restarted in the meantime matches no row, so nothing changes. */
export function finishVoiceNote(familyId: string, note: VoiceNote, reading: NoteReading | null): void {
  const stored: StoredReading | null = reading && { ...reading, quoteTranslations: note.quoteTranslations };
  const saved = getDb()
    .prepare(
      `UPDATE voice_notes
       SET status = 'ready', fail_reason = NULL, language = ?, original_transcript = ?, english_summary = ?, translations_json = ?, mood = ?, reading_json = ?
       WHERE family_id = ? AND id = ? AND status = 'processing'
         AND processing_started_at IS COALESCE(?, processing_started_at)`
    )
    .run(
      note.language,
      note.originalTranscript,
      note.englishSummary,
      JSON.stringify(note.translations),
      note.mood,
      stored && JSON.stringify(stored),
      familyId,
      note.id,
      note.processingStartedAt ?? null
    );
  if (Number(saved.changes) > 0) emitLiveUpdate(familyId, "notes");
}

// startedAt names the try that failed, so a late one can't fail a newer one
export function failVoiceNote(
  familyId: string,
  id: string,
  reason: NonNullable<VoiceNote["failReason"]>,
  startedAt?: string
): void {
  const failed = getDb()
    .prepare(
      `UPDATE voice_notes SET status = 'failed', fail_reason = ?
       WHERE family_id = ? AND id = ? AND status = 'processing'
         AND processing_started_at IS COALESCE(?, processing_started_at)`
    )
    .run(reason, familyId, id, startedAt ?? null);
  if (Number(failed.changes) > 0) emitLiveUpdate(familyId, "notes");
}

// Only a failed or stuck note can restart, so a double tap starts it once. `may` is asked only when it would.
export function restartVoiceNote(familyId: string, id: string, may: () => boolean = () => true): boolean {
  const db = getDb();
  failStuck(db);
  if (getVoiceNote(familyId, id)?.status !== "failed" || !may()) return false;
  const res = db
    .prepare(
      `UPDATE voice_notes SET status = 'processing', fail_reason = NULL, processing_started_at = ?
       WHERE family_id = ? AND id = ? AND status = 'failed'`
    )
    .run(new Date().toISOString(), familyId, id);
  if (Number(res.changes) === 0) return false;
  emitLiveUpdate(familyId, "notes");
  return true;
}

/**
 * One call, by the person whose link is open. Returns its id, for undo and the recap. `id` is made on the
 * phone, so a second tap after a lost answer is the same call, with the button that was tapped last.
 */
export function logCall(
  familyId: string,
  callerId: string,
  memberId: string,
  outcome: CallLogEntry["outcome"],
  id: string = crypto.randomUUID()
): string {
  const saved = getDb()
    .prepare(
      `INSERT INTO call_logs (id, family_id, member_id, called_at, outcome, caller_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         -- One with a recap stays "spoke", or its recording could never be reached
         outcome = CASE WHEN EXISTS (SELECT 1 FROM recaps r WHERE r.call_id = call_logs.id) THEN outcome ELSE excluded.outcome END
       WHERE family_id = excluded.family_id AND member_id = excluded.member_id AND caller_id = excluded.caller_id`
    )
    .run(id, familyId, memberId, new Date().toISOString(), outcome, callerId);
  if (Number(saved.changes) === 0) return logCall(familyId, callerId, memberId, outcome); // somebody else's id
  emitLiveUpdate(familyId, "calls");
  return id;
}

/** Takes back a call I logged. One with a recap stays, or its recording would go too. */
export function undoCall(familyId: string, callerId: string, callId: string): "undone" | "missing" | "has_recap" {
  const db = getDb();
  const mine = db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM recaps r WHERE r.call_id = c.id) AS has_recap FROM call_logs c
       WHERE c.family_id = ? AND c.caller_id = ? AND c.id = ?`
    )
    .get(familyId, callerId, callId) as { has_recap: number } | undefined;
  if (!mine) return "missing";
  if (mine.has_recap) return "has_recap";
  db.prepare("DELETE FROM call_logs WHERE family_id = ? AND id = ?").run(familyId, callId);
  emitLiveUpdate(familyId, "calls");
  return "undone";
}

/**
 * The call a recap belongs to: the one named, or else my last one with them. Null if there is none.
 * The named one may have been undone since. An id that isn't my call with them counts as undone too.
 */
export function callForRecap(
  familyId: string,
  callerId: string,
  memberId: string,
  callId?: string
): string | null {
  const row = getDb()
    .prepare(
      `SELECT id FROM call_logs
       WHERE family_id = ?1 AND caller_id = ?2 AND member_id = ?3 AND outcome = 'spoke'
       ORDER BY id = ?4 DESC, called_at DESC LIMIT 1`
    )
    .get(familyId, callerId, memberId, callId || null) as { id: string } | undefined;
  return row?.id ?? null;
}

/** False if the id is taken: this recap was already saved, or it is somebody else's id. */
export function insertPendingRecap(
  familyId: string,
  callId: string,
  recap: { id: string; text: string; audioUrl?: string }
): boolean {
  const now = new Date().toISOString();
  const added = getDb()
    .prepare(
      `INSERT INTO recaps (id, family_id, call_id, text, audio_url, created_at, status, processing_started_at)
       VALUES (?, ?, ?, ?, ?, ?, 'processing', ?) ON CONFLICT(id) DO NOTHING`
    )
    .run(recap.id, familyId, callId, recap.text, recap.audioUrl ?? null, now, now);
  if (Number(added.changes) === 0) return false;
  emitLiveUpdate(familyId, "calls");
  return true;
}

/** With who called, who was called, and which try this is. */
export function getRecap(
  familyId: string,
  id: string
): (CallRecap & { callerId: string; memberId: string }) | null {
  const r = getDb()
    .prepare(
      `SELECT r.*, c.member_id, c.caller_id FROM recaps r JOIN call_logs c ON c.id = r.call_id AND c.family_id = r.family_id
       WHERE r.family_id = ? AND r.id = ?`
    )
    .get(familyId, id) as Record<string, unknown> | undefined;
  return r
    ? { ...rowToRecap(r), callerId: String(r.caller_id), memberId: String(r.member_id) }
    : null;
}

/** Ends one try at reading a recap. False if a newer try, or a removal, got there first. */
export function settleRecap(
  familyId: string,
  id: string,
  startedAt: string,
  result: { text: string } | { failReason: NonNullable<CallRecap["failReason"]> }
): boolean {
  const failReason = "failReason" in result ? result.failReason : null;
  const settled = getDb()
    .prepare(
      `UPDATE recaps SET status = ?, fail_reason = ?, text = COALESCE(?, text)
       WHERE family_id = ? AND id = ? AND status = 'processing' AND processing_started_at = ?`
    )
    .run(failReason ? "failed" : "ready", failReason, "text" in result ? result.text : null, familyId, id, startedAt);
  if (Number(settled.changes) === 0) return false;
  emitLiveUpdate(familyId, "calls");
  return true;
}

// Only a failed or stuck recap can restart, so a double tap starts it once. `may` is asked only when it would.
export function restartRecap(familyId: string, id: string, may: () => boolean = () => true): boolean {
  const db = getDb();
  failStuck(db);
  if (getRecap(familyId, id)?.status !== "failed" || !may()) return false;
  const res = db
    .prepare(
      `UPDATE recaps SET status = 'processing', fail_reason = NULL, processing_started_at = ?
       WHERE family_id = ? AND id = ? AND status = 'failed'`
    )
    .run(new Date().toISOString(), familyId, id);
  if (Number(res.changes) === 0) return false;
  emitLiveUpdate(familyId, "calls");
  return true;
}

/** Stops asking about a recap in which no words were heard. Only those: any other may still be read. */
export function dismissRecap(familyId: string, id: string): void {
  const res = getDb()
    .prepare(
      `UPDATE recaps SET status = 'ready', fail_reason = NULL
       WHERE family_id = ? AND id = ? AND status = 'failed' AND fail_reason IN ('no_speech', 'too_long')`
    )
    .run(familyId, id);
  if (Number(res.changes) > 0) emitLiveUpdate(familyId, "calls");
}

export function saveEpisodeRecord(familyId: string, episode: WeeklyEpisode): void {
  insertEpisode(getDb(), familyId, episode);
  emitLiveUpdate(familyId, "episode");
}

function insertEpisode(db: DatabaseSync, familyId: string, episode: WeeklyEpisode): void {
  db.prepare(`
    INSERT INTO episodes (id, family_id, week_key, edition_label, title, subtitle, date_label, language, host_name, segments_json, source_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    episode.id,
    familyId,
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
}

export function insertMemoryRecord(familyId: string, memory: MemoryItem): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO memories (id, family_id, title, year_label, place_label, member_id, image_url, illustration_key, extracted_text, doc_ai_status, interview_prompt_json, story_language, story_transcript, story_translations_json, story_audio_url, created_at, source_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    memory.id,
    familyId,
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
  emitLiveUpdate(familyId, "memories");
}

export function getMemory(familyId: string, memoryId: string): MemoryItem | null {
  const row = getDb().prepare("SELECT * FROM memories WHERE family_id = ? AND id = ?").get(familyId, memoryId);
  return row ? rowToMemory(row as Record<string, unknown>) : null;
}

/** What Vision made of the writing. Does nothing if the card is gone by now. */
export function setMemoryText(familyId: string, memoryId: string, status: MemoryItem["docAiStatus"], text?: string): void {
  const saved = getDb()
    .prepare("UPDATE memories SET doc_ai_status = ?, extracted_text = ? WHERE family_id = ? AND id = ?")
    .run(status ?? null, text ?? null, familyId, memoryId);
  if (Number(saved.changes) > 0) emitLiveUpdate(familyId, "memories");
}

/** The recording, before anything is read. False if the card is gone or has a story: nobody's is overwritten. */
export function attachStoryAudio(familyId: string, memoryId: string, storyId: string, url: string): boolean {
  const saved = getDb()
    .prepare(
      `UPDATE memories SET story_id = ?, story_audio_url = ?
       WHERE family_id = ? AND id = ? AND story_audio_url IS NULL AND story_transcript IS NULL`
    )
    .run(storyId, url, familyId, memoryId);
  if (Number(saved.changes) > 0) emitLiveUpdate(familyId, "memories");
  return Number(saved.changes) > 0;
}

/** The words of that recording. False if the card no longer exists or has other audio. */
export function finishStory(
  familyId: string,
  memoryId: string,
  url: string,
  story: Pick<MemoryItem, "storyLanguage" | "storyTranscript" | "storyTranslations">
): boolean {
  const saved = getDb()
    .prepare(
      `UPDATE memories SET story_language = ?, story_transcript = ?, story_translations_json = ?
       WHERE family_id = ? AND id = ? AND story_audio_url = ?`
    )
    .run(story.storyLanguage ?? null, story.storyTranscript ?? null, JSON.stringify(story.storyTranslations ?? {}), familyId, memoryId, url);
  if (Number(saved.changes) > 0) emitLiveUpdate(familyId, "memories");
  return Number(saved.changes) > 0;
}

export function updateFamilyName(familyId: string, name: string): FamilyProfile {
  const db = getDb();
  db.prepare("UPDATE families SET name = ? WHERE id = ?").run(name.trim().slice(0, 60), familyId);
  const r = db.prepare("SELECT * FROM families WHERE id = ?").get(familyId) as Record<
    string,
    string
  >;
  return {
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
  };
}

export function updateMember(
  familyId: string,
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
    timezone?: string;
    country?: string;
    role?: FamilyMember["role"];
  }
): FamilyMember | null {
  const db = getDb();
  const existing = getMemberById(familyId, memberId);
  if (!existing) return null;

  const name = input.name?.trim() || existing.name;
  const relation = input.relation?.trim() ?? existing.relation;
  const city = input.city?.trim() ?? existing.city;
  const phone = input.phone?.trim() ?? existing.phone;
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
    SET name = ?, relation = ?, city = ?, phone = ?, preferred_lang = ?, target_every_days = ?, voice_gender = ?, avatar_initials = ?, bio = ?, timezone = ?, country = ?, role = ?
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
    input.timezone ?? existing.timezone ?? "",
    input.country ?? existing.country ?? "",
    input.role ?? existing.role ?? "",
    familyId,
    memberId
  );
  emitLiveUpdate(familyId, "members");

  return getMemberById(familyId, memberId);
}

export function deleteMember(familyId: string, memberId: string): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM members WHERE family_id = ? AND id = ?")
    .run(familyId, memberId);
  if (Number(res.changes) > 0) {
    db.prepare("DELETE FROM call_nudges WHERE family_id = ? AND member_id = ?").run(
      familyId,
      memberId
    );
    db.prepare("DELETE FROM links WHERE family_id = ? AND member_id = ?").run(familyId, memberId);
    // Their memory cards go too, with the photos, recordings and clips
    const theirs = db.prepare("SELECT id FROM memories WHERE family_id = ? AND member_id = ?").all(familyId, memberId);
    for (const { id } of theirs as { id: string }[]) deleteMemory(familyId, id).urls.forEach(deleteMediaByUrl);
    emitLiveUpdate(familyId, "members"); // their open live updates stop
    return true;
  }
  return false;
}

/** Deletes a note and everything made from it. The files at `urls` are the caller's to delete. */
export function deleteVoiceNote(familyId: string, noteId: string): { deleted: boolean; urls: string[] } {
  const db = getDb();
  const note = getVoiceNote(familyId, noteId);
  if (!note) return { deleted: false, urls: [] };

  const clips = dropClips(familyId, [note.originalTranscript, ...Object.values(note.translations)]);
  // An old AI-written card repeats what the note said
  db.prepare("DELETE FROM call_nudges WHERE family_id = ? AND linked_note_id = ?").run(familyId, noteId);
  db.prepare("DELETE FROM voice_notes WHERE family_id = ? AND id = ?").run(familyId, noteId);
  emitLiveUpdate(familyId, "notes");
  return { deleted: true, urls: note.audioUrl ? [note.audioUrl, ...clips] : clips };
}

export function toggleNoteHeard(
  familyId: string,
  noteId: string,
  memberId: string
): string[] | null {
  const db = getDb();
  const row = db
    .prepare("SELECT heard_by_json FROM voice_notes WHERE family_id = ? AND id = ?")
    .get(familyId, noteId) as { heard_by_json?: string } | undefined;
  if (!row) return null;

  let current: string[] = [];
  try {
    const parsed = JSON.parse(String(row.heard_by_json || "[]"));
    if (Array.isArray(parsed)) current = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    current = [];
  }
  const next = current.includes(memberId)
    ? current.filter((id) => id !== memberId)
    : [...current, memberId];
  db.prepare("UPDATE voice_notes SET heard_by_json = ? WHERE family_id = ? AND id = ?").run(
    JSON.stringify(next),
    familyId,
    noteId
  );
  emitLiveUpdate(familyId, "notes");
  return next;
}

export function updateMemory(
  familyId: string,
  memoryId: string,
  patch: { title?: string; yearLabel?: string; placeLabel?: string; memberId?: string }
): MemoryItem | null {
  const existing = getMemory(familyId, memoryId);
  if (!existing) return null;

  const title =
    typeof patch.title === "string" && patch.title.trim()
      ? patch.title.trim().slice(0, 120)
      : existing.title;
  const yearLabel =
    patch.yearLabel !== undefined ? patch.yearLabel.trim().slice(0, 40) : existing.yearLabel;
  const placeLabel =
    patch.placeLabel !== undefined ? patch.placeLabel.trim().slice(0, 80) : existing.placeLabel;
  const memberId =
    typeof patch.memberId === "string" && patch.memberId.trim()
      ? patch.memberId.trim()
      : existing.memberId;

  getDb()
    .prepare(
      "UPDATE memories SET title = ?, year_label = ?, place_label = ?, member_id = ? WHERE family_id = ? AND id = ?"
    )
    .run(title, yearLabel, placeLabel, memberId, familyId, memoryId);
  emitLiveUpdate(familyId, "memories");
  return getMemory(familyId, memoryId);
}

/** Deletes a card and everything made from it. The files at `urls` are the caller's to delete. */
export function deleteMemory(familyId: string, memoryId: string): { deleted: boolean; urls: string[] } {
  const memory = getMemory(familyId, memoryId);
  if (!memory) return { deleted: false, urls: [] };
  const clips = dropClips(familyId, [memory.storyTranscript, memory.extractedText, ...Object.values(memory.storyTranslations ?? {})]);
  getDb().prepare("DELETE FROM memories WHERE family_id = ? AND id = ?").run(familyId, memoryId);
  emitLiveUpdate(familyId, "memories");
  return { deleted: true, urls: [memory.imageUrl, memory.storyAudioUrl, ...clips].filter((url) => url !== undefined) };
}

/** Words read aloud, found by how they begin. Sharing a beginning only means a clip is made again. */
function dropClips(familyId: string, texts: (string | undefined)[]): string[] {
  const drop = getDb().prepare("DELETE FROM tts_cache WHERE family_id = ? AND text_preview = ? RETURNING audio_url");
  return texts.flatMap((words) =>
    words ? (drop.all(familyId, ttsPreview(words)) as { audio_url: string }[]).map((r) => r.audio_url) : []
  );
}

const ttsPreview = (text: string) => text.trim().slice(0, 80);

export function getCachedTtsUrl(familyId: string, hash: string): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT audio_url FROM tts_cache WHERE family_id = ? AND hash = ?")
    .get(familyId, hash) as { audio_url: string } | undefined;
  return row?.audio_url ?? null;
}

export function setCachedTtsUrl(
  familyId: string,
  hash: string,
  language: SupportedLang,
  text: string,
  audioUrl: string
): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO tts_cache (hash, family_id, language, text_preview, audio_url, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(hash, familyId, language, ttsPreview(text), audioUrl, new Date().toISOString());
}

export function createReminder(familyId: string, input: {
  memberId: string;
  title: string;
  dueAt: string;
  recurrence?: CallReminder["recurrence"];
  source?: CallReminder["source"];
  callerId?: string;
}): CallReminder {
  const db = getDb();
  const rem: CallReminder = {
    id: crypto.randomUUID(),
    memberId: input.memberId,
    title: input.title.trim().slice(0, 140),
    dueAt: input.dueAt,
    recurrence: input.recurrence || "once",
    status: "pending",
    source: input.source || "manual",
    callerId: input.callerId ?? "",
    createdAt: new Date().toISOString(),
  };

  db.prepare(`
    INSERT INTO call_reminders (id, family_id, member_id, title, due_at, recurrence, status, source, caller_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rem.id,
    familyId,
    rem.memberId,
    rem.title,
    rem.dueAt,
    rem.recurrence,
    rem.status,
    rem.source,
    rem.callerId,
    rem.createdAt
  );
  emitLiveUpdate(familyId, "reminders");
  return rem;
}

export function updateReminder(
  familyId: string,
  id: string,
  patch: {
    status?: CallReminder["status"];
    dueAt?: string;
    title?: string;
    recurrence?: CallReminder["recurrence"];
    memberId?: string;
  }
): CallReminder | null {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM call_reminders WHERE family_id = ? AND id = ?")
    .get(familyId, id) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const status = patch.status || (String(existing.status) as CallReminder["status"]);
  let dueAt = patch.dueAt || String(existing.due_at);
  const title =
    typeof patch.title === "string" && patch.title.trim()
      ? patch.title.trim().slice(0, 140)
      : String(existing.title);
  const memberId =
    typeof patch.memberId === "string" && patch.memberId.trim()
      ? patch.memberId.trim()
      : String(existing.member_id);

  // If a recurring reminder is marked done, roll it forward automatically
  const recurrence: CallReminder["recurrence"] =
    patch.recurrence && ["once", "daily", "weekly"].includes(patch.recurrence)
      ? patch.recurrence
      : (String(existing.recurrence) as CallReminder["recurrence"]);
  let finalStatus = status;
  if (status === "done" && recurrence !== "once") {
    const zone = getMemberById(familyId, memberId)?.timezone;
    const due = new Date(dueAt);
    const now = new Date();
    // With a date nobody can read, it counts as due now
    const [, next] = repeatsAround(Number.isNaN(due.getTime()) ? now : due, recurrence === "daily" ? 1 : 7, now, zone);
    dueAt = next.toISOString();
    finalStatus = "pending";
  }

  db.prepare(
    "UPDATE call_reminders SET status = ?, due_at = ?, title = ?, recurrence = ?, member_id = ? WHERE family_id = ? AND id = ?"
  ).run(finalStatus, dueAt, title, recurrence, memberId, familyId, id);
  emitLiveUpdate(familyId, "reminders");

  return {
    id: String(existing.id),
    memberId,
    title,
    dueAt,
    recurrence,
    status: finalStatus,
    source: String(existing.source) as CallReminder["source"],
    callerId: String(existing.caller_id),
    createdAt: String(existing.created_at),
  };
}

export function deleteReminder(familyId: string, id: string): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM call_reminders WHERE family_id = ? AND id = ?")
    .run(familyId, id);
  if (Number(res.changes) > 0) {
    emitLiveUpdate(familyId, "reminders");
    return true;
  }
  return false;
}
