import { normalisePhone } from "./countries";
import { isSupportedLang } from "./languages";
import { isTimeZone } from "./when";

export interface Contact {
  phone?: string;
  country?: string;
  timezone?: string;
}

// Every country code in ISO 3166-1. Intl also has names for codes that aren't countries, such as EU and ZZ.
const COUNTRY_CODES = new Set(
  (
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
    "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
    "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ " +
    "NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
    "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
    "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
  ).split(" ")
);

/** What is wrong with something typed, or null. What is saved already can stay, however long it is. */
export function checkText(what: string, typed: unknown, most: number, existing = ""): string | null {
  if (typeof typed !== "string") return `${what} has to be text.`;
  return typed.trim().length > most && typed.trim() !== existing.trim() ? `${what} can have ${most} characters at most.` : null;
}

const TEXTS = [
  ["name", "A name", 60],
  ["relation", "A relation", 40],
  ["city", "A city", 60],
  ["bio", "What you write about them", 500],
] as const;

/**
 * Checks the texts, phone, country, time zone and language someone sent. Gives what to save, or a sentence saying
 * what is wrong. Only what was sent is checked, and a phone or a text only if it changed: people added before these were
 * checked can still be edited.
 */
export function checkContact(sent: Record<string, unknown>, existing?: Contact & { [field in (typeof TEXTS)[number][0]]: string }): Contact | string {
  const { phone, country, timezone, preferredLang } = sent;
  const save: Contact = {};
  for (const [field, what, most] of TEXTS) {
    const problem = sent[field] === undefined ? null : checkText(what, sent[field], most, existing?.[field]);
    if (problem) return problem;
  }
  if (preferredLang !== undefined && !(typeof preferredLang === "string" && isSupportedLang(preferredLang))) {
    return "Choose the language from the list.";
  }
  if (country !== undefined) {
    if (country !== "" && !COUNTRY_CODES.has(country as string)) return "Choose the country from the list.";
    save.country = country as string;
  }
  if (timezone !== undefined) {
    if (timezone !== "" && !isTimeZone(timezone)) return "We don't know that time zone. Choose one from the list.";
    save.timezone = timezone as string;
  }
  if (phone !== undefined) {
    const typed = typeof phone === "string" ? phone.trim() : null;
    const number =
      typed === "" || typed === existing?.phone
        ? typed
        : typed && normalisePhone(typed, save.country ?? existing?.country ?? "");
    if (number === null) return "That phone number isn't complete. Start with + and the country code.";
    save.phone = number;
  }
  return save;
}
