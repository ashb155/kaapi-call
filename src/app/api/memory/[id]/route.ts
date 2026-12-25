import { NextRequest, NextResponse } from "next/server";
import { deleteMemory, getFullState } from "@/lib/db";
import { deleteMediaByUrl } from "@/lib/storage";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const result = deleteMemory(id);
    if (!result.deleted) {
      return NextResponse.json({ error: "Memory not found" }, { status: 404 });
    }
    if (result.imageUrl) deleteMediaByUrl(result.imageUrl);
    if (result.storyAudioUrl) deleteMediaByUrl(result.storyAudioUrl);

    const state = getFullState();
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
