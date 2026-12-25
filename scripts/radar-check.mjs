// Sends the 20 made-up notes through the real AI and checks that no worry is missed.
// It spends Sarvam credits, so ask Aneesh before running it.
// Run: node --env-file=.env.local --import tsx scripts/radar-check.mjs
import { MADE_UP_NOTES } from "../src/lib/radar-notes.fixture.ts";
import { readNote } from "../src/lib/read-note.ts";

const key = process.env.SARVAM_API_KEY?.trim();
if (!key) {
  console.error("No SARVAM_API_KEY found. Add it to .env.local first.");
  process.exit(1);
}

let calls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (...args) => {
  calls++;
  return realFetch(...args);
};

const count = MADE_UP_NOTES.length;
console.log(
  `Sending ${count} made-up notes. This makes ${count} to ${count * 2} live calls, or up to ${count * 3} if the backup model is needed each time.`
);

const rows = [];
for (const note of MADE_UP_NOTES) {
  const reading = await readNote(note);
  let result = "ok";
  if (!reading) result = "NOT READ";
  else if (note.worry !== "none" && reading.worry === "none") result = "MISSED WORRY";
  else if (note.worry === "now" && reading.worry === "past") result = "LOST CALL NOW";
  else if (note.worry === "none" && reading.worry !== "none") result = "false worry";
  else if (note.worry === "past" && reading.worry === "now") result = "false Call now";
  else if (note.kind === "call" && !reading.wantsCall) result = "missed request";
  rows.push({
    note: note.id,
    expected: note.worry,
    got: reading?.worry ?? "",
    wantsCall: reading?.wantsCall ?? "",
    sentence: reading?.quoteIndex == null ? "" : reading.quoteIndex + 1,
    result,
  });
}

console.table(rows);
const total = (result) => rows.filter((r) => r.result === result).length;
console.log(`Live calls made: ${calls}`);
console.log(`Missed worries: ${total("MISSED WORRY")}. Not read: ${total("NOT READ")}.`);
console.log(`Happening now but read as past, so no Call now: ${total("LOST CALL NOW")}.`);
console.log(
  `Reported only: ${total("false worry")} false worries, ${total("false Call now")} false Call now, ${total("missed request")} missed requests.`
);
// A note that wasn't read proves nothing, so it fails the check too
process.exit(total("MISSED WORRY") + total("LOST CALL NOW") + total("NOT READ") ? 1 : 0);
