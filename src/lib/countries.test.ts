import assert from "node:assert/strict";
import { test } from "node:test";
import { COUNTRIES, normalisePhone } from "./countries";

test("a number starting with + keeps its own country code", () => {
  assert.equal(normalisePhone("+44 20 7946 0958", "IN"), "+442079460958");
  assert.equal(normalisePhone(" +91-98765-43210 ", ""), "+919876543210");
  assert.equal(normalisePhone("0061 (4) 1234 5678", "IN"), "+61412345678");
  assert.equal(normalisePhone("+44 (0)20 7946 0958", ""), "+442079460958");
  assert.equal(normalisePhone("+39 (0)6 6982 1234", ""), "+390669821234");
  assert.equal(normalisePhone("+32 (0)2 123 45 67", ""), "+3221234567");
  assert.equal(normalisePhone("+91 098765 43210", ""), "+919876543210");
});

test("a local number without a country gives null", () => {
  assert.equal(normalisePhone("98765 43210", ""), null);
  assert.equal(normalisePhone("98765 43210", "XX"), null);
});

test("a local number uses the chosen country and drops its trunk prefix", () => {
  assert.equal(normalisePhone("098765 43210", "IN"), "+919876543210");
  assert.equal(normalisePhone("98765 43210", "IN"), "+919876543210");
  assert.equal(normalisePhone("020 7946 0958", "GB"), "+442079460958");
  assert.equal(normalisePhone("1 (415) 555-2671", "US"), "+14155552671");
  assert.equal(normalisePhone("(415) 555-2671", "CA"), "+14155552671");
  assert.equal(normalisePhone("9123 4567", "SG"), "+6591234567");
  assert.equal(normalisePhone("06 6982 1234", "IT"), "+390669821234");
});

test("letters and rubbish give null", () => {
  for (const bad of [
    "", "   ", "abc", "98765 4321O", "call 9876543210", "98+76543210", "++919876543210",
    "+0 9876543210", "+1234567", "+1234567890123456", "12345", "00", "+",
    "9876543210 ext 2",
  ]) {
    assert.equal(normalisePhone(bad, "IN"), null, bad);
  }
  // No national number in Spain starts with 0.
  assert.equal(normalisePhone("0612 345 678", "ES"), null);
});

test("countries are sorted by name, unique and well formed", () => {
  const names = COUNTRIES.map((c) => c.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en")));
  assert.equal(new Set(COUNTRIES.map((c) => c.code)).size, COUNTRIES.length);
  for (const c of COUNTRIES) {
    assert.match(c.code, /^[A-Z]{2}$/);
    assert.match(c.dial, /^\+[1-9]\d{0,2}$/);
    if (c.emergency !== null) assert.match(c.emergency, /^\d{3,5}$/);
    // Every country has a length entry, so this returns instead of throwing.
    assert.equal(normalisePhone("1", c.code), null);
  }
});

test("a number of the wrong length can't ring a stranger", () => {
  const rows: [string, string, string | null][] = [
    ["919876543210", "IN", "+919876543210"],
    ["919876543210", "US", null],
    ["001 91 9876543210", "SG", null],
    ["9876543210", "SG", null],
    ["0919876543210", "IN", "+919876543210"],
    ["447911123456", "GB", "+447911123456"],
    ["393331234567", "IT", "+393331234567"],
    ["0011 91 98765 43210", "AU", null],
    ["5552671", "US", null],
    ["1234567", "IN", null],
    ["+91 98765 4321", "", null],
    ["+91 98765 4321", "IN", null],
    ["+91 98765 4321", "US", null],
    ["9198765432", "IN", "+919198765432"],
    ["(415) 555-2671", "US", "+14155552671"],
    ["(415) 555-2671", "CA", "+14155552671"],
    ["06 6982 1234", "IT", "+390669821234"],
    ["+44 20 7946 0958", "IN", "+442079460958"],
    ["112", "IN", null],
    ["919876543210", "", null],
  ];
  for (const [raw, country, expected] of rows) {
    assert.equal(normalisePhone(raw, country), expected, `${raw} + ${country}`);
  }
});

test("pasted forms give the normal number", () => {
  for (const raw of [
    "(+91) 98765 43210",
    "98765.43210",
    "98765\u201143210",
    "98765\u201343210",
    "\uFF0B91 98765 43210",
    "\u200E+91 98765 43210\u200F",
    "\u202A+91 98765 43210\u202C",
    "\u2066\u202B\u202D\u202E+91 98765 43210\u2067\u2068\u2069",
  ]) {
    assert.equal(normalisePhone(raw, "IN"), "+919876543210", JSON.stringify(raw));
  }
  assert.equal(normalisePhone("415.555.2671", "US"), "+14155552671");
  for (const bad of ["(+91) 98765 4321O", "..........", "98765_43210", "9876543210 (+91)"]) {
    assert.equal(normalisePhone(bad, "IN"), null, bad);
  }
});

test("Indian-script digits are read as 0 to 9", () => {
  // Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam.
  for (const zero of [0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66]) {
    const typed = "9876543210".replace(/\d/g, (d) => String.fromCodePoint(zero + Number(d)));
    assert.equal(normalisePhone(typed, "IN"), "+919876543210", typed);
  }
});

// A copy of the table: it can't prove a number is right. This number may be
// dialled in a real emergency, so change one only after opening an official
// page, and put its address beside it in countries.ts.
test("emergency numbers change only on purpose", () => {
  const expected = {
    AU: "000", BH: null, BD: "999", CA: null, FJ: null, FR: "112", DE: "112", HK: "999",
    IN: "112", IE: "112", IT: "112", JP: "119", KE: "922", KW: "112", MY: "999", MU: "114",
    NP: null, NL: "112", NZ: "111", OM: "9999", QA: "999", SA: "997", SG: "995", ZA: null,
    KR: "119", ES: "112", LK: "1990", SE: "112", CH: "144", AE: "998", GB: "999", US: "911",
  };
  assert.deepEqual(Object.fromEntries(COUNTRIES.map((c) => [c.code, c.emergency])), expected);
});

test("a number pasted without its + never gets the country code twice", () => {
  const rows: [string, string, string | null][] = [
    ["49 4131 12345", "DE", null],
    ["49 341 123456", "DE", null],
    ["64 9 123 4567", "NZ", null],
    ["64 21 123 456", "NZ", null],
    ["39 02 123456", "IT", null],
    ["46 8 123 456", "SE", null],
    ["60 3 123 4567", "MY", null],
    ["82 2 1234 5678", "KR", null],
    // A typed 0 proves it is local. An Italian mobile can start with 39.
    ["06 491 2345", "NZ", "+6464912345"],
    ["391 123 4567", "IT", "+393911234567"],
  ];
  for (const [raw, country, expected] of rows) {
    assert.equal(normalisePhone(raw, country), expected, `${raw} + ${country}`);
  }
});

test("zero-width characters are ignored", () => {
  assert.equal(normalisePhone("\uFEFF+91\u200B98765\u200C432\u200D10", ""), "+919876543210");
});
