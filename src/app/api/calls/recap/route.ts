import { after, NextResponse } from "next/server";
import { callForRecap, getFullState, getMemberById } from "@/lib/db";
import { receiveRecap } from "@/lib/process-note";
import { privateRoute } from "@/lib/session";
import { MAX_UPLOAD_BYTES, TOO_BIG } from "@/lib/storage";

/** What was said about a call I made. It joins that call and never logs another. */
export const POST = privateRoute({ body: "form" }, async ({ session, body: form }) => {
  try {
    const memberId = String(form.get("memberId") || "");
    if (!getMemberById(session.familyId, memberId)) {
      return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    }
    const file = form.get("file");
    const audio = file instanceof Blob && file.size > 0 ? file : undefined;
    const typedText = String(form.get("text") || "").trim();
    if (!audio && !typedText) {
      return NextResponse.json({ error: "Record or type what you talked about first." }, { status: 400 });
    }
    if (audio && audio.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: TOO_BIG }, { status: 413 });
    }
    // A recording kept in Group after a failed send doesn't know its call
    const callId = callForRecap(session.familyId, session.memberId, memberId, String(form.get("callId") || ""));
    if (!callId) {
      return NextResponse.json(
        { error: "Tap We spoke first, then add what you talked about." },
        { status: 404 }
      );
    }

    const sentId = String(form.get("id") || "");
    const { recap, done } = await receiveRecap(session.familyId, session.memberId, callId, {
      id: /^[0-9a-f]{32}$/.test(sentId) ? sentId : undefined,
      audio,
      filename: audio instanceof File ? audio.name : "recap.webm",
      typedText,
    });
    // Already running: an after() callback never runs if the phone has hung up by now
    after(done);

    const { radar, callLogs, reminders, stats } = getFullState(session.familyId, session.memberId);
    return NextResponse.json({ recap: { id: recap.id, status: recap.status }, radar, callLogs, reminders, stats });
  } catch (err) {
    console.error("Could not save a recap:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "Your recap wasn't saved. Please try again." }, { status: 500 });
  }
});
