import { NextResponse } from "next/server";
import { getCachedTtsUrl, getMemberById, setCachedTtsUrl, SHARED_CLIPS } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { firstVoice, hasSarvamKey, synthesizeSpeechDetailed } from "@/lib/sarvam";
import { SEED_WORDS } from "@/lib/seed";
import { hashTtsKey, saveCachedTtsWav } from "@/lib/storage";
import { privateRoute } from "@/lib/session";

const MAX_CHARS = 10_000; // over 10 minutes of speech

export const POST = privateRoute({ body: "json" }, async ({ session, body }) => {
  try {
    const { language = "en-IN", gender, memberId } = body as Record<string, string | undefined>;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const pace = typeof body.pace === "number" ? body.pace : 0.96;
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
    // The sample's own words are the same in every copy, so they are made once. A visitor's words stay in theirs.
    const owner = session.kind === "sample" && SEED_WORDS.has(text) ? SHARED_CLIPS : session.familyId;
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

    const spoken = await synthesizeSpeechDetailed(text, language, pace, resolvedGender);
    let audioUrl = `data:audio/wav;base64,${spoken.audio}`;
    // The backup voice is played but never saved, or it would be reused as if it were the real one
    if (spoken.model === voice.model && spoken.speaker === voice.speaker) {
      audioUrl = saveCachedTtsWav(hash, spoken.audio).url;
      setCachedTtsUrl(owner, hash, language, text, audioUrl);
    }
    return NextResponse.json({ mode: "live", cached: false, gender: resolvedGender, audioUrl });
  } catch (err) {
    console.error("Could not read text aloud:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "We couldn't read that aloud. Please try again." }, { status: 500 });
  }
});
