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
  }
});

// This number may be dialled in a real emergency. Change one only after
// opening an official page, and put its address beside it in countries.ts.
test("emergency numbers match what official pages confirmed", () => {
  const confirmed = {
    AU: "000",
    BH: null,
    BD: "999",
    CA: "911",
    FJ: "910",
    FR: "112",
    DE: "112",
    HK: "999",
    IN: "112",
    IE: "112",
    IT: "112",
    JP: "119",
    KE: "112",
    KW: "112",
    MY: "999",
    MU: "114",
    NP: "102",
    NL: "112",
    NZ: "111",
    OM: "9999",
    QA: "999",
    SA: "997",
    SG: "995",
    ZA: "10177",
    KR: "119",
    ES: "112",
    LK: "1990",
    SE: "112",
    CH: "144",
    AE: "998",
    GB: "999",
    US: "911",
  };
  assert.deepEqual(Object.fromEntries(COUNTRIES.map((c) => [c.code, c.emergency])), confirmed);
});
