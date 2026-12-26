import { after, NextResponse } from "next/server";
import { callForRecap, getFullState, getMemberById, getRecap } from "@/lib/db";
import { receiveRecap } from "@/lib/process-note";
import { overBudget } from "@/lib/sample-budget";
import { phoneId, privateRoute } from "@/lib/session";
import { MAX_TYPED, MAX_UPLOAD_BYTES, TOO_BIG, typedTooLong } from "@/lib/types";

/** What was said about a call I made. It joins that call and never logs another. */
export const POST = privateRoute({ body: "form" }, async ({ session, body: form }) => {
  try {
    const memberId = String(form.get("memberId") || "");
    if (!getMemberById(session.familyId, memberId)) {
      return NextResponse.json(
        { error: "This can't be saved, because they were removed from your family.", code: "no_member" },
        { status: 404 }
      );
    }
    const file = form.get("file");
    const audio = file instanceof Blob && file.size > 0 ? file : undefined;
    // A form sends each new line as two characters
    const typedText = String(form.get("text") || "").replaceAll("\r\n", "\n").trim();
    if (!audio && !typedText) {
      return NextResponse.json({ error: "Record or type what you talked about first." }, { status: 400 });
    }
    if (audio && audio.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: TOO_BIG }, { status: 413 });
    }
    // The call may have been undone on another phone. The phone uses the code to say so.
    const callId = callForRecap(session.familyId, session.memberId, memberId, String(form.get("callId") || ""));
    if (!callId) {
      return NextResponse.json(
        { error: "Tap Call, then We spoke. Then try this again.", code: "no_call" },
        { status: 404 }
      );
    }

    const id = phoneId(form.get("id"));
    // One that arrived before and is sent again after a lost answer isn't new
    if (!id || getRecap(session.familyId, id)?.callerId !== session.memberId) {
      const over = overBudget(session, "notes", { words: typedText, audio });
      if (over) return over;
      if (typedText.length > MAX_TYPED.real) return NextResponse.json({ error: typedTooLong("real") }, { status: 413 });
    }

    const { recap, done } = await receiveRecap(session.familyId, session.memberId, callId, {
      id,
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
