import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { ELDER_TEXT, SPOKEN } from "./elder-text";
import { LANGUAGE_LIST } from "./languages";

const SCRIPTS: Record<string, RegExp> = {
  "hi-IN": /\p{Script=Devanagari}/u, "mr-IN": /\p{Script=Devanagari}/u, "kn-IN": /\p{Script=Kannada}/u,
  "ta-IN": /\p{Script=Tamil}/u, "te-IN": /\p{Script=Telugu}/u, "ml-IN": /\p{Script=Malayalam}/u,
  "bn-IN": /\p{Script=Bengali}/u, "gu-IN": /\p{Script=Gujarati}/u, "pa-IN": /\p{Script=Gurmukhi}/u, "od-IN": /\p{Script=Oriya}/u,
};

test("every line is there in all 11 languages, in that language's own letters", () => {
  assert.deepEqual(Object.keys(ELDER_TEXT).sort(), LANGUAGE_LIST.map((l) => l.code).sort());
  const { checked: _, ...english } = ELDER_TEXT["en-IN"];
  const lines = Object.keys(english).sort();
  assert.ok(lines.length > 20);
  for (const [lang, { checked, ...words }] of Object.entries(ELDER_TEXT)) {
    assert.equal(typeof checked, "boolean", lang);
    assert.deepEqual(Object.keys(words).sort(), lines, lang);
    for (const [line, text] of Object.entries(words)) {
      const where = `${lang} ${line}: ${text}`;
      assert.ok(text.trim() && text.length <= 125, where);
      assert.doesNotMatch(text, /[\u2013\u2014]/, where);
      if (lang === "en-IN") continue;
      const own = text.replace(/WhatsApp|Chrome|Safari/g, "");
      assert.doesNotMatch(own, /[a-z]/i, where);
      const letters = own.match(/\p{L}/gu) ?? [];
      assert.ok(letters.length > 1 && letters.every((c) => SCRIPTS[lang].test(c)), where);
    }
    // Two lines that say the same are a copying mistake
    assert.equal(new Set(Object.values(words)).size, lines.length, lang);
  }
});

/** Runs the script with Sarvam faked inside it, in an empty folder. `checked` are the languages a reader has read. */
function voices(args: string[], checked: string[] = []) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "kaapi-voices-"));
  const url = (file: string) => pathToFileURL(path.join(__dirname, "..", "..", file)).href;
  fs.writeFileSync(
    path.join(cwd, "fake.mjs"),
    `import { appendFileSync } from "node:fs";
import { ELDER_TEXT } from ${JSON.stringify(url("src/lib/elder-text.ts"))};
for (const lang of ${JSON.stringify(checked)}) ELDER_TEXT[lang].checked = true;
globalThis.fetch = async (url, init) => {
  appendFileSync("asked.txt", String(url) + " " + init.body + "\\n");
  return Response.json({ audios: [Buffer.from("RIFF fake").toString("base64")] });
};`
  );
  const run = spawnSync(
    process.execPath,
    ["--import", pathToFileURL(require.resolve("tsx")).href, "--import", "./fake.mjs", path.join(__dirname, "../../scripts/elder-voices.mjs"), ...args],
    { cwd, encoding: "utf8", env: { ...process.env, SARVAM_API_KEY: "fake-key-for-tests" } }
  );
  const read = (file: string) => (fs.existsSync(path.join(cwd, file)) ? fs.readFileSync(path.join(cwd, file), "utf8") : "");
  const files = fs.existsSync(path.join(cwd, "public")) ? (fs.readdirSync(path.join(cwd, "public"), { recursive: true }) as string[]) : [];
  return { code: run.status, out: run.stdout + run.stderr, asked: read("asked.txt").split("\n").filter(Boolean), files: files.filter((f) => f.endsWith(".wav")) };
}

test("the voice script refuses a language nobody has checked, and does nothing without --yes", () => {
  for (const args of [["kn-IN", "ta-IN", "--yes"], ["xx-IN", "--yes"], ["--yes"]]) {
    const no = voices(args, ["kn-IN"]); // one good language doesn't let the other through
    assert.deepEqual([no.code, no.asked, no.files], [1, [], []], args.join(" "));
  }
  const look = voices(["kn-IN"], ["kn-IN"]);
  const characters = SPOKEN.reduce((sum, line) => sum + ELDER_TEXT["kn-IN"][line].length, 0);
  assert.deepEqual([look.code, look.asked, look.files], [0, [], []]);
  assert.match(look.out, new RegExp(`\\b${characters} characters`));
});

test("with --yes it makes one file for each spoken line of the languages named", () => {
  const made = voices(["kn-IN", "--yes"], ["kn-IN", "ta-IN"]);
  assert.equal(made.code, 0, made.out);
  assert.deepEqual(made.files.map((f) => f.replaceAll("\\", "/")).sort(), SPOKEN.map((line) => `elder/kn-IN/${line}.wav`).sort());
  assert.equal(made.asked.length, SPOKEN.length);
  assert.ok(made.asked.every((call) => call.includes('"language_code":"kn-IN"')));
  assert.doesNotMatch(made.out, /fake-key/);
});
