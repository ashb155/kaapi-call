import { after, NextResponse } from "next/server";
import { countSampleNote, getFullState, getMemberById, getNoteSentBy } from "@/lib/db";
import { receiveNote } from "@/lib/process-note";
import { hasSarvamKey } from "@/lib/sarvam";
import { phoneId, privateRoute } from "@/lib/session";
import { MAX_UPLOAD_BYTES, TOO_BIG } from "@/lib/types";

const OVER = {
  copy: "This sample has had its 10 new notes. You can still look around, or start your own family.",
  day: "The samples have had all their new notes for today. You can still look around, or start your own family.",
};

export const POST = privateRoute({ who: "anyone", body: "form" }, async ({ session, body: formData }) => {
  try {
    const file = formData.get("file");
    const audio = file instanceof Blob && file.size > 0 ? file : undefined;
    const typedText = String(formData.get("demoText") || "").trim();
    if (!audio && !typedText) {
      return NextResponse.json(
        { error: "The recording was empty. Please try again." },
        { status: 400 }
      );
    }

    if (audio && audio.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: TOO_BIG }, { status: 413 });
    }

    // A note belongs to whoever's link is open. A caller may upload a WhatsApp clip that someone else
    // in the family recorded, and anyone in the sample can speak.
    const sourceLabel = audio && formData.get("sourceLabel") === "whatsapp" ? "whatsapp" : "mic";
    const mayChoose =
      session.kind === "sample" || (session.role === "caller" && sourceLabel === "whatsapp");
    const memberId =
      (mayChoose && String(formData.get("memberId") || "")) || session.memberId;
    if (!getMemberById(session.familyId, memberId)) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }

    const id = phoneId(formData.get("id"));
    // One that arrived before and is sent again after a lost answer isn't new
    if (session.kind === "sample" && !(id && getNoteSentBy(session.familyId, session.memberId, id))) {
      const over = countSampleNote(session.familyId);
      if (over) return NextResponse.json({ error: OVER[over] }, { status: 429 });
    }

    const { note, done } = await receiveNote(session.familyId, session.memberId, {
      id,
      audio,
      filename: audio instanceof File ? audio.name : "voice-note.webm",
      memberId,
      language: String(formData.get("language") || "unknown"),
      durationSec: Number(formData.get("durationSec")),
      typedText,
      sourceLabel,
    });
    // Already running: an after() callback never runs if the phone has hung up by now
    after(done);

    if (session.role === "elder") {
      return NextResponse.json({ note: { id: note.id, status: note.status } });
    }

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      mode: hasSarvamKey() ? "live" : "demo",
      note,
      notes: state.notes,
      radar: state.radar,
      stats: state.stats,
    });
  } catch (err) {
    console.error("Could not save the voice note:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "The note wasn't saved. Please try again." }, { status: 500 });
  }
});
