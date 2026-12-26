import { NextRequest, NextResponse } from "next/server";
import {
  SITE_COOKIE,
  cleanPassword,
  clientAddress,
  isDemoPasswordShown,
  isLimited,
  recordFailure,
  safeNextPath,
  sameToken,
  siteToken,
} from "@/lib/site-password";

const MAX_BODY_BYTES = 4096;

// A relative Location, because behind Render's proxy the request URL can hold an internal host.
function goTo(path: string) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "no-store" },
  });
}

/** The form fields, or null once the body passes 4 KB. Counts real bytes: Content-Length can be missing or false. */
async function readForm(req: NextRequest): Promise<URLSearchParams | null> {
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

export async function POST(req: NextRequest) {
  const address = clientAddress(req.headers.get("x-forwarded-for"));
  if (isLimited(address)) return goTo("/unlock?error=slow");

  const form = await readForm(req);
  if (!form) {
    return NextResponse.json(
      { error: "That request is too large." },
      { status: 413, headers: { "Cache-Control": "no-store" } }
    );
  }
  const next = safeNextPath(form.get("next"));

  const password = cleanPassword(process.env.SITE_PASSWORD);
  if (!password) return goTo(next); // Development only: middleware answers 503 in production.

  const token = await siteToken(password);
  const demoAllowed = form.get("demo") === "1" && isDemoPasswordShown(process.env.SHOW_DEMO_PASSWORD);
  const typed = demoAllowed ? token : await siteToken(form.get("password") ?? "");

  // Checked again with no await before the count, so tries sent all at once can't slip past the limit.
  if (isLimited(address)) return goTo("/unlock?error=slow");
  if (!sameToken(typed, token)) {
    recordFailure(address);
    return goTo(`/unlock?${new URLSearchParams({ error: "wrong", next })}`);
  }

  const res = goTo(next);
  res.cookies.set(SITE_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60,
    path: "/",
  });
  return res;
}
