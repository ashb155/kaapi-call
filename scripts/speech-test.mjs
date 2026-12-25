// Checks Bulbul v4 speech with at most 4 live calls and no fallback.
// Run: node --env-file=.env.local scripts/speech-test.mjs <output folder>
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const key = process.env.SARVAM_API_KEY?.trim();
if (!key) {
  console.error("No SARVAM_API_KEY found. Add it to .env.local first.");
  process.exit(1);
}
const out = process.argv[2];
if (!out) {
  console.error("Say where to save the clips: node --env-file=.env.local scripts/speech-test.mjs <output folder>");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const MODEL = "bulbul:v4-flash";
const LINES = {
  "kn-IN": ["chaitra_kn_conversation", "ನಮಸ್ಕಾರ ಅಜ್ಜಿ, ಇವತ್ತು ಹೇಗಿದ್ದೀರಾ? ಸಂಜೆ ಕಾಲ್ ಮಾಡ್ತೀನಿ."],
  "te-IN": ["sravani_te_companion", "నమస్కారం అమ్మమ్మ, ఈ రోజు ఎలా ఉన్నారు? సాయంత్రం ఫోన్ చేస్తాను."],
  "ta-IN": ["meenakshi_ta_narration", "வணக்கம் பாட்டி, இன்று எப்படி இருக்கீங்க? மாலையில் போன் பண்றேன்."],
};

// PCM WAV length, read from the header.
function wavSeconds(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF") return null;
  const bytesPerSecond = buf.readUInt32LE(28);
  return bytesPerSecond ? ((buf.length - 44) / bytesPerSecond).toFixed(1) : null;
}

async function call(name, lang, field) {
  const [speaker, text] = LINES[lang];
  const row = { call: name, voice: speaker, field, status: "", seconds: "", note: "" };
  try {
    const res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: { "api-subscription-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ text, [field]: lang, model: MODEL, speaker, pace: 0.96, speech_sample_rate: 24000 }),
      signal: AbortSignal.timeout(22000),
    });
    row.status = res.status;
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.audios?.[0]) {
      const wav = Buffer.from(body.audios[0], "base64");
      const file = path.join(out, `${name}.wav`);
      writeFileSync(file, wav);
      row.seconds = wavSeconds(wav);
      row.note = file;
      row.ok = true;
    } else {
      row.note = String(body.error?.message ?? "no audio returned").slice(0, 160);
    }
  } catch (err) {
    row.status = "failed";
    row.note = err.name === "TimeoutError" ? "timed out" : "network error";
  }
  return row;
}

const rows = await Promise.all([
  call("1-kannada-target_language_code", "kn-IN", "target_language_code"),
  call("2-kannada-language_code", "kn-IN", "language_code"),
]);
const works = rows.find((r) => r.ok && r.field === "language_code") ?? rows.find((r) => r.ok);
if (works) {
  rows.push(
    ...(await Promise.all([
      call("3-telugu", "te-IN", works.field),
      call("4-tamil", "ta-IN", works.field),
    ])),
  );
}

console.log(`Model asked for in every call: ${MODEL}. No fallback, so any clip below came from it.`);
console.table(rows.map(({ ok, ...r }) => r));
if (!works) console.log("Both Kannada calls failed, so Telugu and Tamil were not tried.");
process.exit(rows.length === 4 && rows.slice(1).every((r) => r.ok) ? 0 : 1);
