import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

let tmpDir = "";
let db: typeof import("./db");

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-extra-"));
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

test("toggleNoteHeard toggles member IDs safely inside one family", () => {
  const sample = db.createSampleCopy();
  assert.ok(sample);
  const state = db.getFullState(sample.familyId, sample.memberId);
  const note = state.notes[0];
  assert.ok(note);

  const first = db.toggleNoteHeard(sample.familyId, note.id, sample.memberId);
  assert.deepEqual(first, [sample.memberId]);
  assert.deepEqual(db.getVoiceNote(sample.familyId, note.id)?.heardBy, [sample.memberId]);

  // Cross-family toggle is rejected cleanly
  assert.equal(db.toggleNoteHeard("other-family", note.id, sample.memberId), null);

  // Toggling again removes it
  const second = db.toggleNoteHeard(sample.familyId, note.id, sample.memberId);
  assert.deepEqual(second, []);
});

test("updateMemory edits metadata safely inside one family", () => {
  const sample = db.createSampleCopy();
  assert.ok(sample);
  const members = db.getMembers(sample.familyId);
  const state = db.getFullState(sample.familyId, sample.memberId);
  const mem = state.memories[0];
  assert.ok(mem);

  const edited = db.updateMemory(sample.familyId, mem.id, {
    title: "  Ajji's Sunday Dosa Secret  ",
    yearLabel: "1999",
    placeLabel: "Mysuru",
    memberId: members[0].id,
  });
  assert.ok(edited);
  assert.equal(edited.title, "Ajji's Sunday Dosa Secret");
  assert.equal(edited.yearLabel, "1999");
  assert.equal(edited.placeLabel, "Mysuru");
  assert.equal(edited.memberId, members[0].id);

  // Cannot edit across families
  assert.equal(db.updateMemory("other-family", mem.id, { title: "Nope" }), null);
});
