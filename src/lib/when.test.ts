import assert from "node:assert/strict";
import { test } from "node:test";
import { eveningFor, formatBoth, isSameLocalDay, partOfDay, repeatsAround } from "./when";

const iso = (zone: string, daysAhead: number, now: string) =>
  eveningFor(zone, daysAhead, new Date(now)).toISOString();

test("18:30 in Asia/Kolkata from a UTC server", () => {
  assert.equal(iso("Asia/Kolkata", 0, "2026-12-26T02:00:00Z"), "2026-12-26T13:00:00.000Z");
  assert.equal(iso("Asia/Kolkata", 2, "2026-12-30T02:00:00Z"), "2027-01-01T13:00:00.000Z");
});

test("18:30 in America/New_York the day clocks change", () => {
  // Spring forward, 8 March 2026.
  assert.equal(iso("America/New_York", 0, "2026-03-08T05:30:00Z"), "2026-03-08T22:30:00.000Z");
  // 23:30 on 7 March there. A 24-hour step would skip past 8 March.
  assert.equal(iso("America/New_York", 1, "2026-03-08T04:30:00Z"), "2026-03-08T22:30:00.000Z");
  // Fall back, 1 November 2026.
  assert.equal(iso("America/New_York", 1, "2026-10-31T12:00:00Z"), "2026-11-01T23:30:00.000Z");
  // 00:30 on 1 November there. A 24-hour step would stay on 1 November.
  assert.equal(iso("America/New_York", 1, "2026-11-01T04:30:00Z"), "2026-11-02T23:30:00.000Z");
});

test("18:30 in a 45-minute zone", () => {
  assert.equal(iso("Asia/Kathmandu", 0, "2026-12-26T02:00:00Z"), "2026-12-26T12:45:00.000Z");
});

test("a zone already on the next date uses its own today", () => {
  assert.equal(iso("Pacific/Auckland", 0, "2026-12-25T12:00:00Z"), "2026-12-26T05:30:00.000Z");
});

test("today's evening that has already passed is returned as it is", () => {
  assert.equal(iso("Asia/Kolkata", 0, "2026-12-26T16:00:00Z"), "2026-12-26T13:00:00.000Z");
});

test("a caller in Sydney and an elder in Mysuru see different dates", () => {
  const at = new Date("2026-12-26T13:00:00Z");
  assert.equal(isSameLocalDay(at, new Date("2026-12-26T12:00:00Z"), "Australia/Sydney"), false);
  assert.equal(isSameLocalDay(at, new Date("2026-12-26T12:00:00Z"), "Asia/Kolkata"), true);
  assert.equal(
    formatBoth(at, "Asia/Kolkata", "Australia/Sydney", "Ajji"),
    "Sat 26 Dec, 6:30 PM for Ajji, 12:00 AM Sun for you",
  );
});

test("both times on the same date", () => {
  assert.equal(
    formatBoth(new Date("2026-12-26T13:00:00Z"), "Asia/Kolkata", "Europe/London", "Ajji"),
    "Sat 26 Dec, 6:30 PM for Ajji, 1:00 PM for you",
  );
});

test("one time when both clocks read the same, even with different zone names", () => {
  assert.equal(
    formatBoth(new Date("2026-12-26T11:05:00Z"), "Europe/Paris", "Europe/Berlin", "Ajji"),
    "Sat 26 Dec, 12:05 PM",
  );
});

test("the same time on another date is shown twice", () => {
  assert.equal(
    formatBoth(new Date("2026-12-26T10:00:00Z"), "Pacific/Kiritimati", "Pacific/Honolulu", "Ajji"),
    "Sun 27 Dec, 12:00 AM for Ajji, 12:00 AM Sat for you",
  );
});

test("an unknown time zone throws", () => {
  const now = new Date("2026-12-26T02:00:00Z");
  for (const bad of ["Mars/Olympus", "", undefined as unknown as string]) {
    assert.throws(() => eveningFor(bad, 0, now), /Unknown time zone/);
    assert.throws(() => isSameLocalDay(now, now, bad), /Unknown time zone/);
    assert.throws(() => formatBoth(now, bad, "Asia/Kolkata", "Ajji"), /Unknown time zone/);
    assert.throws(() => formatBoth(now, "Asia/Kolkata", bad, "Ajji"), /Unknown time zone/);
  }
});

test("a repeat keeps the clock time where the person is, across a clock change", () => {
  const around = (due: string, days: 1 | 7, now: string, zone?: string) =>
    repeatsAround(new Date(due), days, new Date(now), zone).map((d) => d.toISOString());
  // 18:30 in London before and after 28 March 2027
  assert.deepEqual(around("2027-03-26T18:30:00Z", 1, "2027-03-28T12:00:00Z", "Europe/London"), ["2027-03-27T18:30:00.000Z", "2027-03-28T17:30:00.000Z"]);
  assert.deepEqual(around("2027-03-21T18:30:00Z", 7, "2027-03-28T18:00:00Z", "Europe/London"), ["2027-03-28T17:30:00.000Z", "2027-04-04T17:30:00.000Z"]);
  assert.deepEqual(around("2026-10-24T17:30:00Z", 1, "2026-10-25T18:00:00Z", "Europe/London"), ["2026-10-24T17:30:00.000Z", "2026-10-25T18:30:00.000Z"]);
  // No zone: whole days
  assert.deepEqual(around("2027-03-26T18:30:00Z", 1, "2027-03-28T12:00:00Z"), ["2027-03-27T18:30:00.000Z", "2027-03-28T18:30:00.000Z"]);
  // Done early, or at the very moment
  assert.deepEqual(around("2027-01-05T10:00:00Z", 7, "2027-01-01T00:00:00Z", "Asia/Kolkata"), ["2027-01-05T10:00:00.000Z", "2027-01-12T10:00:00.000Z"]);
  assert.deepEqual(around("2027-01-01T10:00:00Z", 1, "2027-01-02T10:00:00Z", "Asia/Kolkata"), ["2027-01-02T10:00:00.000Z", "2027-01-03T10:00:00.000Z"]);
});

test("the part of the day is the person's own, and 1 am is night", () => {
  const at = new Date("2026-12-26T19:30:00Z"); // 1:00 am in India
  assert.equal(partOfDay(at, "Asia/Kolkata"), 3);
  assert.equal(partOfDay(at, "Europe/London"), 2);
  assert.equal(partOfDay(at, "America/Los_Angeles"), 0);
  assert.equal(partOfDay(at, "America/New_York"), 1);
  assert.equal(partOfDay(new Date("2026-12-26T23:30:00Z"), "Asia/Kolkata"), 0); // 5:00 am
  assert.equal(typeof partOfDay(at, ""), "number"); // unknown: this phone's clock
});
