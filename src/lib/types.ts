export type SupportedLang =
  | "en-IN"
  | "hi-IN"
  | "kn-IN"
  | "ta-IN"
  | "te-IN"
  | "ml-IN"
  | "bn-IN"
  | "mr-IN"
  | "gu-IN"
  | "pa-IN"
  | "od-IN";

export type MoodTag = "warm" | "tired" | "celebrating" | "worried" | "nostalgic";

export type NoteStatus = "processing" | "ready" | "failed";

export type UrgencyLevel = "today" | "soon" | "calm";

export interface FamilyMember {
  id: string;
  name: string;
  relation: string;
  city: string;
  phone: string;
  preferredLang: SupportedLang;
  avatarInitials: string;
  accentColor: string;
  lastCalledDaysAgo: number; // counts from the day they were added until the first call
  neverCalled?: boolean;
  targetEveryDays?: number; // e.g., 3 = every 3 days, 7 = weekly
  voiceGender?: "female" | "male";
  bio: string;
  timezone?: string; // IANA name, "" when unknown
  country?: string; // two letters, "" when unknown
  role?: "caller" | "elder" | ""; // what their private link lets them do, "" until someone chooses
  hasLink?: boolean;
}

export interface CallReminder {
  id: string;
  memberId: string;
  title: string;
  dueAt: string; // ISO string
  recurrence: "once" | "daily" | "weekly";
  status: "pending" | "done" | "snoozed";
  source: "manual" | "recap" | "auto";
  callerId: string; // whose recap it came from, "" when it isn't from one or we didn't keep it
  createdAt: string;
}

export interface VoiceNote {
  id: string;
  memberId: string;
  createdAt: string; // ISO string
  durationSec: number; // 0 when unknown
  language: SupportedLang; // or any other code Sarvam reports, or "unknown" until it does
  originalTranscript: string;
  englishSummary: string; // "" when the AI could not summarise it
  translations: Partial<Record<SupportedLang, string>>;
  mood: MoodTag | "";
  urgency: UrgencyLevel; // "today" when this note is why its speaker is on my Radar
  sourceLabel: "mic" | "whatsapp";
  audioUrl?: string; // local objectURL or base64 data url for session playback
  sourceMode: "live" | "demo";
  status: NoteStatus;
  failReason?: "no_key" | "no_speech" | "too_long" | "service" | "interrupted";
  processingStartedAt?: string; // ISO string; also tells one try from the next
  quoteTranslations?: Partial<Record<SupportedLang, string>>; // of the one sentence Radar quotes
  heardBy?: string[]; // member IDs who tapped "Heard"
}

// The phone uses these two too, so they can't live in storage.ts
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const TOO_BIG = "That recording is too big. Send one under 15 MB.";
// Typed with a note or a recap. Each is translated into every language of the family, which costs by the character.
export const MAX_TYPED = { real: 5000, sample: 300 };
export const typedTooLong = (kind: "real" | "sample") =>
  kind === "sample"
    ? `In a sample, a text can have ${MAX_TYPED.sample} characters at most.`
    : "What you typed is too long. It can have 5,000 characters at most.";

export interface EpisodeSegment {
  id: string;
  speakerLabel: string;
  role: "host" | "update" | "call_radar" | "memory" | "outro";
  memberId?: string;
  text: string;
  englishCaption: string;
  durationHintSec: number;
  audioUrl?: string; // persisted /api/media/tts/<hash>.wav
  audioBase64?: string;
  language?: SupportedLang; // when it is not the show's own
  recording?: true; // someone's own voice, from a real family's note
  translation?: true; // of the recording before it, read by the app
}

/** What was said about a call afterwards: typed, spoken or both. */
export interface CallRecap {
  id: string;
  text: string; // exactly what was typed and said, "" when neither gave words
  audioUrl?: string;
  createdAt: string;
  triedAt: string; // when we last started reading it
  status: NoteStatus;
  failReason?: VoiceNote["failReason"];
}

export interface CallLogEntry {
  id: string;
  memberId: string;
  callerId: string; // "" for a call logged before we kept this
  outcome: "spoke" | "no_answer";
  calledAt: string;
  note?: string; // every recap's words together
  recaps: CallRecap[];
}

export interface FamilyProfile {
  id: string;
  name: string;
  createdAt: string;
}

export interface BackendStats {
  totalNotes: number;
  callsThisWeek: number;
  membersReachedThisWeek: number;
  totalMembers: number;
  pendingRemindersToday: number;
}

export interface WeeklyEpisode {
  id: string;
  editionLabel: string;
  title: string;
  subtitle: string;
  dateLabel: string;
  language: SupportedLang;
  hostName: string;
  segments: EpisodeSegment[];
  sourceMode: "live" | "demo";
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  title: string;
  yearLabel: string;
  placeLabel: string;
  memberId: string;
  imageUrl?: string; // uploaded photo data URL
  illustrationKey?: "mysuru-wedding" | "recipe-card" | "delhi-winter";
  extractedText?: string; // from Sarvam Vision Document AI
  docAiStatus?: "parsed" | "no_text" | "failed" | "demo" | "skipped";
  interviewPrompt: Partial<Record<SupportedLang, string>> & { "en-IN": string };
  storyLanguage?: SupportedLang;
  storyTranscript?: string;
  storyTranslations?: Partial<Record<SupportedLang, string>>;
  storyAudioUrl?: string;
  storyId?: string; // made on the phone that recorded it
  createdAt: string;
  sourceMode: "live" | "demo";
}
