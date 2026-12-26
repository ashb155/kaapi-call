import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { attachStoryAudio, finishStory, getFullState, getMembers, getMemory } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { hear, translateInto } from "@/lib/process-note";
import { overBudget } from "@/lib/sample-budget";
import { hasSarvamKey } from "@/lib/sarvam";
import { deleteMediaByUrl, saveUploadedMedia } from "@/lib/storage";
import { phoneId, privateRoute, type Session } from "@/lib/session";
import { MAX_UPLOAD_BYTES, TOO_BIG, type SupportedLang } from "@/lib/types";

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });
const TAKEN = "This card already has a story, so nothing was changed.";
const GONE = "That memory card was removed.";

function answer(session: Session, reason?: string) {
  const state = getFullState(session.familyId, session.memberId);
  return NextResponse.json({ reason, memories: state.memories, stats: state.stats });
}

// Cards whose recording is being read now, so that two taps don't pay twice
const reading = new Set<string>();

/** Reads the card's saved recording. Gives why there are no words, or nothing when there are. */
async function read(session: Session, memoryId: string, url: string): Promise<string | undefined> {
  if (reading.has(memoryId)) return "The recording is still being read.";
  if (!hasSarvamKey()) return "The recording is saved. We can't read recordings right now.";
  const over = overBudget(session, "memories");
  if (over) return `The recording is saved. ${(await over.json()).error}`;
  reading.add(memoryId);
  try {
    const { transcript, languageCode } = await hear(session.familyId, url, "unknown");
    if (!transcript) return "The recording is saved, but we couldn't hear any words in it.";
    const language = isSupportedLang(languageCode) ? languageCode : undefined;
    const theirs = new Set<SupportedLang>(["en-IN", ...getMembers(session.familyId).map((m) => m.preferredLang)]);
    const storyTranslations = await translateInto([...theirs], transcript, language ?? ("unknown" as SupportedLang));
    if (!finishStory(session.familyId, memoryId, url, { storyLanguage: language, storyTranscript: transcript, storyTranslations })) {
      deleteMediaByUrl(url); // the card was deleted meanwhile
      return GONE;
    }
  } catch (err) {
    console.error("Could not read a story:", err instanceof Error ? err.name : err);
    return "The recording is saved, but we couldn't read it. Try again.";
  } finally {
    reading.delete(memoryId);
  }
}

export const POST = privateRoute({ feature: ["memories", "change"], body: "form" }, async ({ session, body: form }) => {
  try {
    const memoryId = String(form.get("memoryId") ?? "");
    let memory = getMemory(session.familyId, memoryId);
    if (!memory) return refuse(404, GONE);

    let url = memory.storyAudioUrl;
    if (form.get("retry") === "1") {
      if (!url) return refuse(400, "There is no recording to read.");
      if (memory.storyTranscript) return answer(session);
    } else {
      // A story is only ever what somebody said
      const file = form.get("file");
      if (!(file instanceof Blob) || file.size === 0) return refuse(400, "There was no recording. Nothing was saved.");
      if (file.size > MAX_UPLOAD_BYTES) return refuse(413, TOO_BIG);
      const id = phoneId(form.get("id")) ?? crypto.randomUUID().replaceAll("-", "");
      if (memory.storyId === id) return answer(session); // sent again after a lost answer
      if (url || memory.storyTranscript) return refuse(409, TAKEN);
      url = (await saveUploadedMedia("stories", file, "story.webm")).url;
      if (!attachStoryAudio(session.familyId, memoryId, id, url)) {
        deleteMediaByUrl(url);
        memory = getMemory(session.familyId, memoryId);
        if (!memory) return refuse(404, GONE);
        return memory.storyId === id ? answer(session) : refuse(409, TAKEN);
      }
    }
    return answer(session, await read(session, memoryId, url));
  } catch (err) {
    console.error("Could not save a story:", err instanceof Error ? err.name : err);
    return refuse(500, "The story wasn't saved. Please try again.");
  }
});
