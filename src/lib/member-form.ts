import { COUNTRIES, normalisePhone } from "./countries";

const PHONE_HELP = "Start with + and the country code.";

/** The number to save, and how to show it first, or null if it can't be dialled as typed. */
export function phoneCheck(raw: string, country: string): { number: string; shown: string } | null {
  const number = normalisePhone(raw, country);
  if (!number) return null;
  const owner = COUNTRIES.find((c) => number.startsWith(c.dial));
  if (!owner) return { number, shown: `${number}, check the country code` };

  const { dial } = owner;
  const local = number.slice(dial.length);
  const groups = dial === "+91" ? /(\d{5})(?=\d)/g : local.length === 8 ? /(\d{4})(?=\d)/g : /(\d{3})(?=\d{2})/g;
  // About 25 countries share +1, and telling them apart needs a list of every area code
  const name = dial === "+1" ? "a US, Canada or Caribbean number" : owner.name;
  return { number, shown: `${dial} ${local.replace(groups, "$1 ")}, ${name}` };
}

/**
 * What to send and say for the phone box. A saved number nobody touched is never sent: choosing a country
 * could turn an old local number into a stranger's. `refused` stops the save.
 */
export function phoneField(typed: string, country: string, saved?: { phone: string; country?: string }) {
  const text = typed.trim();
  const check = phoneCheck(text, country);
  if (text === (saved?.phone ?? "").trim()) {
    const known = text.startsWith("+") && check !== null;
    const inDoubt = text !== "" && !text.startsWith("+") && country !== (saved?.country ?? "");
    const note = known ? check.shown : inDoubt ? `Check this number. ${PHONE_HELP}` : "";
    return { send: undefined, note, ok: known, refused: false };
  }
  if (!text) return { send: "", note: "", ok: false, refused: false };
  if (!check) return { send: undefined, note: PHONE_HELP, ok: false, refused: true };
  return { send: check.number, note: check.shown, ok: true, refused: false };
}

/** Whether a chosen time zone can stay when the country changes. True when the browser can't say. */
export function zoneFits(zone: string, country: string): boolean {
  const zones = zonesIn(country);
  if (!zone || !zones.length) return true;
  // The same zone can have two names, such as Asia/Kolkata and Asia/Calcutta
  const official = (z: string) => new Intl.DateTimeFormat("en", { timeZone: z }).resolvedOptions().timeZone;
  return zones.map(official).includes(official(zone));
}

/** The time zones of a country, or none where the browser can't say, as in Firefox. */
export function zonesIn(country: string): string[] {
  if (!country) return [];
  const locale = new Intl.Locale("und", { region: country }) as Intl.Locale & {
    getTimeZones?: () => string[];
    timeZones?: string[]; // older browsers
  };
  return locale.getTimeZones?.() ?? locale.timeZones ?? [];
}
