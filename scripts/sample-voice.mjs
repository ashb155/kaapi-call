// Makes the one recording in the sample family: Ajji's note, read by an AI voice. The app labels it
// "Sample recording, AI voice". This costs a few credits, so without --yes it only says how many characters it is.
//
//   node --env-file=.env.local --import tsx scripts/sample-voice.mjs --yes
import fs from "node:fs";
import { synthesizeSpeechDetailed } from "../src/lib/sarvam.ts";
import { SEED_NOTES } from "../src/lib/seed.ts";

const note = SEED_NOTES.find((n) => n.memberId === "ajji");
const words = note.originalTranscript;
console.log(`${words.length} characters of ${note.language}, about Rs ${((words.length * 3) / 1000).toFixed(2)} at most.`);

if (!process.argv.includes("--yes")) {
  console.log("Nothing was sent. Add --yes to make it.");
} else {
  const { audio, model, speaker } = await synthesizeSpeechDetailed(words, note.language, 0.96, "female");
  const wav = Buffer.from(audio, "base64");
  const file = new URL("../public/sample/ajji.wav", import.meta.url);
  fs.mkdirSync(new URL(".", file), { recursive: true });
  fs.writeFileSync(file, wav);
  const data = wav.indexOf("data", 12);
  const seconds = Math.round((wav.length - data - 8) / wav.readUInt32LE(28)); // its bytes, by bytes a second
  console.log(`Made by ${model} (${speaker}). Listen to it, then add these two lines to Ajji's note in src/lib/seed.ts:`);
  console.log(`    audioUrl: "/sample/ajji.wav",\n    durationSec: ${seconds},`);
}
