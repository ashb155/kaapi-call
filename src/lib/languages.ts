import type { SupportedLang } from "./types";

export interface LanguageMeta {
  code: SupportedLang;
  label: string;
  nativeLabel: string;
  shortLabel: string;
  hostName: string;
  v4Speaker: string;
  v3Speaker: string;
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
    v3Speaker: "priya",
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
    v3Speaker: "ishita",
    browserLocale: "hi-IN",
    scriptNote: "Warm family-friendly Hindi",
  },
  "kn-IN": {
    code: "kn-IN",
    label: "Kannada",
    nativeLabel: "ಕನ್ನಡ",
    shortLabel: "KN",
    hostName: "Kavitha",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "kavitha",
    browserLocale: "kn-IN",
    scriptNote: "Gentle conversational Kannada",
  },
  "ta-IN": {
    code: "ta-IN",
    label: "Tamil",
    nativeLabel: "தமிழ்",
    shortLabel: "TA",
    hostName: "Meera",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "kavitha",
    browserLocale: "ta-IN",
    scriptNote: "Warm spoken Tamil",
  },
  "te-IN": {
    code: "te-IN",
    label: "Telugu",
    nativeLabel: "తెలుగు",
    shortLabel: "TE",
    hostName: "Sravani",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "roopa",
    browserLocale: "te-IN",
    scriptNote: "Affectionate Telugu phrasing",
  },
  "ml-IN": {
    code: "ml-IN",
    label: "Malayalam",
    nativeLabel: "മലയാളം",
    shortLabel: "ML",
    hostName: "Lakshmi",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "kavitha",
    browserLocale: "ml-IN",
    scriptNote: "Calm family Malayalam",
  },
  "bn-IN": {
    code: "bn-IN",
    label: "Bengali",
    nativeLabel: "বাংলা",
    shortLabel: "BN",
    hostName: "Rima",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "rupali",
    browserLocale: "bn-IN",
    scriptNote: "Warm Bengali storytelling tone",
  },
  "mr-IN": {
    code: "mr-IN",
    label: "Marathi",
    nativeLabel: "मराठी",
    shortLabel: "MR",
    hostName: "Aditi",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "priya",
    browserLocale: "mr-IN",
    scriptNote: "Respectful homely Marathi",
  },
  "gu-IN": {
    code: "gu-IN",
    label: "Gujarati",
    nativeLabel: "ગુજરાતી",
    shortLabel: "GU",
    hostName: "Neha",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "neha",
    browserLocale: "gu-IN",
    scriptNote: "Friendly Gujarati family tone",
  },
  "pa-IN": {
    code: "pa-IN",
    label: "Punjabi",
    nativeLabel: "ਪੰਜਾਬੀ",
    shortLabel: "PA",
    hostName: "Simran",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "simran",
    browserLocale: "pa-IN",
    scriptNote: "Lively warm Punjabi",
  },
  "od-IN": {
    code: "od-IN",
    label: "Odia",
    nativeLabel: "ଓଡ଼ିଆ",
    shortLabel: "OD",
    hostName: "Shreya",
    v4Speaker: "ishita_enhi_companion",
    v3Speaker: "shreya",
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
  return Boolean(value && value in LANGUAGES);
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
