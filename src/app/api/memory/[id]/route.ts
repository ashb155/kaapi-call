import { NextResponse } from "next/server";
import { deleteMemory, getFullState } from "@/lib/db";
import { deleteMediaByUrl } from "@/lib/storage";
import { privateRoute } from "@/lib/session";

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
