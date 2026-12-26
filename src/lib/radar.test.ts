import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-radar-test-"));
process.env.DATA_DIR = tmpDir;

let dbMod: typeof import("./db");

function resetDb() {
  const dbPath = path.join(tmpDir, "kaapi-and-call.db");
  if (!fs.existsSync(dbPath)) return;
  const db = new DatabaseSync(dbPath);
  db.exec("DELETE FROM call_logs; DELETE FROM call_reminders;");
  db.prepare("UPDATE call_nudges SET called_at = NULL").run();
  db.close();
}

before(async () => {
  dbMod = await import("./db");
});

beforeEach(() => {
  dbMod.getFullState();
  resetDb();
});

after(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Windows may hold the SQLite WAL file open until process exit
  }
});

test("card called on an earlier day retires and allows auto-overdue nudge", () => {
  const dbPath = path.join(tmpDir, "kaapi-and-call.db");
  const db = new DatabaseSync(dbPath);
  const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
  db.prepare("UPDATE members SET last_called_at = ?, target_every_days = 4 WHERE id = 'ajji'").run(
    tenDaysAgo
  );
  db.prepare("UPDATE call_nudges SET called_at = ? WHERE member_id = 'ajji'").run(tenDaysAgo);
  db.close();

  const state = dbMod.getFullState();
  const ajjiCard = state.nudges.find((n) => n.memberId === "ajji");
  assert.ok(ajjiCard, "overdue member should still have a Radar card");
  assert.equal(ajjiCard.id, "auto-nudge-ajji");
});

test("uncalled cards sort ahead of called cards and by overdue ratio", () => {
  const dbPath = path.join(tmpDir, "kaapi-and-call.db");
  const db = new DatabaseSync(dbPath);
  const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
  const oneDayAgo = new Date(Date.now() - 1 * 86400000).toISOString();
  db.prepare("UPDATE members SET last_called_at = ?, target_every_days = 4 WHERE id = 'papa'").run(
    tenDaysAgo
  );
  db.prepare("UPDATE members SET last_called_at = ?, target_every_days = 4 WHERE id = 'ajji'").run(
    oneDayAgo
  );
  db.close();

  const state1 = dbMod.getFullState();
  assert.equal(state1.nudges[0].memberId, "papa", "most overdue member should sort first");

  dbMod.logFamilyCall({ memberId: "papa", nudgeId: state1.nudges[0].id, called: true });
  const state2 = dbMod.getFullState();
  assert.equal(state2.nudges.at(-1)?.memberId, "papa", "called card should move to bottom");
  assert.equal(state2.nudges.at(-1)?.calledToday, true);
});

test("Called + post-call recap counts as one call, and undo decrements cleanly", () => {
  const initial = dbMod.getFullState();
  const ajjiCard = initial.nudges.find((n) => n.memberId === "ajji")!;
  dbMod.logFamilyCall({ memberId: "ajji", nudgeId: ajjiCard.id, called: true });
  dbMod.attachRecapFollowup({
    memberId: "ajji",
    recapText: "Knee is better, temple festival Friday",
    nextHeadline: "Ask about Friday festival",
    nextStarterEn: "How was Friday's temple festival?",
    nextStarterHi: "शुक्रवार का उत्सव कैसा रहा?",
    nextStarterKn: "ಶುಕ್ರವಾರದ ಹಬ್ಬ ಹೇಗಿತ್ತು?",
    followUpDays: 3,
    reminderTitle: "Ask Ajji about temple festival",
  });

  const afterRecap = dbMod.getFullState();
  assert.equal(afterRecap.stats.callsThisWeek, 1, "Called + recap must not double-count");
  assert.equal(afterRecap.callLogs[0].note, "Knee is better, temple festival Friday");

  dbMod.logFamilyCall({ memberId: "ajji", nudgeId: ajjiCard.id, called: false });
  const afterUndo = dbMod.getFullState();
  assert.equal(afterUndo.stats.callsThisWeek, 0, "undo must decrement call count");
});

test("deleting a ready voice note removes its linked Radar card", () => {
  const before = dbMod.getFullState();
  const ajjiCard = before.nudges.find((n) => n.memberId === "ajji" && n.linkedNoteId);
  if (!ajjiCard?.linkedNoteId) return;

  const res = dbMod.deleteVoiceNote(ajjiCard.linkedNoteId);
  assert.equal(res.deleted, true);

  const after = dbMod.getFullState();
  assert.equal(
    after.nudges.some((n) => n.linkedNoteId === ajjiCard.linkedNoteId),
    false,
    "linked Radar card should be removed with its voice note"
  );
});

test("marking an auto-overdue nudge Called keeps the card alive today for recap", () => {
  const dbPath = path.join(tmpDir, "kaapi-and-call.db");
  const db = new DatabaseSync(dbPath);
  const nineDaysAgo = new Date(Date.now() - 9 * 86400000).toISOString();
  db.prepare("DELETE FROM call_nudges WHERE member_id = 'amma'").run();
  db.prepare("UPDATE members SET last_called_at = ?, target_every_days = 4 WHERE id = 'amma'").run(
    nineDaysAgo
  );
  db.close();

  const before = dbMod.getFullState();
  const auto = before.nudges.find((n) => n.id === "auto-nudge-amma");
  assert.ok(auto, "auto-overdue nudge should exist for amma");

  dbMod.logFamilyCall({ memberId: "amma", nudgeId: auto.id, called: true });
  const after = dbMod.getFullState();
  const kept = after.nudges.find((n) => n.memberId === "amma");
  assert.ok(kept, "card must stay visible today so the recap drawer stays open");
  assert.equal(kept.calledToday, true);
});
