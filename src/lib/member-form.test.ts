import assert from "node:assert/strict";
import { test } from "node:test";
import { phoneCheck, zonesIn } from "./member-form";

test("a phone shows its full number and country before saving", () => {
  const rows: [string, string, string, string][] = [
    ["9845012345", "US", "+19845012345", "+1 984 501 2345, United States"],
    ["(984) 501-2345", "CA", "+19845012345", "+1 984 501 2345, Canada"],
    ["+91 98765 43210", "US", "+919876543210", "+91 98765 43210, India"], // Indian number, living in the US
    ["098765 43210", "IN", "+919876543210", "+91 98765 43210, India"],
    ["+44 20 7946 0958", "", "+442079460958", "+44 207 946 0958, United Kingdom"],
    ["91234567", "SG", "+6591234567", "+65 9123 4567, Singapore"],
    // Two countries share +1, so without a choice we can't say which
    ["+1 984 501 2345", "IN", "+19845012345", "+1 984 501 2345, Canada or United States"],
  ];
  for (const [typed, country, number, shown] of rows) {
    assert.deepEqual(phoneCheck(typed, country), { number, shown }, typed);
  }
});

test("a country we don't list is never given a name", () => {
  const got = phoneCheck("+32 2 123 45 67", "IN");
  assert.equal(got?.number, "+3221234567");
  assert.match(got!.shown, /^\+3221234567, /);
  assert.doesNotMatch(got!.shown, /India|Belgium/);
});

test("a number that can't be dialled is refused", () => {
  assert.equal(phoneCheck("98765 43210", ""), null);
  assert.equal(phoneCheck("hello", "IN"), null);
  assert.equal(phoneCheck("+91 98765", "IN"), null);
});

test("a country brings its own time zones, and no country brings none", () => {
  assert.ok(zonesIn("US").includes("America/New_York"));
  assert.ok(zonesIn("US").includes("America/Los_Angeles"));
  assert.ok(!zonesIn("US").includes("Europe/London"));
  assert.equal(zonesIn("IN").length, 1);
  assert.deepEqual(zonesIn(""), []);
});
