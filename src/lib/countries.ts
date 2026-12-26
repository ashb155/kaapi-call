// Countries our families live in. No default: the person chooses.
// `emergency` is set only where an official page confirms it (address beside it).
// Otherwise it is null and the app shows no number.

export const COUNTRIES: { code: string; name: string; dial: string; emergency: string | null }[] = [
  // https://www.healthdirect.gov.au/calling-triple-zero
  { code: "AU", name: "Australia", dial: "+61", emergency: "000" },
  { code: "BH", name: "Bahrain", dial: "+973", emergency: null },
  // https://bard.gov.bd/pages/static-pages/6922e00f933eb65569e25441
  { code: "BD", name: "Bangladesh", dial: "+880", emergency: "999" },
  // None: 911 is not everywhere. Nunavut has no 911 service.
  // https://rcmp.ca/en/nunavut/news/2025/12/4348432
  { code: "CA", name: "Canada", dial: "+1", emergency: null },
  // None: official pages disagree. The fire authority says 910 (https://www.nfa.com.fj/),
  // the Health Ministry's contact page says 911.
  { code: "FJ", name: "Fiji", dial: "+679", emergency: null },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "FR", name: "France", dial: "+33", emergency: "112" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "DE", name: "Germany", dial: "+49", emergency: "112" },
  // https://www.hkfsd.gov.hk/eng/source/safety/uambu.htm
  { code: "HK", name: "Hong Kong", dial: "+852", emergency: "999" },
  // Live everywhere, but the official page says ambulance "will be integrated", so never
  // call this an ambulance number. Aneesh chose to show it (D20). https://112.gov.in/about
  { code: "IN", name: "India", dial: "+91", emergency: "112" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "IE", name: "Ireland", dial: "+353", emergency: "112" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "IT", name: "Italy", dial: "+39", emergency: "112" },
  // https://www.fdma.go.jp/publication/portal/items/portal002_english.pdf
  { code: "JP", name: "Japan", dial: "+81", emergency: "119" },
  // https://gaa.go.ke/national-ambulance-dispatch-centre-revolutionise-emergency-response
  // and page 37 of the Communications Authority numbering plan, April 2026.
  { code: "KE", name: "Kenya", dial: "+254", emergency: "922" },
  // https://www.moi.gov.kw/main/
  { code: "KW", name: "Kuwait", dial: "+965", emergency: "112" },
  // https://www.mygov.gov.my/ms-MY/blog/68a2f1c3bad5160ae6cf0055
  { code: "MY", name: "Malaysia", dial: "+60", emergency: "999" },
  // https://ndrrmc.govmu.org/pages/general.aspx
  { code: "MU", name: "Mauritius", dial: "+230", emergency: "114" },
  // None: the official page does not say 102 covers the whole country.
  // https://heoc.mohp.gov.np/information-portal/ambulance-nepal
  { code: "NP", name: "Nepal", dial: "+977", emergency: null },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "NL", name: "Netherlands", dial: "+31", emergency: "112" },
  // https://www.police.govt.nz/contact-us/calling-emergency-111
  { code: "NZ", name: "New Zealand", dial: "+64", emergency: "111" },
  // https://www.fm.gov.om/en/visitors/travel-advice-for-visitors/
  { code: "OM", name: "Oman", dial: "+968", emergency: "9999" },
  // https://hamad.qa/EN/Hospitals-and-services/Ambulance-Service
  { code: "QA", name: "Qatar", dial: "+974", emergency: "999" },
  // https://apd.gov.sa/web/content/84583
  { code: "SA", name: "Saudi Arabia", dial: "+966", emergency: "997" },
  // https://scdf.gov.sg/home/about-us/information-on-ems/scdf-emergency-medical-services
  { code: "SG", name: "Singapore", dial: "+65", emergency: "995" },
  // None: only a provincial page confirms 10177.
  // https://www.westerncape.gov.za/local-government/know-who-you-can-call-emergency
  { code: "ZA", name: "South Africa", dial: "+27", emergency: null },
  // https://english.visitkorea.or.kr/svc/contents/contentsView.do?vcontsId=248145
  { code: "KR", name: "South Korea", dial: "+82", emergency: "119" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "ES", name: "Spain", dial: "+34", emergency: "112" },
  // https://www.health.gov.lk/home/
  { code: "LK", name: "Sri Lanka", dial: "+94", emergency: "1990" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "SE", name: "Sweden", dial: "+46", emergency: "112" },
  // https://www.ch.ch/en/safety-and-justice/emergencies-and-danger
  { code: "CH", name: "Switzerland", dial: "+41", emergency: "144" },
  // https://u.ae/en/information-and-services/justice-safety-and-the-law/safety/handling-emergencies
  { code: "AE", name: "United Arab Emirates", dial: "+971", emergency: "998" },
  // https://www.gov.uk/guidance/999-and-112-the-uks-national-emergency-numbers
  { code: "GB", name: "United Kingdom", dial: "+44", emergency: "999" },
  // https://www.cdc.gov/stroke/signs-symptoms/index.html
  { code: "US", name: "United States", dial: "+1", emergency: "911" },
];

// Where a local number is written with a leading 0 that is dropped abroad.
// Italy is not here: its 0 is part of the number.
const TRUNK_ZERO = new Set(
  "AU BD CH DE FR GB IE IN JP KE KR LK MY NL NP NZ AE SA SE ZA".split(" "),
);

// Shortest and longest national number: digits after the country code, without
// a trunk 0. From national numbering plans filed with the ITU, the ITU dialling
// annex (Operational Bulletin 994) and regulators. Sources are in the Task 7 report.
const LENGTHS: Record<string, [number, number]> = {
  AU: [9, 9], BH: [8, 8], BD: [6, 10], CA: [10, 10], FJ: [7, 7], FR: [9, 9], DE: [5, 11],
  HK: [8, 8], IN: [10, 10], IE: [7, 9], IT: [6, 11], JP: [9, 10], KE: [7, 9], KW: [8, 8],
  MY: [7, 10], MU: [7, 8], NP: [8, 10], NL: [9, 9], NZ: [8, 10], OM: [8, 8], QA: [8, 8],
  SA: [9, 9], SG: [8, 8], ZA: [9, 9], KR: [8, 11], ES: [9, 9], LK: [9, 9], SE: [7, 9],
  CH: [9, 9], AE: [8, 9], GB: [9, 10], US: [10, 10],
};

function fits(code: string, national: string): boolean {
  const [min, max] = LENGTHS[code];
  return national.length >= min && national.length <= max;
}

// Devanagari to Malayalam digits sit at the same place in each script's block.
const INDIC_DIGIT = /[\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/g;

/** Turns what people paste into plain digits, spaces, dashes, dots, brackets and "+". */
function tidy(raw: string): string {
  return raw
    .normalize("NFKC") // full-width plus and digits, non-breaking space and hyphen
    .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "") // zero-width and direction marks
    .replace(INDIC_DIGIT, (d) => String((d.charCodeAt(0) & 0x7f) - 0x66))
    .trim()
    .replace(/^\(\s*\+/, "+(");
}

/**
 * Returns "+" and digits (E.164 shape), or null. A country code is added only
 * from the country the person chose. A listed country's number of the wrong
 * length is refused, because it could ring a stranger.
 */
export function normalisePhone(raw: string, countryCode: string): string | null {
  const text = tidy(raw);
  if (!/^\+?[\d\s().\u2010-\u2015-]+$/.test(text)) return null;
  let digits = text.replace(/\D/g, "");

  if (text.startsWith("+") || digits.startsWith("00")) {
    if (!text.startsWith("+")) digits = digits.slice(2);
    // "+44 (0)20 ..." shows the trunk 0 for local callers. Italy's 0 stays.
    if (!digits.startsWith("39") && text.includes("(0)")) {
      digits = text.replace("(0)", "").replace(/\D/g, "").replace(/^00/, "");
    }
    // Also typed without brackets: "+91 098765 ...".
    const extra = COUNTRIES.find(
      (c) => TRUNK_ZERO.has(c.code) && digits.startsWith(`${c.dial.slice(1)}0`),
    );
    if (extra) digits = digits.replace(`${extra.dial.slice(1)}0`, extra.dial.slice(1));
    // US and Canada share +1 and the same length. Unlisted countries aren't checked.
    const known = COUNTRIES.find((c) => digits.startsWith(c.dial.slice(1)));
    if (known && !fits(known.code, digits.slice(known.dial.length - 1))) return null;
  } else {
    const country = COUNTRIES.find((c) => c.code === countryCode);
    if (!country) return null;
    // A typed 0 proves the number is local.
    const typedZero = digits.startsWith("0");
    if (TRUNK_ZERO.has(country.code)) digits = digits.replace(/^0/, "");
    else if (country.dial === "+1") digits = digits.replace(/^1/, "");
    if (digits.startsWith("0") && country.code !== "IT") return null;
    const dial = country.dial.slice(1);
    // Without that 0, "49 341 123456" could be local or already carry its code.
    // Guessing could ring a stranger. Italy: only "39 0..." is in doubt, as
    // mobiles start with 39 too.
    const rest = digits.slice(dial.length);
    if (
      !typedZero &&
      digits.startsWith(dial) &&
      (country.code !== "IT" || rest.startsWith("0")) &&
      fits(country.code, digits) &&
      fits(country.code, rest)
    ) {
      return null;
    }
    // Too long, but it is the chosen country's code and then a whole number.
    if (
      digits.length > LENGTHS[country.code][1] &&
      digits.startsWith(dial) &&
      fits(country.code, rest)
    ) {
      digits = rest;
    }
    if (!fits(country.code, digits)) return null;
    digits = dial + digits;
  }

  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}
