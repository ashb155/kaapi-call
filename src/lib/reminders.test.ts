import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { buildFamilyScheduleIcs } from "./reminders";

let tmpDir = "";
let db: typeof import("./db");

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-reminders-"));
  process.env.DATA_DIR = tmpDir;
  db = await import("./db");
});

after(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Windows SQLite handle cleanup
  }
});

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

test("updateReminder edits title, recurrence, memberId, and dueAt safely inside one family", () => {
  const sample = db.createSampleCopy();
  assert.ok(sample);
  const members = db.getMembers(sample.familyId);
  const ajji = members.find((m) => m.name.toLowerCase().includes("ajji")) ?? members[0];
  const papa = members.find((m) => m.name.toLowerCase().includes("papa")) ?? members[1];

  const created = db.createReminder(sample.familyId, {
    memberId: ajji.id,
    title: "Ask about knee pain",
    dueAt: "2026-12-29T13:00:00.000Z",
    recurrence: "once",
    source: "manual",
  });

  const edited = db.updateReminder(sample.familyId, created.id, {
    title: "  Ask about the clinic visit  ",
    recurrence: "weekly",
    memberId: papa.id,
    dueAt: "2026-12-30T14:00:00.000Z",
  });
  assert.ok(edited);
  assert.equal(edited.title, "Ask about the clinic visit");
  assert.equal(edited.recurrence, "weekly");
  assert.equal(edited.memberId, papa.id);
  assert.equal(edited.dueAt, "2026-12-30T14:00:00.000Z");

  // Cannot edit a reminder belonging to another family
  assert.equal(db.updateReminder("other-family", created.id, { title: "Nope" }), null);

  // Marking the edited weekly reminder done rolls it forward and keeps it pending
  const done = db.updateReminder(sample.familyId, created.id, { status: "done" });
  assert.ok(done);
  assert.equal(done.status, "pending");
  assert.equal(done.title, "Ask about the clinic visit");
  assert.ok(new Date(done.dueAt).getTime() > new Date("2026-12-30T14:00:00.000Z").getTime());
});
