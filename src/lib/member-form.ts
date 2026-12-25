import { COUNTRIES, normalisePhone } from "./countries";

/** The number to save, and how to show it first, or null if it can't be dialled as typed. */
export function phoneCheck(raw: string, country: string): { number: string; shown: string } | null {
  const number = normalisePhone(raw, country);
  if (!number) return null;
  const owners = COUNTRIES.filter((c) => number.startsWith(c.dial));
  if (!owners.length) return { number, shown: `${number}, check the country code` };

  const { dial } = owners[0];
  const local = number.slice(dial.length);
  const groups = dial === "+91" ? /(\d{5})(?=\d)/g : local.length === 8 ? /(\d{4})(?=\d)/g : /(\d{3})(?=\d{2})/g;
  // The US and Canada share +1, and only the person choosing knows which it is
  const chosen = owners.filter((c) => c.code === country);
  const names = (chosen.length ? chosen : owners).map((c) => c.name);
  return { number, shown: `${dial} ${local.replace(groups, "$1 ")}, ${names.join(" or ")}` };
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
