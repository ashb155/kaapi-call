import type { NoteReading } from "./radar";
import type {
  FamilyMember,
  MemoryItem,
  VoiceNote,
  WeeklyEpisode,
} from "./types";

/** The visitor is Diya. The others are one of each: a worry, a wish for a call, an overdue call and all good. */
export const SEED_FAMILY: FamilyMember[] = [
  {
    id: "ajji",
    name: "Ajji (Shanta)",
    relation: "Grandmother",
    city: "Mysuru",
    phone: "", // a made-up one could be a stranger's
    preferredLang: "kn-IN",
    avatarInitials: "AJ",
    accentColor: "#C2522D",
    lastCalledDaysAgo: 6,
    voiceGender: "female",
    bio: "Loves old Dr. Rajkumar songs, temple jasmine, and checking if everyone ate properly.",
  },
  {
    id: "amma",
    name: "Amma (Meenakshi)",
    relation: "Mom",
    city: "Bengaluru",
    phone: "",
    preferredLang: "kn-IN",
    avatarInitials: "AM",
    accentColor: "#2F6B55",
    lastCalledDaysAgo: 1,
    voiceGender: "female",
    bio: "Runs the house on filter kaapi, voice notes while cutting vegetables, and mild worry.",
  },
  {
    id: "papa",
    name: "Papa (Rajesh)",
    relation: "Dad",
    city: "Jaipur",
    phone: "",
    preferredLang: "hi-IN",
    avatarInitials: "PA",
    accentColor: "#8C5E2A",
    lastCalledDaysAgo: 4,
    voiceGender: "male",
    bio: "On a site visit in Jaipur; speaks rapid Hindi mixed with cricket analogies.",
  },
  {
    id: "mama",
    name: "Mama (Suresh)",
    relation: "Uncle",
    city: "Hubballi",
    phone: "",
    preferredLang: "kn-IN",
    avatarInitials: "MA",
    accentColor: "#3E6B89",
    lastCalledDaysAgo: 12,
    targetEveryDays: 7,
    voiceGender: "male",
    bio: "Runs a bicycle shop, grows chillies on the roof, and never phones first.",
  },
  {
    id: "diya",
    name: "Diya",
    relation: "Daughter",
    city: "Mumbai",
    phone: "",
    preferredLang: "en-IN",
    avatarInitials: "DY",
    accentColor: "#5C4D7D",
    lastCalledDaysAgo: 3,
    voiceGender: "female",
    bio: "Design student surviving on vada pav, late deadlines, and Hinglish rants.",
  },
];

/** Ages, not dates, because a copy can be made on any day. The readings are written by hand, like the words. */
type SeedNote = Omit<VoiceNote, "createdAt" | "durationSec" | "quoteTranslations"> & {
  hoursAgo: number;
  durationSec?: number; // only with a recording
  reading: NoteReading & Pick<VoiceNote, "quoteTranslations">;
};

export const SEED_NOTES: SeedNote[] = [
  {
    id: "note-ajji-2",
    memberId: "ajji",
    hoursAgo: 2,
    // Once the owner says yes and scripts/sample-voice.mjs has made it, add the two lines the script prints:
    // audioUrl: "/sample/ajji.wav" and its durationSec. It is a file of the site, so no copy can delete it.
    language: "kn-IN",
    originalTranscript:
      "ದಿಯಾ ಪುಟ್ಟಿ, ನಿನ್ನೆ ಸಂಜೆ ಮಳೆ ಬಂತು, ಮನೆ ಮುಂದೆ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಘಮಘಮಿಸ್ತಾ ಇತ್ತು. ಸ್ವಲ್ಪ ಹೊತ್ತಿನ ಮುಂಚೆ ತಲೆ ಸುತ್ತಿ ಬಚ್ಚಲುಮನೆಯಲ್ಲಿ ಬಿದ್ದುಬಿಡ್ತಿದ್ದೆ, ಇನ್ನೂ ತಲೆ ಸುತ್ತುತ್ತಾ ಇದೆ. ನೀವೆಲ್ಲ ಚೆನ್ನಾಗಿದ್ದೀರಾ?",
    englishSummary:
      "It rained in Mysuru and smelled lovely outside. Ajji felt dizzy, almost fell in the bathroom, and is still dizzy.",
    translations: {
      "en-IN":
        "Diya dear, it rained yesterday evening and smelled lovely outside the house. A little while ago I felt dizzy and almost fell in the bathroom, and my head is still spinning. Are you all doing well?",
      "hi-IN":
        "दिया बेटा, कल शाम बारिश हुई थी, घर के बाहर बहुत अच्छी खुशबू आ रही थी। थोड़ी देर पहले चक्कर आया और मैं बाथरूम में गिरते-गिरते बची, अब भी सिर घूम रहा है। तुम सब ठीक हो न?",
      "kn-IN":
        "ದಿಯಾ ಪುಟ್ಟಿ, ನಿನ್ನೆ ಸಂಜೆ ಮಳೆ ಬಂತು, ಮನೆ ಮುಂದೆ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಘಮಘಮಿಸ್ತಾ ಇತ್ತು. ಸ್ವಲ್ಪ ಹೊತ್ತಿನ ಮುಂಚೆ ತಲೆ ಸುತ್ತಿ ಬಚ್ಚಲುಮನೆಯಲ್ಲಿ ಬಿದ್ದುಬಿಡ್ತಿದ್ದೆ, ಇನ್ನೂ ತಲೆ ಸುತ್ತುತ್ತಾ ಇದೆ. ನೀವೆಲ್ಲ ಚೆನ್ನಾಗಿದ್ದೀರಾ?",
    },
    mood: "tired",
    urgency: "today",
    sourceLabel: "whatsapp",
    sourceMode: "demo",
    status: "ready",
    reading: {
      worry: "now",
      wantsCall: true,
      quoteIndex: 1,
      quoteTranslations: {
        "en-IN": "A little while ago I felt dizzy and almost fell in the bathroom, and my head is still spinning.",
        "hi-IN": "थोड़ी देर पहले चक्कर आया और मैं बाथरूम में गिरते-गिरते बची, अब भी सिर घूम रहा है।",
      },
    },
  },
  {
    id: "note-papa-2",
    memberId: "papa",
    hoursAgo: 19,
    language: "hi-IN",
    originalTranscript:
      "अरे दिया, जयपुर में सुबह बहुत ठंड हो गई है। तेरी अम्मा के लिए सांगानेरी दुपट्टा लेना है, पर रंग समझ नहीं आ रहा। फ़ुर्सत मिले तो फ़ोन करना, साथ में चुन लेंगे।",
    englishSummary:
      "Chilly mornings in Jaipur. Papa wants a call, to pick the colour of a Sanganeri dupatta for Amma.",
    translations: {
      "en-IN":
        "Hey Diya, the mornings in Jaipur have turned really cold. I want to get your Amma a Sanganeri dupatta, but I can't decide on the colour. Phone me when you're free and we'll pick one together.",
      "hi-IN":
        "अरे दिया, जयपुर में सुबह बहुत ठंड हो गई है। तेरी अम्मा के लिए सांगानेरी दुपट्टा लेना है, पर रंग समझ नहीं आ रहा। फ़ुर्सत मिले तो फ़ोन करना, साथ में चुन लेंगे।",
      "kn-IN":
        "ಅರೇ ದಿಯಾ, ಜೈಪುರದಲ್ಲಿ ಬೆಳಿಗ್ಗೆ ತುಂಬಾ ಚಳಿ ಶುರುವಾಗಿದೆ. ನಿಮ್ಮ ಅಮ್ಮನಿಗೆ ಸಾಂಗಾನೇರಿ ದುಪಟ್ಟಾ ತಗೋಬೇಕು, ಆದ್ರೆ ಯಾವ ಬಣ್ಣ ಅಂತ ಗೊತ್ತಾಗ್ತಿಲ್ಲ. ಬಿಡುವಾದಾಗ ಫೋನ್ ಮಾಡು, ಒಟ್ಟಿಗೆ ಆರಿಸೋಣ.",
    },
    mood: "warm",
    urgency: "soon",
    sourceLabel: "mic",
    sourceMode: "demo",
    status: "ready",
    reading: {
      worry: "none",
      wantsCall: true,
      quoteIndex: 2,
      quoteTranslations: {
        "en-IN": "Phone me when you're free and we'll pick one together.",
        "kn-IN": "ಬಿಡುವಾದಾಗ ಫೋನ್ ಮಾಡು, ಒಟ್ಟಿಗೆ ಆರಿಸೋಣ.",
      },
    },
  },
  {
    id: "note-diya-1",
    memberId: "diya",
    hoursAgo: 28,
    language: "en-IN",
    originalTranscript:
      "Guys, final jury presentation literally got moved up to Monday morning! Lowkey panicking, living on cutting chai, will call properly after I survive this.",
    englishSummary:
      "Diya's college jury presentation got moved up to Monday morning. She is stressed and running on cutting chai.",
    translations: {
      "en-IN":
        "Guys, final jury presentation literally got moved up to Monday morning! Lowkey panicking, living on cutting chai, will call properly after I survive this.",
      "hi-IN":
        "सब लोग, मेरी फाइनल जूरी प्रेज़ेंटेशन सोमवार सुबह हो गई है! थोड़ी घबराहट हो रही है, कटिंग चाय पर ज़िंदा हूँ, निपटते ही अच्छे से कॉल करूँगी।",
      "kn-IN":
        "ಎಲ್ಲರಿಗೂ, ನನ್ನ ಫೈನಲ್ ಜ್ಯೂರಿ ಪ್ರೆಸೆಂಟೇಶನ್ ಸೋಮವಾರ ಬೆಳಿಗ್ಗೆಗೆ ಬಂದಿದೆ! ಸ್ವಲ್ಪ ಟೆನ್ಶನ್ ಆಗ್ತಿದೆ, ಕಟ್ಟಿಂಗ್ ಚಾಯ್ ಮೇಲೆ ನಡೆಯುತ್ತಿದೆ, ಮುಗಿದ ತಕ್ಷಣ ಕಾಲ್ ಮಾಡ್ತೀನಿ.",
    },
    mood: "worried",
    urgency: "today",
    sourceLabel: "whatsapp",
    sourceMode: "demo",
    status: "ready",
    reading: { worry: "now", wantsCall: false, quoteIndex: 1 },
  },
  {
    id: "note-amma-1",
    memberId: "amma",
    hoursAgo: 36,
    language: "kn-IN",
    originalTranscript:
      "ಇವತ್ತು ಬಿಸಿ ಬಿಸಿ ಅವರೆಕಾಳು ಉಪ್ಪಿಟ್ಟು ಮಾಡಿದ್ದೆ, ಎಲ್ಲರ ನೆನಪಾಯ್ತು. ದಿಯಾಗೆ ಹೇಳಿ ರಾತ್ರಿ ಸರಿಯಾಗಿ ಊಟ ಮಾಡೋಕೆ.",
    englishSummary:
      "Made hot avarekalu upma today and missed everyone. Asked to remind Diya to eat dinner properly tonight.",
    translations: {
      "en-IN":
        "Made piping hot avarekalu upma today and missed everyone so much. Tell Diya to have dinner on time tonight!",
      "hi-IN":
        "आज गरमा-गरम अवरेकालु उपमा बनाया था, सबकी बहुत याद आई। दीया से बोलना रात को टाइम से खाना खा ले।",
      "kn-IN":
        "ಇವತ್ತು ಬಿಸಿ ಬಿಸಿ ಅವರೆಕಾಳು ಉಪ್ಪಿಟ್ಟು ಮಾಡಿದ್ದೆ, ಎಲ್ಲರ ನೆನಪಾಯ್ತು. ದಿಯಾಗೆ ಹೇಳಿ ರಾತ್ರಿ ಸರಿಯಾಗಿ ಊಟ ಮಾಡೋಕೆ.",
    },
    mood: "nostalgic",
    urgency: "calm",
    sourceLabel: "mic",
    sourceMode: "demo",
    status: "ready",
    reading: { worry: "none", wantsCall: false, quoteIndex: null },
  },
];

export const SEED_EPISODE: WeeklyEpisode = {
  id: "ep-sunday-52",
  editionLabel: "Sample show",
  title: "Rain in Mysuru, Chai in Mumbai",
  subtitle: "4 family voices woven across Kannada, Hindi & English",
  dateLabel: "Sample show", // no real dates, because they would be wrong a week later
  language: "en-IN",
  hostName: "Ananya",
  sourceMode: "demo",
  createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
  segments: [
    {
      id: "seg-1",
      speakerLabel: "Kaapi & Call Host · Ananya",
      role: "host",
      text: "Good morning family! Welcome to Kaapi & Call, your weekly two-minute postcard across Mysuru, Bengaluru, Jaipur, and Mumbai. Pour yourself a cup of filter kaapi or chai, let's catch up.",
      englishCaption:
        "Welcome to Kaapi & Call, across Mysuru, Bengaluru, Jaipur & Mumbai.",
      durationHintSec: 12,
    },
    {
      id: "seg-2",
      speakerLabel: "From Ajji · Mysuru (Kannada)",
      role: "update",
      memberId: "ajji",
      text: "Starting in Mysuru, Ajji sent a rain-soaked update: it rained in the evening and smelled wonderful outside the house. But she also felt dizzy and almost fell, so please phone her today.",
      englishCaption: "Translated from Kannada: rain in Mysuru, and Ajji felt dizzy. Phone her today.",
      durationHintSec: 13,
    },
    {
      id: "seg-3",
      speakerLabel: "From Papa · Jaipur (Hindi)",
      role: "update",
      memberId: "papa",
      text: "Up north in chilly Jaipur, Papa is looking for a Sanganeri dupatta for Amma and can't decide on the colour. Secret mission alert: he wants a call, so you can pick one together!",
      englishCaption: "Translated from Hindi: Jaipur is cold, and Papa wants a call about a dupatta for Amma.",
      durationHintSec: 12,
    },
    {
      id: "seg-4",
      speakerLabel: "From Diya & Amma",
      role: "update",
      memberId: "diya",
      text: "In Mumbai, Diya's final jury presentation got bumped up to Monday morning, so she's running purely on cutting chai! And right on cue from Bengaluru, Amma made hot avarekalu upma, missed everyone, and asked us to make sure Diya eats real dinner tonight.",
      englishCaption: "Diya's Monday jury crunch + Amma's avarekalu upma reminder to eat properly.",
      durationHintSec: 15,
    },
    {
      id: "seg-5",
      speakerLabel: "Call Radar Highlight",
      role: "call_radar",
      text: "Two warm calls to make today: phone Ajji first and ask if the dizziness has stopped, then help Papa choose that dupatta. One tiny call keeps everyone close.",
      englishCaption: "Call today: Ajji, then Papa.",
      durationHintSec: 10,
    },
    {
      id: "seg-6",
      speakerLabel: "Memory of the Week",
      role: "memory",
      text: "Before we wrap, we pinned Ajji's handwritten dosa batter card from 1998 on the Memory Wall. Ask her this week who taught her to leave it an hour longer on rainy mornings!",
      englishCaption: "From the Memory Wall: a handwritten recipe card from 1998.",
      durationHintSec: 11,
    },
    {
      id: "seg-7",
      speakerLabel: "Kaapi & Call Sign-Off",
      role: "outro",
      text: "That's a wrap on this Sunday's Kaapi & Call. Drop a voice note during the week in Hindi, Kannada, or Hinglish, and next Sunday we'll weave it right back together. Happy calling!",
      englishCaption: "Drop a note in Hindi, Kannada, or Hinglish anytime for next Sunday's show.",
      durationHintSec: 9,
    },
  ],
};

/** The same week in Kannada, for Ajji View. Older databases get it once: see addKannadaShow in db.ts. */
export const SEED_EPISODE_KN: WeeklyEpisode = {
  id: "ep-sunday-52-kn",
  editionLabel: "ಮಾದರಿ ಕಾರ್ಯಕ್ರಮ · Sample show",
  title: "ಮೈಸೂರಿನ ಮಳೆ ಮತ್ತು ಮುಂಬೈ ಚಾಯ್",
  subtitle: "ಕನ್ನಡ, ಹಿಂದಿ & ಇಂಗ್ಲಿಷ್‌ನ 4 ಕುಟುಂಬ ಧ್ವನಿಗಳು",
  dateLabel: "Sample show",
  language: "kn-IN",
  hostName: "ಚೈತ್ರಾ",
  sourceMode: "demo",
  createdAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(),
  segments: [
    {
      id: "seg-kn-1",
      speakerLabel: "ಕಾಫಿ & ಕಾಲ್ · ಚೈತ್ರಾ",
      role: "host",
      text: "ಶುಭೋದಯ ಕುಟುಂಬದವರೇ! ಕಾಫಿ & ಕಾಲ್‌ನ ಈ ವಾರದ ಭಾನುವಾರದ ಆವೃತ್ತಿಗೆ ಸ್ವಾಗತ. ಬಿಸಿ ಫಿಲ್ಟರ್ ಕಾಫಿ ತಗೊಂಡು ಮೈಸೂರು, ಬೆಂಗಳೂರು, ಜೈಪುರ ಮತ್ತು ಮುಂಬೈ ಸುದ್ದಿ ಕೇಳೋಣ.",
      englishCaption: "Good morning family! Welcome to this week's Sunday Edition in Kannada.",
      durationHintSec: 12,
    },
    {
      id: "seg-kn-2",
      speakerLabel: "ಅಜ್ಜಿ · ಮೈಸೂರು",
      role: "update",
      memberId: "ajji",
      text: "ಮೈಸೂರಿನಲ್ಲಿ ಸಂಜೆ ಮಳೆ ಬಂತು, ಮನೆ ಮುಂದೆ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಘಮಘಮಿಸ್ತಾ ಇತ್ತು. ಆದ್ರೆ ಅಜ್ಜಿಗೆ ತಲೆ ಸುತ್ತಿ ಬೀಳೋ ಹಾಗಾಗಿತ್ತು, ಇವತ್ತೇ ಅವರಿಗೆ ಕಾಲ್ ಮಾಡಿ.",
      englishCaption: "It rained in Mysuru. Ajji felt dizzy and almost fell, so call her today.",
      durationHintSec: 12,
    },
    {
      id: "seg-kn-3",
      speakerLabel: "ಅಪ್ಪ · ಜೈಪುರ",
      role: "update",
      memberId: "papa",
      text: "ಜೈಪುರದಲ್ಲಿ ಬೆಳಿಗ್ಗೆ ತುಂಬಾ ಚಳಿ ಶುರುವಾಗಿದೆ. ಅಪ್ಪ ಅಮ್ಮನಿಗೆ ಸಾಂಗಾನೇರಿ ದುಪಟ್ಟಾ ತಗೋಬೇಕು ಅಂತಿದ್ದಾರೆ, ಬಣ್ಣ ಆರಿಸೋಕೆ ನಿಮ್ಮ ಕಾಲ್‌ಗೆ ಕಾಯ್ತಿದ್ದಾರೆ!",
      englishCaption: "It is cold in Jaipur. Papa wants a call, to pick the colour of Amma's dupatta.",
      durationHintSec: 12,
    },
    {
      id: "seg-kn-4",
      speakerLabel: "ದಿಯಾ & ಅಮ್ಮ",
      role: "update",
      memberId: "diya",
      text: "ಮುಂಬೈನಲ್ಲಿ ದಿಯಾ ಫೈನಲ್ ಜ್ಯೂರಿ ಸೋಮವಾರ ಬೆಳಿಗ್ಗೆ ಇದೆ. ಬೆಂಗಳೂರಿನಲ್ಲಿ ಅಮ್ಮ ಬಿಸಿ ಅವರೆಕಾಳು ಉಪ್ಪಿಟ್ಟು ಮಾಡಿ, ದಿಯಾಗೆ ಸರಿಯಾಗಿ ಊಟ ಮಾಡೋಕೆ ಹೇಳಿದ್ದಾರೆ.",
      englishCaption: "Diya has her final jury on Monday. Amma made avarekalu upma and wants Diya to eat properly.",
      durationHintSec: 13,
    },
  ],
};

export const SEED_MEMORIES: (Omit<MemoryItem, "createdAt"> & { hoursAgo: number })[] = [
  {
    id: "mem-recipe-1998",
    title: "Ajji's 1998 Dosa Batter Margin Note",
    yearLabel: "1998",
    placeLabel: "Mysuru Kitchen",
    memberId: "ajji",
    illustrationKey: "recipe-card",
    extractedText:
      "ಅಕ್ಕಿ - 3 ಲೋಟ · ಉದ್ದಿನ ಬೇಳೆ - 1 ಲೋಟ · ಮೆಂತ್ಯ - 1 ಚಮಚ\n\"ಬೆಳಗಿನ ಜಾವ ಮಳೆ ಇದ್ದಾಗ ಇನ್ನೊಂದು ಗಂಟೆ ಹೆಚ್ಚಿಗೆ ಇಡು!\"",
    docAiStatus: "demo",
    interviewPrompt: {
      "en-IN":
        "We spotted your margin note about rainy mornings, who taught you that trick first?",
      "hi-IN":
        "हमें बारिश वाली सुबह का आपका छोटा सा नोट मिला, ये नुस्खा आपको सबसे पहले किसने सिखाया था?",
      "kn-IN":
        "ಮಳೆ ಬಂದ ಬೆಳಿಗ್ಗೆ ಬಗ್ಗೆ ನೀವು ಬರೆದ ಚಿಕ್ಕ ಟಿಪ್ಪಣಿ ಕಾಣಿಸಿತು, ಈ ಉಪಾಯ ನಿಮಗೆ ಮೊದಲು ಯಾರು ಹೇಳಿಕೊಟ್ಟಿದ್ದು?",
    },
    storyLanguage: "kn-IN",
    storyTranscript:
      "ನನ್ನ ಅಮ್ಮ ಮೈಸೂರು ಅರಮನೆ ಹತ್ತಿರದ ಮನೆಯಲ್ಲಿ ಹಿಟ್ಟು ರುಬ್ಬೋವಾಗ ಹೇಳ್ತಿದ್ರು, ಚಳಿ ಇದ್ದಾಗ ತಾಳ್ಮೆ ಇರಬೇಕು, ಅವಸರ ಮಾಡಿದ್ರೆ ದೋಸೆ ಗರಿಗರಿಯಾಗಲ್ಲ!",
    storyTranslations: {
      "en-IN":
        "My mother used to say while grinding batter near our old Mysuru house, in chilly weather, you need patience; rush it and the dosa won't turn crispy!",
      "hi-IN":
        "मेरी माँ मैसूर के पुराने घर में घोल पीसते वक्त कहती थीं, ठंड के मौसम में सब्र चाहिए, जल्दी करोगी तो डोसा कुरकुरा नहीं बनेगा!",
      "kn-IN":
        "ನನ್ನ ಅಮ್ಮ ಮೈಸೂರು ಅರಮನೆ ಹತ್ತಿರದ ಮನೆಯಲ್ಲಿ ಹಿಟ್ಟು ರುಬ್ಬೋವಾಗ ಹೇಳ್ತಿದ್ರು, ಚಳಿ ಇದ್ದಾಗ ತಾಳ್ಮೆ ಇರಬೇಕು, ಅವಸರ ಮಾಡಿದ್ರೆ ದೋಸೆ ಗರಿಗರಿಯಾಗಲ್ಲ!",
    },
    hoursAgo: 72,
    sourceMode: "demo",
  },
  {
    id: "mem-wedding-1994",
    title: "Amma & Papa's Wedding Invite Back",
    yearLabel: "1994",
    placeLabel: "Bengaluru · Palace Grounds",
    memberId: "papa",
    illustrationKey: "mysuru-wedding",
    extractedText:
      "शुभ विवाह · राजेश और मीनाक्षी\n24 नवंबर 1994 · सुबह 10:15 बजे",
    docAiStatus: "demo",
    interviewPrompt: {
      "en-IN":
        "This card says 10:15 AM, what actually happened that morning before the wedding procession started?",
      "hi-IN":
        "इस कार्ड पर सुबह 10:15 लिखा है, उस दिन बारात निकलने से पहले असल में क्या मज़ेदार हुआ था?",
      "kn-IN":
        "ಈ ಕಾರ್ಡ್‌ನಲ್ಲಿ ಬೆಳಿಗ್ಗೆ 10:15 ಅಂತ ಇದೆ, ಆ ದಿನ ಮದುವೆ ಮುಹೂರ್ತಕ್ಕೂ ಮುಂಚೆ ನಿಜವಾಗಿ ಏನಾಯಿತು?",
    },
    storyLanguage: "hi-IN",
    storyTranscript:
      "हाहा, बारात के ठीक पहले मेरी पगड़ी ही गायब हो गई थी! पूरे घर में ढूंढा तो पता चला छोटा मामा उस पर आराम से बैग रखकर सो गया था।",
    storyTranslations: {
      "en-IN":
        "Haha, right before the procession my turban vanished! We searched the whole house only to find little Mama fast asleep resting his bag on it.",
      "hi-IN":
        "हाहा, बारात के ठीक पहले मेरी पगड़ी ही गायब हो गई थी! पूरे घर में ढूंढा तो पता चला छोटा मामा उस पर आराम से बैग रखकर सो गया था।",
      "kn-IN":
        "ಹಾಹಾ, ಮೆರವಣಿಗೆ ಶುರುವಾಗೋ ಮುಂಚೆ ನನ್ನ ಪೇಟಾನೇ ಕಾಣೆಯಾಗಿತ್ತು! ಇಡೀ ಮನೆ ಹುಡುಕಿದ್ರೆ, ಚಿಕ್ಕ ಮಾಮ ಅದರ ಮೇಲೆ ಬ್ಯಾಗ್ ಇಟ್ಟುಕೊಂಡು ಮಲಗಿದ್ರು.",
    },
    hoursAgo: 120,
    sourceMode: "demo",
  },
  {
    id: "mem-terrace-2009",
    title: "Terrace Kite Evening",
    yearLabel: "2009",
    placeLabel: "Old Jaipur Terrace",
    memberId: "diya",
    illustrationKey: "delhi-winter",
    docAiStatus: "no_text",
    interviewPrompt: {
      "en-IN":
        "Who took this terrace photo, and which cousin still claims they won the kite battle?",
      "hi-IN":
        "छत की ये फोटो किसने खींची थी, और आज भी कौन सा कज़िन दावा करता है कि पतंग उसने जीती थी?",
      "kn-IN":
        "ಈ ಟೆರೇಸ್ ಫೋಟೋ ತೆಗೆದವರು ಯಾರು, ಮತ್ತು ಗಾಳಿಪಟ ಪಂದ್ಯ ಗೆದ್ದಿದ್ದು ನಾನೇ ಅಂತ ಇವತ್ತಿಗೂ ಯಾವ ಕಸಿನ್ ಹೇಳ್ತಾರೆ?",
    },
    hoursAgo: 160,
    sourceMode: "demo",
  },
];

/** One way of saying one text. */
export const seedClip = (text: string, language: string, gender: string, pace: number) =>
  [language, gender, pace, text.trim()].join("|");

const clipsOf = (memberId: string | undefined, paces: number[], words: [language?: string, text?: string][]) => {
  const gender = SEED_FAMILY.find((m) => m.id === memberId)?.voiceGender ?? "female";
  return words.flatMap(([language, text]) => (language && text ? paces.map((pace) => seedClip(text, language, gender, pace)) : []));
};

/** Exactly what our screens play of the sample, normally and in Ajji View. It is made once and shared: see /api/tts. */
export const SEED_CLIPS = new Set([
  ...SEED_NOTES.flatMap((n) => clipsOf(n.memberId, [0.88, 0.96], [[n.language, n.originalTranscript], ...Object.entries(n.translations)])),
  ...[SEED_EPISODE, SEED_EPISODE_KN].flatMap((show) =>
    show.segments.flatMap((part) => clipsOf(part.memberId, [0.88, 0.96], [[show.language, part.text]]))
  ),
  ...SEED_MEMORIES.flatMap((m) => clipsOf(m.memberId, [0.88, 0.95], [[m.storyLanguage, m.storyTranscript], ...Object.entries(m.storyTranslations ?? {})])),
]);
