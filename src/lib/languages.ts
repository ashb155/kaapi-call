import type { SupportedLang } from "./types";

export type VoiceGender = "female" | "male";

export interface LanguageMeta {
  code: SupportedLang;
  label: string;
  nativeLabel: string;
  shortLabel: string;
  hostName: string;
  v4Speaker: string;
  v4MaleSpeaker: string;
  v3Speaker: string;
  v3MaleSpeaker: string;
  browserLocale: string;
  scriptNote: string;
}

export const LANGUAGES: Record<SupportedLang, LanguageMeta> = {
  "en-IN": {
    code: "en-IN",
    label: "English / Hinglish",
    nativeLabel: "English",
    shortLabel: "EN",
    hostName: "Ananya",
    v4Speaker: "ishita_enhi_companion",
    v4MaleSpeaker: "shubh_enhi_companion",
    v3Speaker: "priya",
    v3MaleSpeaker: "shubh",
    browserLocale: "en-IN",
    scriptNote: "Natural Indian English & Hinglish warmth",
  },
  "hi-IN": {
    code: "hi-IN",
    label: "Hindi",
    nativeLabel: "हिन्दी",
    shortLabel: "HI",
    hostName: "Kavya",
    v4Speaker: "kavya_hi_conversational",
    v4MaleSpeaker: "kabir_hi_conversational",
    v3Speaker: "ishita",
    v3MaleSpeaker: "kabir",
    browserLocale: "hi-IN",
    scriptNote: "Warm family-friendly Hindi",
  },
  "kn-IN": {
    code: "kn-IN",
    label: "Kannada",
    nativeLabel: "ಕನ್ನಡ",
    shortLabel: "KN",
    hostName: "Chaitra",
    v4Speaker: "chaitra_kn_conversation",
    v4MaleSpeaker: "chetan_kn_conversation",
    v3Speaker: "kavitha",
    v3MaleSpeaker: "anand",
    browserLocale: "kn-IN",
    scriptNote: "Gentle conversational Kannada",
  },
  "ta-IN": {
    code: "ta-IN",
    label: "Tamil",
    nativeLabel: "தமிழ்",
    shortLabel: "TA",
    hostName: "Meenakshi",
    v4Speaker: "meenakshi_ta_narration",
    v4MaleSpeaker: "arun_ta_customer",
    v3Speaker: "kavitha",
    v3MaleSpeaker: "gokul",
    browserLocale: "ta-IN",
    scriptNote: "Warm spoken Tamil",
  },
  "te-IN": {
    code: "te-IN",
    label: "Telugu",
    nativeLabel: "తెలుగు",
    shortLabel: "TE",
    hostName: "Sravani",
    v4Speaker: "sravani_te_companion",
    v4MaleSpeaker: "charan_te_companion",
    v3Speaker: "roopa",
    v3MaleSpeaker: "tarun",
    browserLocale: "te-IN",
    scriptNote: "Affectionate Telugu phrasing",
  },
  "ml-IN": {
    code: "ml-IN",
    label: "Malayalam",
    nativeLabel: "മലയാളം",
    shortLabel: "ML",
    hostName: "Anagha",
    v4Speaker: "anagha_ml_companion",
    v4MaleSpeaker: "midhun_ml_companion",
    v3Speaker: "kavitha",
    v3MaleSpeaker: "anand",
    browserLocale: "ml-IN",
    scriptNote: "Calm family Malayalam",
  },
  "bn-IN": {
    code: "bn-IN",
    label: "Bengali",
    nativeLabel: "বাংলা",
    shortLabel: "BN",
    hostName: "Roopa",
    v4Speaker: "roopa_bn_conversational",
    v4MaleSpeaker: "arnab_bn_conversation",
    v3Speaker: "rupali",
    v3MaleSpeaker: "dev",
    browserLocale: "bn-IN",
    scriptNote: "Warm Bengali storytelling tone",
  },
  "mr-IN": {
    code: "mr-IN",
    label: "Marathi",
    nativeLabel: "मराठी",
    shortLabel: "MR",
    hostName: "Ishita",
    v4Speaker: "ishita_mr_conversational",
    v4MaleSpeaker: "nilesh_mr_conversation",
    v3Speaker: "priya",
    v3MaleSpeaker: "soham",
    browserLocale: "mr-IN",
    scriptNote: "Respectful homely Marathi",
  },
  "gu-IN": {
    code: "gu-IN",
    label: "Gujarati",
    nativeLabel: "ગુજરાતી",
    shortLabel: "GU",
    hostName: "Pooja",
    v4Speaker: "pooja_gu_conversational",
    v4MaleSpeaker: "bhavik_gu_conversation",
    v3Speaker: "neha",
    v3MaleSpeaker: "dev",
    browserLocale: "gu-IN",
    scriptNote: "Friendly Gujarati family tone",
  },
  "pa-IN": {
    code: "pa-IN",
    label: "Punjabi",
    nativeLabel: "ਪੰਜਾਬੀ",
    shortLabel: "PA",
    hostName: "Harpreet",
    v4Speaker: "harpreet_pa_narration",
    v4MaleSpeaker: "anand_pa_conversation",
    v3Speaker: "simran",
    v3MaleSpeaker: "anand",
    browserLocale: "pa-IN",
    scriptNote: "Lively warm Punjabi",
  },
  "od-IN": {
    code: "od-IN",
    label: "Odia",
    nativeLabel: "ଓଡ଼ିଆ",
    shortLabel: "OD",
    hostName: "Rashmita",
    v4Speaker: "rashmita_or_companion",
    v4MaleSpeaker: "niranjan_or_companion",
    v3Speaker: "shreya",
    v3MaleSpeaker: "ratan",
    browserLocale: "or-IN",
    scriptNote: "Gentle conversational Odia",
  },
};

export const QUICK_LANGUAGE_CODES: SupportedLang[] = ["en-IN", "hi-IN", "kn-IN"];

export const LANGUAGE_LIST: LanguageMeta[] = [
  LANGUAGES["en-IN"],
  LANGUAGES["hi-IN"],
  LANGUAGES["kn-IN"],
  LANGUAGES["ta-IN"],
  LANGUAGES["te-IN"],
  LANGUAGES["ml-IN"],
  LANGUAGES["bn-IN"],
  LANGUAGES["mr-IN"],
  LANGUAGES["gu-IN"],
  LANGUAGES["pa-IN"],
  LANGUAGES["od-IN"],
];

export const INDIAN_LANGUAGE_COUNT = LANGUAGE_LIST.filter((l) => l.code !== "en-IN").length;

export function isSupportedLang(value: string | null | undefined): value is SupportedLang {
  return Boolean(value && Object.hasOwn(LANGUAGES, value));
}

export function formatLangLabel(code: SupportedLang): string {
  return LANGUAGES[code]?.nativeLabel ?? code;
}

export function getDaysUntilSundayLabel(): string {
  const now = new Date();
  const day = now.getDay(); // 0 = Sun
  const daysLeft = day === 0 ? 0 : 7 - day;
  if (daysLeft === 0) return "Sunday Edition drops today";
  if (daysLeft === 1) return "Next Kaapi & Call · Tomorrow";
  return `Next Kaapi & Call · Sunday (${daysLeft}d)`;
}
