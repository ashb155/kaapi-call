import { normalisePhone } from "./countries";
import { isTimeZone } from "./when";

export interface Contact {
  phone?: string;
  country?: string;
  timezone?: string;
}

const regions = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const isCountry = (code: unknown) => typeof code === "string" && /^[A-Z]{2}$/.test(code) && Boolean(regions.of(code));

/**
 * Checks the phone, country and time zone someone sent. Gives what to save, or a sentence saying what is
 * wrong. Only what was sent is checked, and a phone only if it changed: people added before numbers were
 * checked can still be edited.
 */
export function checkContact(sent: Record<string, unknown>, existing?: Contact): Contact | string {
  const { phone, country, timezone } = sent;
  const save: Contact = {};
  if (country !== undefined) {
    if (country !== "" && !isCountry(country)) return "Choose the country from the list.";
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
