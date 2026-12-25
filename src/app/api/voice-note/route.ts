import { after, NextRequest, NextResponse } from "next/server";
import { getFullState } from "@/lib/db";
import { receiveNote } from "@/lib/process-note";
import { hasSarvamKey } from "@/lib/sarvam";

export async function POST(req: NextRequest) {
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

    const { note, done } = await receiveNote({
      audio,
      filename: audio instanceof File ? audio.name : "voice-note.webm",
      memberId: String(formData.get("memberId") || "ajji"),
      language: String(formData.get("language") || "unknown"),
      durationSec: Number(formData.get("durationSec")),
      typedText,
      sourceLabel: formData.get("sourceLabel") === "whatsapp" ? "whatsapp" : "mic",
    });
    // Already running: an after() callback never runs if the phone has hung up by now
    after(done);

    const state = getFullState();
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
