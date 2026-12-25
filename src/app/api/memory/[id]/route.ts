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
    if (result.imageUrl) deleteMediaByUrl(result.imageUrl);
    if (result.storyAudioUrl) deleteMediaByUrl(result.storyAudioUrl);

    const state = getFullState(session.familyId, session.memberId);
    return NextResponse.json({
      deleted: true,
      memories: state.memories,
      stats: state.stats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not delete memory";
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
