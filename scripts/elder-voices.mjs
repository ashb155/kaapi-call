// Records the elder page's spoken lines, once, as public/elder/<language>/<line>.wav.
// It spends Sarvam credits, so show Aneesh the number of characters and ask before adding --yes.
// Only a language marked `checked: true` in src/lib/elder-text.ts is recorded.
// Run from the project folder:
//   node --env-file=.env.local --import tsx scripts/elder-voices.mjs kn-IN hi-IN          (shows the cost)
//   node --env-file=.env.local --import tsx scripts/elder-voices.mjs kn-IN hi-IN --yes    (makes the files)
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ELDER_TEXT, SPOKEN } from "../src/lib/elder-text.ts";
import { synthesizeSpeechDetailed } from "../src/lib/sarvam.ts";

const languages = process.argv.slice(2).filter((arg) => arg !== "--yes");
const refused = languages.filter((lang) => !Object.hasOwn(ELDER_TEXT, lang) || !ELDER_TEXT[lang].checked);
if (!languages.length || refused.length) {
  console.error(
    refused.length
      ? `Not recorded: ${refused.join(", ")}. A native reader has to check a language first. Nothing was made.`
      : `Name the languages, such as kn-IN. The ones that can be recorded: ${Object.keys(ELDER_TEXT).filter((l) => ELDER_TEXT[l].checked).join(", ") || "none yet"}.`
  );
  process.exit(1);
}

let total = 0;
for (const lang of languages) {
  const characters = SPOKEN.reduce((sum, line) => sum + ELDER_TEXT[lang][line].length, 0);
  total += characters;
  console.log(`${lang}: ${SPOKEN.length} lines, ${characters} characters`);
}
console.log(`Total: ${total} characters. Sarvam charges by the character. Up to twice that if the backup voice is needed.`);
if (!process.argv.includes("--yes")) {
  console.log("Nothing was made. Add --yes to make the files.");
  process.exit(0);
}

for (const lang of languages) {
  const folder = path.join("public", "elder", lang);
  mkdirSync(folder, { recursive: true });
  for (const line of SPOKEN) {
    const { audio, model } = await synthesizeSpeechDetailed(ELDER_TEXT[lang][line], lang);
    const file = path.join(folder, `${line}.wav`);
    writeFileSync(file, Buffer.from(audio, "base64"));
    console.log(`${file} (${model})`); // the model, because v4 falls back to v3 without saying so
  }
}
