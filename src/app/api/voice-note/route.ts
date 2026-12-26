import { after, NextResponse } from "next/server";
import { getFullState, getMemberById, getNoteSentBy } from "@/lib/db";
import { receiveNote } from "@/lib/process-note";
import { overBudget } from "@/lib/sample-budget";
import { hasSarvamKey } from "@/lib/sarvam";
import { phoneId, privateRoute } from "@/lib/session";
import { MAX_TYPED, MAX_UPLOAD_BYTES, TOO_BIG, typedTooLong } from "@/lib/types";

export const POST = privateRoute({ who: "anyone", body: "form" }, async ({ session, body: formData }) => {
  try {
    const file = formData.get("file");
    const audio = file instanceof Blob && file.size > 0 ? file : undefined;
    // A form sends each new line as two characters
    const typedText = String(formData.get("demoText") || "").replaceAll("\r\n", "\n").trim();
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
    if (!(id && getNoteSentBy(session.familyId, session.memberId, id))) {
      const over = overBudget(session, "notes", { words: typedText, audio });
      if (over) return over;
      if (typedText.length > MAX_TYPED.real) return NextResponse.json({ error: typedTooLong("real") }, { status: 413 });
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
