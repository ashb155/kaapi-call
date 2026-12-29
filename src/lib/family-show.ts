import { LANGUAGES } from "./languages";
import type { EpisodeSegment, FamilyMember, SupportedLang, VoiceNote, WeeklyEpisode } from "./types";

// A real family's Sunday show, made on the phone from the notes it already has. No AI writes any of it
// and nothing is stored: the family's own recordings, with a few fixed lines between them.

/** `next` takes the person's name as it is. None of these says a time of day or whether someone is a man or a woman. */
export const SHOW_TEXT: Record<SupportedLang, Record<"intro" | "next" | "outro" | "recording" | "translation" | "noTranslation", string>> = {
  "en-IN": {
    intro: "Hello. Here are voice messages from your family.",
    next: "Now, {name}.",
    outro: "That is all for now. Do give your family a call.",
    recording: "Recording",
    translation: "Translation, read by the app",
    noTranslation: "No translation yet",
  },
  "hi-IN": {
    intro: "नमस्ते। सुनिए, आपके परिवार के वॉइस मैसेज।",
    next: "अब, {name}।",
    outro: "अभी के लिए बस इतना ही। अपने परिवार को एक कॉल ज़रूर करें।",
    recording: "रिकॉर्डिंग",
    translation: "अनुवाद, ऐप की आवाज़ में",
    noTranslation: "अनुवाद अभी नहीं है",
  },
  "kn-IN": {
    intro: "ನಮಸ್ಕಾರ. ನಿಮ್ಮ ಮನೆಯವರ ಧ್ವನಿ ಸಂದೇಶಗಳನ್ನು ಕೇಳಿ.",
    next: "ಈಗ, {name}.",
    outro: "ಸದ್ಯಕ್ಕೆ ಇಷ್ಟೇ. ನಿಮ್ಮ ಮನೆಯವರಿಗೆ ಒಮ್ಮೆ ಕರೆ ಮಾಡಿ.",
    recording: "ರೆಕಾರ್ಡಿಂಗ್",
    translation: "ಅನುವಾದ, ಆ್ಯಪ್ ಧ್ವನಿಯಲ್ಲಿ",
    noTranslation: "ಅನುವಾದ ಇನ್ನೂ ಇಲ್ಲ",
  },
  "ta-IN": {
    intro: "வணக்கம். உங்கள் குடும்பத்தாரின் குரல் செய்திகளைக் கேளுங்கள்.",
    next: "இப்போது, {name}.",
    outro: "இப்போதைக்கு இவ்வளவுதான். உங்கள் குடும்பத்தாரை ஒரு முறை அழையுங்கள்.",
    recording: "பதிவு",
    translation: "மொழிபெயர்ப்பு, செயலியின் குரலில்",
    noTranslation: "மொழிபெயர்ப்பு இன்னும் இல்லை",
  },
  "te-IN": {
    intro: "నమస్కారం. మీ కుటుంబ సభ్యుల వాయిస్ సందేశాలు వినండి.",
    next: "ఇప్పుడు, {name}.",
    outro: "ప్రస్తుతానికి ఇంతే. మీ కుటుంబానికి ఒకసారి కాల్ చేయండి.",
    recording: "రికార్డింగ్",
    translation: "అనువాదం, యాప్ గొంతులో",
    noTranslation: "అనువాదం ఇంకా లేదు",
  },
  "ml-IN": {
    intro: "നമസ്കാരം. നിങ്ങളുടെ കുടുംബത്തിന്റെ ശബ്ദ സന്ദേശങ്ങൾ കേൾക്കൂ.",
    next: "ഇനി, {name}.",
    outro: "തൽക്കാലം ഇത്രമാത്രം. വീട്ടിലുള്ളവരെ ഒന്ന് വിളിക്കൂ.",
    recording: "റെക്കോർഡിംഗ്",
    translation: "പരിഭാഷ, ആപ്പിന്റെ ശബ്ദത്തിൽ",
    noTranslation: "പരിഭാഷ ഇതുവരെ ഇല്ല",
  },
  "bn-IN": {
    intro: "নমস্কার। শুনুন আপনার পরিবারের ভয়েস মেসেজ।",
    next: "এবার, {name}।",
    outro: "আপাতত এটুকুই। পরিবারের কাউকে একবার ফোন করুন।",
    recording: "রেকর্ডিং",
    translation: "অনুবাদ, অ্যাপের কণ্ঠে",
    noTranslation: "অনুবাদ এখনও নেই",
  },
  "mr-IN": {
    intro: "नमस्कार. तुमच्या कुटुंबाचे व्हॉइस मेसेज ऐका.",
    next: "आता, {name}.",
    outro: "आत्तासाठी एवढेच. तुमच्या घरच्यांना एक फोन नक्की करा.",
    recording: "रेकॉर्डिंग",
    translation: "भाषांतर, ॲपच्या आवाजात",
    noTranslation: "भाषांतर अजून नाही",
  },
  "gu-IN": {
    intro: "નમસ્તે. તમારા પરિવારના વૉઇસ મેસેજ સાંભળો.",
    next: "હવે, {name}.",
    outro: "હમણાં માટે આટલું જ. તમારા પરિવારને એક ફોન જરૂર કરો.",
    recording: "રેકોર્ડિંગ",
    translation: "અનુવાદ, ઍપના અવાજમાં",
    noTranslation: "અનુવાદ હજી નથી",
  },
  "pa-IN": {
    intro: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ। ਸੁਣੋ ਤੁਹਾਡੇ ਪਰਿਵਾਰ ਦੇ ਵੌਇਸ ਮੈਸੇਜ।",
    next: "ਹੁਣ, {name}।",
    outro: "ਫ਼ਿਲਹਾਲ ਇੰਨਾ ਹੀ। ਆਪਣੇ ਪਰਿਵਾਰ ਨੂੰ ਇੱਕ ਫ਼ੋਨ ਜ਼ਰੂਰ ਕਰੋ।",
    recording: "ਰਿਕਾਰਡਿੰਗ",
    translation: "ਅਨੁਵਾਦ, ਐਪ ਦੀ ਆਵਾਜ਼ ਵਿੱਚ",
    noTranslation: "ਅਨੁਵਾਦ ਅਜੇ ਨਹੀਂ ਹੈ",
  },
  "od-IN": {
    intro: "ନମସ୍କାର। ଆପଣଙ୍କ ପରିବାରର ଭଏସ୍ ମେସେଜ୍ ଶୁଣନ୍ତୁ।",
    next: "ଏବେ, {name}।",
    outro: "ଆପାତତଃ ଏତିକି। ଆପଣଙ୍କ ପରିବାରକୁ ଥରେ ଫୋନ୍ କରନ୍ତୁ।",
    recording: "ରେକର୍ଡିଂ",
    translation: "ଅନୁବାଦ, ଆପ୍‌ର ସ୍ୱରରେ",
    noTranslation: "ଅନୁବାଦ ଏପର୍ଯ୍ୟନ୍ତ ନାହିଁ",
  },
};

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_CLIPS = 3;
const DAY = 24 * 60 * 60 * 1000; // a phone's clock can be behind the server's, and a new note still counts

/** Whether everything in a show may still be heard: nothing deleted, nobody removed, and the same language. */
export const stillWhole = (show: WeeklyEpisode, lang: SupportedLang, notes: VoiceNote[], members: FamilyMember[]): boolean =>
  show.language === lang &&
  show.segments.every((s) => !s.recording || (notes.some((n) => n.audioUrl === s.audioUrl) && members.some((m) => m.id === s.memberId)));

export function familyShow(
  notes: VoiceNote[],
  members: FamilyMember[],
  lang: SupportedLang,
  now: Date
): WeeklyEpisode | null {
  const names = new Map(members.map((m) => [m.id, m.name]));
  const newest = notes
    .filter((n) => {
      const age = now.getTime() - Date.parse(n.createdAt);
      return n.status === "ready" && n.sourceMode === "live" && n.audioUrl && names.has(n.memberId) && age >= -DAY && age <= WEEK;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // The newest from each person first, then whatever is newest of the rest
  const firsts = newest.filter((n, i) => newest.findIndex((m) => m.memberId === n.memberId) === i);
  const clips = [...firsts, ...newest.filter((n) => !firsts.includes(n))]
    .slice(0, MAX_CLIPS)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!clips.length) return null;

  const words = SHOW_TEXT[lang];
  const english = SHOW_TEXT["en-IN"];
  const hostName = LANGUAGES[lang].hostName;
  const host = (id: string, role: "host" | "outro", text: string, englishCaption: string): EpisodeSegment =>
    ({ id, role, speakerLabel: hostName, text, englishCaption, durationHintSec: 4 });

  const segments = [host("intro", "host", words.intro, english.intro)];
  for (const note of clips) {
    const name = names.get(note.memberId)!;
    segments.push(host(`${note.id}-next`, "host", words.next.replace("{name}", () => name), english.next.replace("{name}", () => name)));

    // Word for word what is saved: deleting a note finds its read-aloud clips by these words
    let text: string | undefined;
    let language = lang;
    if (note.language !== lang) {
      text = note.translations[lang];
      if (!text && note.language !== "en-IN") {
        text = note.translations["en-IN"];
        language = "en-IN";
      }
    }
    const missing = note.language !== lang && !text;
    const about = { memberId: note.memberId, role: "update" as const };
    segments.push({
      ...about,
      id: `${note.id}-rec`,
      recording: true,
      speakerLabel: `${words.recording}: ${name}${missing ? ` · ${words.noTranslation}` : ""}`,
      text: note.originalTranscript,
      englishCaption: `Recording of ${name}${missing ? ". No translation yet." : ""}`,
      durationHintSec: note.durationSec,
      audioUrl: note.audioUrl,
    });
    if (text) {
      segments.push({
        ...about,
        id: `${note.id}-tr`,
        translation: true,
        language,
        speakerLabel: `${words.translation}: ${name}`,
        text,
        englishCaption: `${english.translation}: ${name}`,
        durationHintSec: Math.max(3, Math.round(text.length / 14)),
      });
    }
  }
  segments.push(host("outro", "outro", words.outro, english.outro));

  // The same notes in the same language give the same id, so a refresh doesn't restart the show
  let hash = 5381;
  for (const c of JSON.stringify(segments)) hash = (Math.imul(hash, 33) + c.charCodeAt(0)) | 0;

  return {
    id: `family-${lang}-${(hash >>> 0).toString(36)}`,
    editionLabel: "Last 7 days",
    title: "Your family's radio",
    subtitle: "Their own recordings from the last 7 days",
    dateLabel: "",
    language: lang,
    hostName,
    segments,
    sourceMode: "live",
    createdAt: clips[clips.length - 1].createdAt,
  };
}

/**
 * Keeps the pre-made demo Sunday Radio segments untouched and appends any real voice notes
 * the visitor recorded or uploaded in this sample (with their real audio + labelled translation).
 */
export function appendVisitorNotesToShow(
  base: WeeklyEpisode,
  notes: VoiceNote[],
  members: FamilyMember[],
  lang: SupportedLang
): WeeklyEpisode {
  const names = new Map(members.map((m) => [m.id, m.name]));
  const own = notes
    .filter((n) => n.status === "ready" && Boolean(n.audioUrl) && names.has(n.memberId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-5);
  if (!own.length) return base;

  const words = SHOW_TEXT[lang];
  const english = SHOW_TEXT["en-IN"];
  const hostName = LANGUAGES[lang].hostName;
  const added: EpisodeSegment[] = [];

  for (const note of own) {
    const name = names.get(note.memberId)!;
    added.push({
      id: `${note.id}-next`,
      role: "host",
      speakerLabel: hostName,
      text: words.next.replace("{name}", () => name),
      englishCaption: english.next.replace("{name}", () => name),
      durationHintSec: 4,
    });
    let text: string | undefined;
    let language = lang;
    if (note.language !== lang) {
      text = note.translations[lang];
      if (!text && note.language !== "en-IN") {
        text = note.translations["en-IN"];
        language = "en-IN";
      }
    }
    const missing = note.language !== lang && !text;
    added.push({
      id: `${note.id}-rec`,
      role: "update",
      memberId: note.memberId,
      recording: true,
      speakerLabel: `${words.recording}: ${name}${missing ? ` · ${words.noTranslation}` : ""}`,
      text: note.originalTranscript,
      englishCaption: `Your recording (${name})${missing ? ". No translation yet." : ""}`,
      durationHintSec: note.durationSec || 6,
      audioUrl: note.audioUrl,
    });
    if (text) {
      added.push({
        id: `${note.id}-tr`,
        role: "update",
        memberId: note.memberId,
        translation: true,
        language,
        speakerLabel: `${words.translation}: ${name}`,
        text,
        englishCaption: `${english.translation}: ${name}`,
        durationHintSec: Math.max(3, Math.round(text.length / 14)),
      });
    }
  }

  const last = base.segments[base.segments.length - 1];
  const segments =
    last?.role === "outro"
      ? [...base.segments.slice(0, -1), ...added, last]
      : [...base.segments, ...added];

  let hash = 5381;
  for (const c of own.map((n) => n.id).join(",")) hash = (Math.imul(hash, 33) + c.charCodeAt(0)) | 0;

  return {
    ...base,
    id: `${base.id}-plus-${(hash >>> 0).toString(36)}`,
    subtitle: `${base.subtitle} · +${own.length} new ${own.length === 1 ? "recording" : "recordings"} from you`,
    segments,
  };
}
