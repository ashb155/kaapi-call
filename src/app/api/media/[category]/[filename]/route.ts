import fs from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { mediaBelongsTo } from "@/lib/db";
import { resolveSafeMediaPath } from "@/lib/storage";
import { requireSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ category: string; filename: string }> }
) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  const { category, filename } = await context.params;
  const resolved = resolveSafeMediaPath(category, filename);
  if (!resolved || !mediaBelongsTo(session.familyId, `/api/media/${category}/${filename}`)) {
    return NextResponse.json({ error: "Media not found" }, { status: 404 });
  }

  const stat = fs.statSync(resolved.absPath);
  const total = stat.size;
  // "bytes=0-99", "bytes=100-" or "bytes=-100". Anything else gets the whole file.
  const range = /^bytes=(?=.*\d)(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");

  // Support HTTP 206 byte ranges for smooth audio scrubbing on Safari/iOS/Chrome
  if (range) {
    const [, first, last] = range;
    // With no first number, the last one counts back from the end
    const start = first ? Number(first) : Math.max(0, total - Number(last));
    const end = first && last ? Math.min(total - 1, Number(last)) : total - 1;
    if (start >= total || start > end) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    }
    const chunk = fs.readFileSync(resolved.absPath).subarray(start, end + 1);
    return new NextResponse(chunk, {
      status: 206,
      headers: {
        "Content-Type": resolved.contentType,
        "Content-Length": String(chunk.byteLength),
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
      },
    });
  }

  const buffer = fs.readFileSync(resolved.absPath);
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": resolved.contentType,
      "Content-Length": String(total),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
    },
  });
}
