import type {
  CallNudge,
  FamilyMember,
  MemoryItem,
  VoiceNote,
  WeeklyEpisode,
} from "./types";

export const SEED_FAMILY: FamilyMember[] = [
  {
    id: "ajji",
    name: "Ajji (Shanta)",
    relation: "Grandmother",
    city: "Mysuru",
    phone: "+91 00000 00001",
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
    phone: "+91 00000 00002",
    preferredLang: "kn-IN",
    avatarInitials: "AM",
    accentColor: "#2F6B55",
    lastCalledDaysAgo: 2,
    voiceGender: "female",
    bio: "Runs the house on filter kaapi, voice notes while cutting vegetables, and mild worry.",
  },
  {
    id: "papa",
    name: "Papa (Rajesh)",
    relation: "Dad",
    city: "Jaipur",
    phone: "+91 00000 00003",
    preferredLang: "hi-IN",
    avatarInitials: "PA",
    accentColor: "#8C5E2A",
    lastCalledDaysAgo: 4,
    voiceGender: "male",
    bio: "On site visit in Jaipur this week; speaks rapid Hindi mixed with cricket analogies.",
  },
  {
    id: "diya",
    name: "Diya",
    relation: "Sister",
    city: "Mumbai",
    phone: "+91 00000 00004",
    preferredLang: "en-IN",
    avatarInitials: "DY",
    accentColor: "#5C4D7D",
    lastCalledDaysAgo: 3,
    voiceGender: "female",
    bio: "Design student surviving on vada pav, late deadlines, and Hinglish rants.",
  },
];

export const SEED_NOTES: VoiceNote[] = [
  {
    id: "note-ajji-1",
    memberId: "ajji",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 8).toISOString(),
    durationSec: 21,
    language: "kn-IN",
    originalTranscript:
      "ಮೊಮ್ಮಗ, ನಿನ್ನೆ ಸಂಜೆ ಮಳೆ ಬಂತು, ಮನೆ ಮುಂದೆ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಘಮಘಮಿಸ್ತಾ ಇತ್ತು. ಸ್ವಲ್ಪ ಕಾಲು ನೋವು ಇದೆ, ಆದ್ರೆ ನೀವೆಲ್ಲ ಚೆನ್ನಾಗಿದ್ದೀರಾ? ಭಾನುವಾರ ಮಾತಾಡು ಆಯ್ತಾ.",
    englishSummary:
      "It rained in Mysuru last evening and smelled lovely outside. Her knee aches a little, and she's hoping for a Sunday call.",
    translations: {
      "en-IN":
        "Grandchild, it rained yesterday evening and smelled lovely outside the house. My leg aches a little, but are you all doing well? Talk on Sunday, okay?",
      "hi-IN":
        "बच्चे, कल शाम बारिश हुई थी, घर के बाहर बहुत अच्छी खुशबू आ रही थी। पैर में थोड़ा दर्द है, पर तुम सब ठीक हो न? रविवार को बात करना, ठीक है।",
      "kn-IN":
        "ಮೊಮ್ಮಗ, ನಿನ್ನೆ ಸಂಜೆ ಮಳೆ ಬಂತು, ಮನೆ ಮುಂದೆ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಘಮಘಮಿಸ್ತಾ ಇತ್ತು. ಸ್ವಲ್ಪ ಕಾಲು ನೋವು ಇದೆ, ಆದ್ರೆ ನೀವೆಲ್ಲ ಚೆನ್ನಾಗಿದ್ದೀರಾ? ಭಾನುವಾರ ಮಾತಾಡು ಆಯ್ತಾ.",
    },
    mood: "tired",
    urgency: "today",
    sourceLabel: "whatsapp",
    sourceMode: "demo",
    status: "ready",
  },
  {
    id: "note-papa-1",
    memberId: "papa",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 19).toISOString(),
    durationSec: 18,
    language: "hi-IN",
    originalTranscript:
      "अरे यार, जयपुर में सुबह बहुत ठंड हो गई है। साइट का काम कल तक निपट जाएगा, फिर शनिवार की ट्रेन है। अम्मा के लिए सांगानेरी दुपट्टा ले लूँ क्या?",
    englishSummary:
      "Chilly mornings in Jaipur, site work wraps tomorrow, catching Saturday's train back. Wants advice on buying a Sanganeri dupatta for Amma.",
    translations: {
      "en-IN":
        "Hey, Jaipur mornings have turned really chilly! Site work wraps by tomorrow, then I'm on Saturday's train. Should I pick up a Sanganeri dupatta for Amma?",
      "hi-IN":
        "अरे यार, जयपुर में सुबह बहुत ठंड हो गई है। साइट का काम कल तक निपट जाएगा, फिर शनिवार की ट्रेन है। अम्मा के लिए सांगानेरी दुपट्टा ले लूँ क्या?",
      "kn-IN":
        "ಅರೇ, ಜೈಪುರದಲ್ಲಿ ಬೆಳಿಗ್ಗೆ ತುಂಬಾ ಚಳಿ ಶುರುವಾಗಿದೆ. ಸೈಟ್ ಕೆಲಸ ನಾಳೆಗೆ ಮುಗಿಯುತ್ತೆ, ಶನಿವಾರ ಟ್ರೈನ್ ಇದೆ. ಅಮ್ಮನಿಗೆ ಸಾಂಗಾನೇರಿ ದುಪಟ್ಟಾ ತರಲಾ?",
    },
    mood: "warm",
    urgency: "soon",
    sourceLabel: "mic",
    sourceMode: "demo",
    status: "ready",
  },
  {
    id: "note-diya-1",
    memberId: "diya",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 28).toISOString(),
    durationSec: 24,
    language: "en-IN",
    originalTranscript:
      "Guys, final jury presentation literally got moved up to Monday morning! Lowkey panicking, living on cutting chai, will call properly after I survive this.",
    englishSummary:
      "Diya's college jury presentation got moved up to Monday morning — feeling stressed and running on cutting chai.",
    translations: {
      "en-IN":
        "Guys, final jury presentation literally got moved up to Monday morning! Lowkey panicking, living on cutting chai, will call properly after I survive this.",
      "hi-IN":
        "सब लोग, मेरी फाइनल जूरी प्रेज़ेंटेशन सोमवार सुबह हो गई है! थोड़ी घबराहट हो रही है, कटिंग चाय पर ज़िंदा हूँ — निपटते ही अच्छे से कॉल करूँगी।",
      "kn-IN":
        "ಎಲ್ಲರಿಗೂ, ನನ್ನ ಫೈನಲ್ ಜ್ಯೂರಿ ಪ್ರೆಸೆಂಟೇಶನ್ ಸೋಮವಾರ ಬೆಳಿಗ್ಗೆಗೆ ಬಂದಿದೆ! ಸ್ವಲ್ಪ ಟೆನ್ಶನ್ ಆಗ್ತಿದೆ, ಕಟ್ಟಿಂಗ್ ಚಾಯ್ ಮೇಲೆ ನಡೆಯುತ್ತಿದೆ — ಮುಗಿದ ತಕ್ಷಣ ಕಾಲ್ ಮಾಡ್ತೀನಿ.",
    },
    mood: "worried",
    urgency: "today",
    sourceLabel: "whatsapp",
    sourceMode: "demo",
    status: "ready",
  },
  {
    id: "note-amma-1",
    memberId: "amma",
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 36).toISOString(),
    durationSec: 19,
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
  },
];

export const SEED_NUDGES: CallNudge[] = [
  {
    id: "nudge-ajji",
    memberId: "ajji",
    urgency: "today",
    headline: "Ajji mentioned her knee aches after the rain",
    reason: "It's been 6 days since your last call, and she sounded a little tired in her Mysuru voice note.",
    bestWindow: "Today · 6:30 PM (after her evening walk)",
    linkedNoteId: "note-ajji-1",
    starters: {
      "en-IN": [
        "Heard Mysuru smelled wonderful after the rain — how is your knee feeling today?",
        "Amma made avarekalu upma today, tell me your secret step for the tempering!",
      ],
      "hi-IN": [
        "सुना मैसूर में बारिश के बाद बहुत अच्छी खुशबू आई — आज आपका पैर कैसा है?",
        "अम्मा ने आज अवरेकालु उपमा बनाया, आपका तड़का वाला सीक्रेट बताइए न!",
      ],
      "kn-IN": [
        "ಮೈಸೂರಿನಲ್ಲಿ ಮಳೆ ಬಂತಂತೆ, ಇವತ್ತು ಕಾಲು ನೋವು ಹೇಗಿದೆ ಅಜ್ಜಿ?",
        "ಅಮ್ಮ ಇವತ್ತು ಅವರೆಕಾಳು ಉಪ್ಪಿಟ್ಟು ಮಾಡಿದ್ರಂತೆ, ನಿಮ್ಮ ಒಗ್ಗರಣೆ ಸೀಕ್ರೆಟ್ ಹೇಳಿ!",
      ],
    },
    sourceMode: "demo",
  },
  {
    id: "nudge-diya",
    memberId: "diya",
    urgency: "today",
    headline: "Diya's jury got moved up — quick hype call?",
    reason: "She's stressed about Monday morning's presentation and surviving on cutting chai.",
    bestWindow: "Today · 9:15 PM (post-studio break)",
    linkedNoteId: "note-diya-1",
    starters: {
      "en-IN": [
        "Two-minute vent break — show me one slide you're proud of, no advice unless you want it.",
        "Have you eaten actual dinner or just chai today? Ordering you something right now.",
      ],
      "hi-IN": [
        "दो मिनट का ब्रेक — बस एक स्लाइड दिखा दो जो तुम्हें सबसे अच्छी लगी, कोई ज्ञान नहीं दूँगा!",
        "आज असली खाना खाया या सिर्फ चाय? बोलो अभी कुछ ऑर्डर कर देता हूँ।",
      ],
      "kn-IN": [
        "ಎರಡು ನಿಮಿಷ ಬ್ರೇಕ್ ತಗೋ — ನಿಂಗೆ ಇಷ್ಟವಾದ ಒಂದು ಸ್ಲೈಡ್ ತೋರಿಸು, ಸಾಕು!",
        "ಇವತ್ತು ಸರಿಯಾಗಿ ಊಟ ಮಾಡಿದ್ದೀಯಾ ಇಲ್ಲ ಬರಿ ಚಾಯ್ ಆ? ಈಗಲೇ ಆರ್ಡರ್ ಮಾಡ್ಲಾ?",
      ],
    },
    sourceMode: "demo",
  },
  {
    id: "nudge-papa",
    memberId: "papa",
    urgency: "soon",
    headline: "Help Papa pick Amma's Sanganeri dupatta",
    reason: "Wrapping up his Jaipur site trip and flying/training back Saturday. Last called 4 days ago.",
    bestWindow: "Tomorrow · 8:00 AM (before site visit)",
    linkedNoteId: "note-papa-1",
    starters: {
      "en-IN": [
        "Send a quick photo of two dupattas — I'll pick before Amma finds out!",
        "Is Jaipur morning fog slowing down the Saturday train?",
      ],
      "hi-IN": [
        "दो दुपट्टों की फोटो भेज दो — अम्मा को पता चलने से पहले मैं चुन लूँगा!",
        "जयपुर की ठंड में शनिवार वाली ट्रेन टाइम पर है न?",
      ],
      "kn-IN": [
        "ಎರಡು ದುಪಟ್ಟಾ ಫೋಟೋ ಕಳಿಸಿ — ಅಮ್ಮಂಗೆ ಗೊತ್ತಾಗೋ ಮುಂಚೆ ನಾನೇ ಸೆಲೆಕ್ಟ್ ಮಾಡ್ತೀನಿ!",
        "ಜೈಪುರದಲ್ಲಿ ಚಳಿ ಹೇಗಿದೆ? ಶನಿವಾರ ಟ್ರೈನ್ ಟೈಮ್‌ಗೆ ಇದೆಯಾ?",
      ],
    },
    sourceMode: "demo",
  },
];

export const SEED_EPISODE: WeeklyEpisode = {
  id: "ep-sunday-52",
  editionLabel: "Sunday Edition · No. 12",
  title: "Rain in Mysuru, Chai in Mumbai",
  subtitle: "4 family voices woven across Kannada, Hindi & English",
  dateLabel: "Dec 21 – Dec 27",
  language: "en-IN",
  hostName: "Ananya",
  sourceMode: "demo",
  createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
  segments: [
    {
      id: "seg-1",
      speakerLabel: "Kaapi & Call Host · Ananya",
      role: "host",
      text: "Good morning family! Welcome to Sunday Edition 12 of Kaapi & Call — your weekly two-minute postcard across Mysuru, Bengaluru, Jaipur, and Mumbai. Pour yourself a cup of filter kaapi or chai, let's catch up.",
      englishCaption:
        "Welcome to Sunday Edition 12 of Kaapi & Call — across Mysuru, Bengaluru, Jaipur & Mumbai.",
      durationHintSec: 12,
    },
    {
      id: "seg-2",
      speakerLabel: "From Ajji · Mysuru (Kannada)",
      role: "update",
      memberId: "ajji",
      text: "Starting in Mysuru, Ajji sent a sweet rain-soaked update: it rained yesterday evening and smelled wonderful outside the house. Her knee aches a little, and she is warmly waiting for a Sunday call.",
      englishCaption:
        "Translated from Kannada: rain in Mysuru, mild knee ache, hoping to talk on Sunday.",
      durationHintSec: 13,
    },
    {
      id: "seg-3",
      speakerLabel: "From Papa · Jaipur (Hindi)",
      role: "update",
      memberId: "papa",
      text: "Up north in chilly Jaipur, Papa is wrapping his site visit tomorrow and hopping on Saturday's train home. Secret mission alert — he wants your vote on picking a Sanganeri dupatta for Amma!",
      englishCaption:
        "Translated from Hindi: Jaipur cold, Saturday train back, secret dupatta pick for Amma.",
      durationHintSec: 12,
    },
    {
      id: "seg-4",
      speakerLabel: "From Diya & Amma",
      role: "update",
      memberId: "diya",
      text: "In Mumbai, Diya's final jury presentation got bumped up to Monday morning — so she's running purely on cutting chai! And right on cue from Bengaluru, Amma made hot avarekalu upma, missed everyone, and asked us to make sure Diya eats real dinner tonight.",
      englishCaption:
        "Diya's Monday jury crunch + Amma's avarekalu upma reminder to eat properly.",
      durationHintSec: 15,
    },
    {
      id: "seg-5",
      speakerLabel: "Call Radar Highlight",
      role: "call_radar",
      text: "Two warm calls to make today: give Ajji 5 minutes after her evening walk to check on her knee, and send Diya a two-minute hype call before bed. One tiny call keeps everyone close.",
      englishCaption:
        "Call today: Ajji (6:30 PM) & Diya (9:15 PM).",
      durationHintSec: 10,
    },
    {
      id: "seg-6",
      speakerLabel: "Memory of the Week",
      role: "memory",
      text: "Before we wrap — we pinned the scanned handwritten Masala Dosa & Chutney card from 1998 on the Memory Wall. Ask Ajji this week why she wrote 'always add one spoon of love before roasting' in the margin!",
      englishCaption:
        "From the Memory Wall: 1998 handwritten recipe card waiting for Ajji's voice story.",
      durationHintSec: 11,
    },
    {
      id: "seg-7",
      speakerLabel: "Kaapi & Call Sign-Off",
      role: "outro",
      text: "That's a wrap on this Sunday's Kaapi & Call. Drop a 15-second voice note during the week in Hindi, Kannada, or Hinglish — next Sunday, we'll weave it right back together. Happy calling!",
      englishCaption:
        "Drop a note in Hindi, Kannada, or Hinglish anytime for next Sunday's show.",
      durationHintSec: 9,
    },
  ],
};

export const SEED_EPISODE_KN: WeeklyEpisode = {
  id: "ep-sunday-52-kn",
  editionLabel: "ಭಾನುವಾರದ ಆವೃತ್ತಿ · ನಂ. 12",
  title: "ಮೈಸೂರಿನ ಮಳೆ ಮತ್ತು ಮುಂಬೈ ಚಾಯ್",
  subtitle: "ಕನ್ನಡ, ಹಿಂದಿ & ಇಂಗ್ಲಿಷ್‌ನ 4 ಕುಟುಂಬ ಧ್ವನಿಗಳು",
  dateLabel: "Dec 21 – Dec 27",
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
      englishCaption:
        "Good morning family! Welcome to this week's Sunday Edition in Kannada.",
      durationHintSec: 12,
    },
    {
      id: "seg-kn-2",
      speakerLabel: "ಅಜ್ಜಿ · ಮೈಸೂರು",
      role: "update",
      memberId: "ajji",
      text: "ಮೈಸೂರಿನಲ್ಲಿ ನಿನ್ನೆ ಸಂಜೆ ಮಳೆ ಬಂತು, ಮನೆ ಮುಂದೆ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಘಮಘಮಿಸ್ತಾ ಇತ್ತು. ಅಜ್ಜಿಗೆ ಸ್ವಲ್ಪ ಕಾಲು ನೋವು ಇದೆ, ಇವತ್ತು ಸಂಜೆ 5 ನಿಮಿಷ ಕಾಲ್ ಮಾಡಿ ಮಾತಾಡಿ.",
      englishCaption:
        "Ajji shared about Mysuru rain and mild knee pain — call her this evening.",
      durationHintSec: 12,
    },
    {
      id: "seg-kn-3",
      speakerLabel: "ಅಪ್ಪ · ಜೈಪುರ",
      role: "update",
      memberId: "papa",
      text: "ಜೈಪುರದಲ್ಲಿ ಬೆಳಿಗ್ಗೆ ತುಂಬಾ ಚಳಿ ಶುರುವಾಗಿದೆ. ಶನಿವಾರ ಟ್ರೈನ್‌ನಲ್ಲಿ ವಾಪಸ್ ಬರ್ತಿದ್ದಾರೆ, ಅಮ್ಮನಿಗೆ ಸಾಂಗಾನೇರಿ ದುಪಟ್ಟಾ ತರೋಕೆ ನಿಮ್ಮ ಸಲಹೆ ಕೇಳಿದ್ದಾರೆ!",
      englishCaption:
        "Papa is returning Saturday from chilly Jaipur and wants help picking Amma's dupatta.",
      durationHintSec: 12,
    },
    {
      id: "seg-kn-4",
      speakerLabel: "ದಿಯಾ & ಅಮ್ಮ",
      role: "update",
      memberId: "diya",
      text: "ಮುಂಬೈನಲ್ಲಿ ದಿಯಾ ಫೈನಲ್ ಜ್ಯೂರಿ ಸೋಮವಾರ ಬೆಳಿಗ್ಗೆ ಇದೆ. ಬೆಂಗಳೂರಿನಲ್ಲಿ ಅಮ್ಮ ಬಿಸಿ ಅವರೆಕಾಳು ಉಪ್ಪಿಟ್ಟು ಮಾಡಿ, ದಿಯಾಗೆ ಸರಿಯಾಗಿ ಊಟ ಮಾಡೋಕೆ ಹೇಳಿದ್ದಾರೆ.",
      englishCaption:
        "Diya has her Monday jury; Amma made avarekalu upma and sent a dinner reminder.",
      durationHintSec: 13,
    },
  ],
};

export const SEED_MEMORIES: MemoryItem[] = [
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
        "We spotted your margin note about rainy mornings — who taught you that trick first?",
      "hi-IN":
        "हमें बारिश वाली सुबह का आपका छोटा सा नोट मिला — ये नुस्खा आपको सबसे पहले किसने सिखाया था?",
      "kn-IN":
        "ಮಳೆ ಬಂದ ಬೆಳಿಗ್ಗೆ ಬಗ್ಗೆ ನೀವು ಬರೆದ ಚಿಕ್ಕ ಟಿಪ್ಪಣಿ ಕಾಣಿಸಿತು — ಈ ಉಪಾಯ ನಿಮಗೆ ಮೊದಲು ಯಾರು ಹೇಳಿಕೊಟ್ಟಿದ್ದು?",
    },
    storyLanguage: "kn-IN",
    storyTranscript:
      "ನನ್ನ ಅಮ್ಮ ಮೈಸೂರು ಅರಮನೆ ಹತ್ತಿರದ ಮನೆಯಲ್ಲಿ ಹಿಟ್ಟು ರುಬ್ಬೋವಾಗ ಹೇಳ್ತಿದ್ರು — ಚಳಿ ಇದ್ದಾಗ ತಾಳ್ಮೆ ಇರಬೇಕು, ಅವಸರ ಮಾಡಿದ್ರೆ ದೋಸೆ ಗರಿಗರಿಯಾಗಲ್ಲ!",
    storyTranslations: {
      "en-IN":
        "My mother used to say while grinding batter near our old Mysuru house — in chilly weather, you need patience; rush it and the dosa won't turn crispy!",
      "hi-IN":
        "मेरी माँ मैसूर के पुराने घर में घोल पीसते वक्त कहती थीं — ठंड के मौसम में सब्र चाहिए, जल्दी करोगी तो डोसा कुरकुरा नहीं बनेगा!",
      "kn-IN":
        "ನನ್ನ ಅಮ್ಮ ಮೈಸೂರು ಅರಮನೆ ಹತ್ತಿರದ ಮನೆಯಲ್ಲಿ ಹಿಟ್ಟು ರುಬ್ಬೋವಾಗ ಹೇಳ್ತಿದ್ರು — ಚಳಿ ಇದ್ದಾಗ ತಾಳ್ಮೆ ಇರಬೇಕು, ಅವಸರ ಮಾಡಿದ್ರೆ ದೋಸೆ ಗರಿಗರಿಯಾಗಲ್ಲ!",
    },
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 72).toISOString(),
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
        "This card says 10:15 AM — what actually happened that morning before the wedding procession started?",
      "hi-IN":
        "इस कार्ड पर सुबह 10:15 लिखा है — उस दिन बारात निकलने से पहले असल में क्या मज़ेदार हुआ था?",
      "kn-IN":
        "ಈ ಕಾರ್ಡ್‌ನಲ್ಲಿ ಬೆಳಿಗ್ಗೆ 10:15 ಅಂತ ಇದೆ — ಆ ದಿನ ಮದುವೆ ಮುಹೂರ್ತಕ್ಕೂ ಮುಂಚೆ ನಿಜವಾಗಿ ಏನಾಯಿತು?",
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
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 120).toISOString(),
    sourceMode: "demo",
  },
  {
    id: "mem-terrace-2009",
    title: "Terrace Kite Evening — No Text on Back",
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
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 160).toISOString(),
    sourceMode: "demo",
  },
];
