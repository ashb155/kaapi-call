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
};

export const LANGUAGE_LIST: LanguageMeta[] = [
  LANGUAGES["en-IN"],
  LANGUAGES["hi-IN"],
  LANGUAGES["kn-IN"],
];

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
