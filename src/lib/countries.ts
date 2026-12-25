// Countries our families live in. No default: the person chooses.
// `emergency` is set only where an official page confirms it (address beside it).
// Otherwise it is null and the app shows no number.

export const COUNTRIES: { code: string; name: string; dial: string; emergency: string | null }[] = [
  // https://www.ambulance.vic.gov.au/calling-ambulance
  { code: "AU", name: "Australia", dial: "+61", emergency: "000" },
  { code: "BH", name: "Bahrain", dial: "+973", emergency: null },
  // https://bard.gov.bd/pages/static-pages/6922e00f933eb65569e25441
  { code: "BD", name: "Bangladesh", dial: "+880", emergency: "999" },
  // https://www.canada.ca/en/public-health/services/diseases/heart-health/stroke.html
  { code: "CA", name: "Canada", dial: "+1", emergency: "911" },
  // https://www.nfa.com.fj/
  { code: "FJ", name: "Fiji", dial: "+679", emergency: "910" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "FR", name: "France", dial: "+33", emergency: "112" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "DE", name: "Germany", dial: "+49", emergency: "112" },
  // https://www.hkfsd.gov.hk/eng/source/safety/uambu.htm
  { code: "HK", name: "Hong Kong", dial: "+852", emergency: "999" },
  // https://112.gov.in/about
  { code: "IN", name: "India", dial: "+91", emergency: "112" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "IE", name: "Ireland", dial: "+353", emergency: "112" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "IT", name: "Italy", dial: "+39", emergency: "112" },
  // https://www.hokeniryo.metro.tokyo.lg.jp/iryo/iryo_hoken/medical_info_eng/emergency_call
  { code: "JP", name: "Japan", dial: "+81", emergency: "119" },
  // http://www.ca.go.ke/sites/default/files/2026-04/Numbering%20Plan%20Kenya%20April%202026.pdf
  { code: "KE", name: "Kenya", dial: "+254", emergency: "112" },
  // https://www.moi.gov.kw/main/
  { code: "KW", name: "Kuwait", dial: "+965", emergency: "112" },
  // https://jknsabah.moh.gov.my/hkm/index.php/component/content/article/ng-mers-999-transformasi-baharu-sistem-kecemasan-negara-melalui-aplikasi-saveme-999?Itemid=101&catid=72
  { code: "MY", name: "Malaysia", dial: "+60", emergency: "999" },
  // https://ndrrmc.govmu.org/pages/general.aspx
  { code: "MU", name: "Mauritius", dial: "+230", emergency: "114" },
  // https://heoc.mohp.gov.np/information-portal/ambulance-nepal
  { code: "NP", name: "Nepal", dial: "+977", emergency: "102" },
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
  // https://www.westerncape.gov.za/local-government/know-who-you-can-call-emergency
  { code: "ZA", name: "South Africa", dial: "+27", emergency: "10177" },
  // https://world.seoul.go.kr/service/living/medical-facilities/
  { code: "KR", name: "South Korea", dial: "+82", emergency: "119" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "ES", name: "Spain", dial: "+34", emergency: "112" },
  // https://www.health.gov.lk/home/
  { code: "LK", name: "Sri Lanka", dial: "+94", emergency: "1990" },
  // https://digital-strategy.ec.europa.eu/en/policies/112
  { code: "SE", name: "Sweden", dial: "+46", emergency: "112" },
  // https://www.ch.ch/en/safety-and-justice/emergencies-and-danger
  { code: "CH", name: "Switzerland", dial: "+41", emergency: "144" },
  // https://nationalambulance.ae/en/contact-us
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

/**
 * Returns "+" and digits (E.164 shape), or null. A country code is added only
 * from the country the person chose.
 */
export function normalisePhone(raw: string, countryCode: string): string | null {
  const text = raw.trim();
  if (!/^\+?[\d\s()-]+$/.test(text)) return null;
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
  } else {
    const country = COUNTRIES.find((c) => c.code === countryCode);
    if (!country) return null;
    if (TRUNK_ZERO.has(country.code)) digits = digits.replace(/^0/, "");
    else if (country.dial === "+1") digits = digits.replace(/^1/, "");
    if (digits.startsWith("0") && country.code !== "IT") return null;
    digits = country.dial.slice(1) + digits;
  }

  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}
