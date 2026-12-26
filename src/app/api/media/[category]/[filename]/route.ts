import fs from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { parseByteRange } from "@/lib/byte-range";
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

  // Support HTTP 206 byte ranges (including suffix bytes=-N) for smooth Safari/iOS/Chrome scrubbing
  if (range) {
    const parsed = parseByteRange(range, total);
    if (!parsed) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    }
    const { start, end } = parsed;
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
