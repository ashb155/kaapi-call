import crypto from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { getFullState, insertPendingNote } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { processNote } from "@/lib/process-note";
import { hasSarvamKey } from "@/lib/sarvam";
import { saveUploadedMedia } from "@/lib/storage";
import type { SupportedLang, VoiceNote } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const language = String(formData.get("language") || "unknown");
    const durationSec = Number(formData.get("durationSec"));
    const typedText = String(formData.get("demoText") || "").trim();

    // Persist uploaded/recorded audio permanently on disk
    let audioUrl: string | undefined;
    if (file instanceof Blob && file.size > 0) {
      const filename = file instanceof File ? file.name : "voice-note.webm";
      audioUrl = (await saveUploadedMedia("notes", file, filename)).url;
    }
    if (!audioUrl && !typedText) {
      return NextResponse.json(
        { error: "The recording was empty. Please try again." },
        { status: 400 }
      );
    }

    // Save first. Sarvam is only called after the reply has gone out.
    const note: VoiceNote = {
      id: crypto.randomUUID(),
      memberId: String(formData.get("memberId") || "ajji"),
      createdAt: new Date().toISOString(),
      durationSec: Number.isFinite(durationSec) ? Math.max(0, Math.round(durationSec)) : 0,
      language: (isSupportedLang(language) ? language : "unknown") as SupportedLang,
      originalTranscript: typedText,
      englishSummary: "",
      translations: {},
      mood: "",
      urgency: "soon",
      sourceLabel: formData.get("sourceLabel") === "whatsapp" ? "whatsapp" : "mic",
      audioUrl,
      sourceMode: "live",
      status: "processing",
    };
    insertPendingNote(note);
    after(() => processNote(note.id));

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
