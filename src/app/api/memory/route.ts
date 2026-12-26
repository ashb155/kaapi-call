import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getFullState, getMemberById, insertMemoryRecord, setMemoryText } from "@/lib/db";
import { MEMORY_QUESTION } from "@/lib/memory-text";
import { overBudget } from "@/lib/sample-budget";
import { hasSarvamKey, parseDocumentWithVision } from "@/lib/sarvam";
import { deleteMediaByUrl, saveUploadedMedia } from "@/lib/storage";
import { privateRoute } from "@/lib/session";
import { MAX_UPLOAD_BYTES, type MemoryItem } from "@/lib/types";

/** JPG, PNG or WebP, told by the file's first bytes. A phone's word for it proves nothing. */
async function imageType(file: Blob): Promise<string | null> {
  const head = Buffer.from(await file.slice(0, 12).arrayBuffer()).toString("latin1");
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  return head.startsWith("RIFF") && head.slice(8) === "WEBP" ? "image/webp" : null;
}

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });

export const POST = privateRoute({ feature: ["memories", "change"], body: "form" }, async ({ session, body: form }) => {
  try {
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const title = field("title");
    if (!title) return refuse(400, "Give this photo or letter a short title.");
    if (title.length > 120) return refuse(400, "A title can have 120 characters at most.");
    const memberId = field("memberId");
    const member = getMemberById(session.familyId, memberId);
    if (!member) return refuse(404, "Family member not found");

    const sent = form.get("file");
    let photo: Blob | undefined;
    if (sent instanceof Blob && sent.size > 0) {
      if (sent.size > MAX_UPLOAD_BYTES) return refuse(413, "That photo is too big. Pick one under 15 MB.");
      const type = await imageType(sent);
      if (!type) return refuse(400, "Pick a JPG, PNG or WebP picture.");
      photo = new Blob([await sent.arrayBuffer()], { type });
    }
    const imageUrl = photo && (await saveUploadedMedia("memories", photo)).url;
    if (!getMemberById(session.familyId, memberId)) {
      deleteMediaByUrl(imageUrl); // removed while the photo arrived
      return refuse(404, "Family member not found");
    }

    const memory: MemoryItem = {
      id: crypto.randomUUID(),
      title,
      yearLabel: field("yearLabel").slice(0, 60),
      placeLabel: field("placeLabel").slice(0, 60),
      memberId,
      imageUrl,
      docAiStatus: "skipped",
      interviewPrompt: MEMORY_QUESTION,
      createdAt: new Date().toISOString(),
      sourceMode: "live",
    };
    insertMemoryRecord(session.familyId, memory);

    // Only when they said there is writing on it. Without that, nothing goes to Sarvam.
    let reason: string | undefined;
    if (photo && field("hasTextHint") === "true") {
      let read: Awaited<ReturnType<typeof parseDocumentWithVision>> | undefined;
      const over = hasSarvamKey() ? overBudget(session, "memories") : null;
      if (over) reason = (await over.json()).error;
      else if (hasSarvamKey()) {
        try {
          read = await parseDocumentWithVision(photo, `memory.${photo.type.slice(6)}`, member.preferredLang);
        } catch (err) {
          console.error("Could not read the writing:", err instanceof Error ? err.name : err);
        }
      }
      const status = read?.status === "parsed" ? "parsed" : read?.status === "no_text" ? "no_text" : "failed";
      setMemoryText(session.familyId, memory.id, status, status === "parsed" ? read!.text : undefined);
      if (status === "failed") reason = `The card is saved, but the writing couldn't be read. ${reason ?? ""}`.trim();
    }

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ reason, memories: state.memories, stats: state.stats });
  } catch (err) {
    console.error("Could not save memory:", err instanceof Error ? err.name : err);
    return refuse(500, "The memory wasn't saved. Please try again.");
  }
});
