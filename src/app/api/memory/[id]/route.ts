import { NextRequest, NextResponse } from "next/server";
import { deleteMemory, getFullState } from "@/lib/db";
import { deleteMediaByUrl } from "@/lib/storage";
import { requireFeature } from "@/lib/session";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = requireFeature(req, "memories", "change");
  if (session instanceof NextResponse) return session;
  try {
    const { id } = await context.params;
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
}
