import fs from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { resolveSafeMediaPath } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ category: string; filename: string }> }
) {
  const { category, filename } = await context.params;
  const resolved = resolveSafeMediaPath(category, filename);
  if (!resolved) {
    return NextResponse.json({ error: "Media not found" }, { status: 404 });
  }

  const stat = fs.statSync(resolved.absPath);
  const total = stat.size;
  const range = req.headers.get("range");

  // Support HTTP 206 byte ranges for smooth audio scrubbing on Safari/iOS/Chrome
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? Number(match[1]) : 0;
    const end = match && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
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
        "Cache-Control": "public, max-age=31536000, immutable",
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
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
