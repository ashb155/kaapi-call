import assert from "node:assert/strict";
import { test } from "node:test";
import { phoneCheck, phoneField, zoneFits, zonesIn } from "./member-form";

test("a phone shows its full number and country before saving", () => {
  const rows: [string, string, string, string][] = [
    ["9845012345", "US", "+19845012345", "+1 984 501 2345, a US, Canada or Caribbean number"],
    ["(984) 501-2345", "CA", "+19845012345", "+1 984 501 2345, a US, Canada or Caribbean number"],
    ["+91 98765 43210", "US", "+919876543210", "+91 98765 43210, India"], // Indian number, living in the US
    ["098765 43210", "IN", "+919876543210", "+91 98765 43210, India"],
    ["+44 20 7946 0958", "", "+442079460958", "+44 207 946 0958, United Kingdom"],
    ["91234567", "SG", "+6591234567", "+65 9123 4567, Singapore"],
    // Jamaica. Many countries share +1, so no single one is ever named
    ["+1 876 501 2345", "US", "+18765012345", "+1 876 501 2345, a US, Canada or Caribbean number"],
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

test("only a phone the person changed is sent", () => {
  const old = { phone: "9876543210", country: "" };
  // Choosing a country must not turn a saved local number into someone else's
  const moved = phoneField("9876543210", "US", old);
  assert.equal(moved.send, undefined);
  assert.equal(moved.refused, false);
  assert.match(moved.note, /check this number/i);
  assert.doesNotMatch(moved.note, /\+1/);

  assert.deepEqual(phoneField("9876543210", "", old), { send: undefined, note: "", ok: false, refused: false });
  assert.equal(phoneField("+919876543210", "US", { phone: "+919876543210", country: "IN" }).note, "+91 98765 43210, India");
  assert.equal(phoneField("+919876543210", "US", { phone: "+919876543210", country: "IN" }).send, undefined);

  const typed = phoneField("98765 43210", "IN", old);
  assert.deepEqual([typed.send, typed.note, typed.ok], ["+919876543210", "+91 98765 43210, India", true]);
  assert.equal(phoneField("", "US", old).send, ""); // taken out on purpose
  assert.deepEqual(phoneField("12", "IN", old), {
    send: undefined,
    note: "Start with + and the country code.",
    ok: false,
    refused: true,
  });
  assert.equal(phoneField("", "", undefined).refused, false); // a new person without a phone
});

test("a time zone fits only its own country, under either of its names", () => {
  assert.equal(zoneFits("Asia/Kolkata", "IN"), true);
  assert.equal(zoneFits("Asia/Calcutta", "IN"), true);
  assert.equal(zoneFits("Asia/Kolkata", "US"), false);
  assert.equal(zoneFits("America/New_York", "CA"), false);
  assert.equal(zoneFits("", "US"), true); // nothing chosen, nothing to clear
  assert.equal(zoneFits("Asia/Kolkata", ""), true); // no country to compare with
});
