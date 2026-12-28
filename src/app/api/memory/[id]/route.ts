import { NextResponse } from "next/server";
import { deleteMemory, getFullState, getMemberById, updateMemory } from "@/lib/db";
import { deleteMediaByUrl } from "@/lib/storage";
import { privateRoute } from "@/lib/session";

export const PATCH = privateRoute(
  { feature: ["memories", "change"], body: "json" },
  async ({ session, params: { id }, body: sent }) => {
    try {
      const body = sent as {
        title?: string;
        yearLabel?: string;
        placeLabel?: string;
        memberId?: string;
      };
      if (body.title !== undefined && !String(body.title).trim()) {
        return NextResponse.json({ error: "Give this memory a title." }, { status: 400 });
      }
      if (body.memberId !== undefined && !getMemberById(session.familyId, String(body.memberId))) {
        return NextResponse.json({ error: "Family member not found" }, { status: 404 });
      }
      const updated = updateMemory(session.familyId, id, {
        title: typeof body.title === "string" ? body.title : undefined,
        yearLabel: typeof body.yearLabel === "string" ? body.yearLabel : undefined,
        placeLabel: typeof body.placeLabel === "string" ? body.placeLabel : undefined,
        memberId: typeof body.memberId === "string" ? body.memberId : undefined,
      });
      if (!updated) {
        return NextResponse.json({ error: "Memory not found" }, { status: 404 });
      }
      const state = getFullState(session.familyId, session.memberId);
      return NextResponse.json({
        memory: updated,
        memories: state.memories,
        stats: state.stats,
      });
    } catch (err) {
      console.error("Could not update memory:", err instanceof Error ? err.name : err);
      return NextResponse.json({ error: "The memory wasn't updated. Please try again." }, { status: 500 });
    }
  }
);

export const DELETE = privateRoute({ feature: ["memories", "change"] }, async ({ session, params: { id } }) => {
  try {
    const result = deleteMemory(session.familyId, id);
    if (!result.deleted) {
      return NextResponse.json({ error: "Memory not found" }, { status: 404 });
    }
    result.urls.forEach(deleteMediaByUrl);

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      deleted: true,
      memories: state.memories,
      stats: state.stats,
    });
  } catch (err) {
    console.error("Could not delete memory:", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "The memory wasn't deleted. Please try again." }, { status: 500 });
  }
});
