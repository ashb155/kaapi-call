import { NextResponse } from "next/server";
import { getCachedTtsUrl, getMemberById, setCachedTtsUrl, SHARED_CLIPS } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { firstVoice, hasSarvamKey, synthesizeSpeechDetailed } from "@/lib/sarvam";
import { overBudget } from "@/lib/sample-budget";
import { SEED_CLIPS, seedClip } from "@/lib/seed";
import { hashTtsKey, saveCachedTtsWav } from "@/lib/storage";
import { privateRoute } from "@/lib/session";

const MAX_CHARS = 10_000; // over 10 minutes of speech
const PACES = [0.88, 0.95, 0.96]; // the ones our screens ask for. Any other would only make one more clip.

export const POST = privateRoute({ body: "json" }, async ({ session, body }) => {
  try {
    const { language = "en-IN", gender, memberId } = body as Record<string, string | undefined>;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const pace = PACES.find((p) => p === (body.pace as unknown)) ?? 0.96;
    if (!text) return NextResponse.json({ error: "There is nothing to read aloud." }, { status: 400 });
    if (text.length > MAX_CHARS) {
      return NextResponse.json({ error: "This is too long to read aloud." }, { status: 400 });
    }
    if (!isSupportedLang(language)) {
      return NextResponse.json({ error: "We can't read that language aloud yet." }, { status: 400 });
    }

    // The voice asked for, or else the one chosen for that person
    const member = memberId ? getMemberById(session.familyId, memberId) : null;
    if (memberId && !member) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const resolvedGender: "female" | "male" =
      gender === "male" || gender === "female" ? gender : member?.voiceGender || "female";

    const voice = firstVoice(language, resolvedGender);
    // What the app itself plays of the sample is made once for every copy. Anything else stays in the visitor's own.
    const isShared = session.kind === "sample" && SEED_CLIPS.has(seedClip(text, language, resolvedGender, pace));
    const owner = isShared ? SHARED_CLIPS : session.familyId;
    const hash = hashTtsKey(owner, text, language, pace, voice);
    const cachedUrl = getCachedTtsUrl(owner, hash);
    if (cachedUrl) {
      return NextResponse.json({
        mode: hasSarvamKey() ? "live" : "demo",
        cached: true,
        gender: resolvedGender,
        audioUrl: cachedUrl,
      });
    }

    if (!hasSarvamKey()) {
      return NextResponse.json({
        mode: "demo",
        cached: false,
        gender: resolvedGender,
        audioUrl: null,
        message: "Demo Mode. Add SARVAM_API_KEY in .env.local for AI voices.",
      });
    }

    const over = overBudget(session, "characters", { words: text });
    if (over) return over;
    const spoken = await synthesizeSpeechDetailed(text, language, pace, resolvedGender);
    let audioUrl = `data:audio/wav;base64,${spoken.audio}`;
    // The backup voice is played but never saved, or it would be reused as if it were the real one
    // Nor is a clip the phone says not to keep, such as an answer: it would outlive the note it was made from
    if (body.keep !== false && spoken.model === voice.model && spoken.speaker === voice.speaker) {
      audioUrl = saveCachedTtsWav(hash, spoken.audio).url;
      setCachedTtsUrl(owner, hash, language, text, audioUrl);
    }
    return NextResponse.json({ mode: "live", cached: false, gender: resolvedGender, audioUrl });
  } catch (err) {
    console.error("Could not read text aloud:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "We couldn't read that aloud. Please try again." }, { status: 500 });
  }
});
