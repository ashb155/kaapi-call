import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SEED_EPISODE, SEED_EPISODE_KN as KANNADA } from "./seed";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-kannada-"));
const file = path.join(dir, "kaapi-and-call.db");

/** Starts the server's database code afresh, as a restart does, and gives the ids of everyone's shows. */
function start(): { sample: string[]; real: string[] } {
  const script = `
    const db = require(${JSON.stringify(path.join(__dirname, "db.ts"))});
    const ids = (family) => db.getFullState(family).episodes.map((e) => e.id);
    const real = db.createFamily({ name: "Rao", memberName: "Me", preferredLang: "kn-IN", timezone: "" });
    console.log(JSON.stringify({ sample: ids(db.SAMPLE_FAMILY_ID), real: ids(real.familyId) }));`;
  const out = execFileSync(process.execPath, ["--import", "tsx", "--no-warnings", "-e", script], {
    env: { ...process.env, DATA_DIR: dir, NODE_TEST_CONTEXT: undefined },
    encoding: "utf8",
  });
  return JSON.parse(out);
}
function sql(run: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(file);
  run(db);
  db.close();
}

test("the sample has the Kannada show once, a real family never, and a deleted one stays deleted", () => {
  const both = { sample: [SEED_EPISODE.id, KANNADA.id], real: [] };
  assert.deepEqual(start(), both); // English opens first, as before
  assert.deepEqual(start(), both); // a restart
  sql((db) => db.prepare("DELETE FROM episodes WHERE id = ?").run(KANNADA.id));
  assert.deepEqual(start(), { sample: [SEED_EPISODE.id], real: [] });
  assert.deepEqual(start(), { sample: [SEED_EPISODE.id], real: [] });
});

test("the Kannada show says it is a sample, and holds no date that goes wrong", () => {
  assert.equal(KANNADA.language, "kn-IN");
  assert.equal(KANNADA.sourceMode, "demo");
  assert.match(KANNADA.editionLabel, /Sample/);
  const { createdAt: _, ...words } = KANNADA;
  assert.doesNotMatch(JSON.stringify(words), /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b|20\d\d/);
  assert.doesNotMatch(SEED_EPISODE.dateLabel, /\d/);
});
