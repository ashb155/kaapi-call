import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFamilyScheduleIcs } from "./reminders";

const NOW = new Date("2026-12-28T10:00:00.000Z"); // 15:30 IST on Monday

test("buildFamilyScheduleIcs creates recurring events for each other member plus Sunday Radio", () => {
  const ics = buildFamilyScheduleIcs(
    [
      { id: "diya", name: "Diya", relation: "Sister", targetEveryDays: 5, timezone: "Asia/Kolkata" },
      { id: "ajji", name: "Ajji", relation: "Grandmother", targetEveryDays: 3, timezone: "Asia/Kolkata" },
      { id: "papa", name: "Papa, Sr.; Home", relation: "Father", targetEveryDays: 7, timezone: "" },
    ],
    "diya",
    NOW
  );

  assert.ok(ics.includes("\r\n"), "uses CRLF line endings");
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.endsWith("\r\nEND:VCALENDAR"));

  // Excludes `me`
  assert.ok(!ics.includes("UID:schedule-diya@kaapiandcall.local"));
  // Includes Ajji (3-day interval, 18:30 IST = 13:00 UTC on same day since 15:30 IST < 18:30 IST)
  assert.ok(ics.includes("UID:schedule-ajji@kaapiandcall.local"));
  assert.ok(ics.includes("DTSTART:20261228T130000Z"));
  assert.ok(ics.includes("RRULE:FREQ=DAILY;INTERVAL=3"));
  assert.ok(ics.includes("SUMMARY:Call Ajji (Grandmother)"));
  // Escapes commas and semicolons for RFC 5545
  assert.ok(ics.includes("SUMMARY:Call Papa\\, Sr.\\; Home (Father)"));
  assert.ok(ics.includes("RRULE:FREQ=DAILY;INTERVAL=7"));
  // Includes weekly Sunday Radio ritual + VALARM
  assert.ok(ics.includes("UID:sunday-radio@kaapiandcall.local"));
  assert.ok(ics.includes("RRULE:FREQ=WEEKLY;BYDAY=SU"));
  assert.ok(ics.includes("DTSTART:20270103T043000Z"));
  assert.ok(ics.includes("BEGIN:VALARM"));
});

test("buildFamilyScheduleIcs moves past evening to tomorrow and handles empty others", () => {
  const late = new Date("2026-12-28T15:00:00.000Z"); // 20:30 IST, after 18:30 IST
  const ics = buildFamilyScheduleIcs(
    [{ id: "ajji", name: "Ajji", relation: "Grandmother", targetEveryDays: 0, timezone: "Asia/Kolkata" }],
    "me",
    late
  );
  assert.ok(ics.includes("DTSTART:20261229T130000Z"));
  assert.ok(ics.includes("RRULE:FREQ=DAILY;INTERVAL=4"));

  const solo = buildFamilyScheduleIcs([], "me", late);
  assert.ok(solo.includes("UID:sunday-radio@kaapiandcall.local"));
  assert.ok(!solo.includes("UID:schedule-"));
});
