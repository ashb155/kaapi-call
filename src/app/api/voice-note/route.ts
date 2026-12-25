import { after, NextRequest, NextResponse } from "next/server";
import { getFullState, getMemberById } from "@/lib/db";
import { receiveNote } from "@/lib/process-note";
import { hasSarvamKey } from "@/lib/sarvam";
import { requireSession } from "@/lib/session";

export async function POST(req: NextRequest) {
  const session = requireSession(req, "anyone");
  if (session instanceof NextResponse) return session;
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const audio = file instanceof Blob && file.size > 0 ? file : undefined;
    const typedText = String(formData.get("demoText") || "").trim();
    if (!audio && !typedText) {
      return NextResponse.json(
        { error: "The recording was empty. Please try again." },
        { status: 400 }
      );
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

    const { note, done } = await receiveNote(session.familyId, {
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
      nudges: state.nudges,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not save the voice note";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
