import { NextRequest, NextResponse } from "next/server";
import {
  SITE_COOKIE,
  allowTry,
  clientAddress,
  safeNextPath,
  sameToken,
  siteToken,
} from "@/lib/site-password";

// A relative Location, because behind Render's proxy the request URL can hold an internal host.
function goTo(path: string) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "no-store" },
  });
}

export async function POST(req: NextRequest) {
  const allowed = allowTry(clientAddress(req.headers.get("x-forwarded-for")));
  const form = await req.formData().catch(() => null);
  const nextField = form?.get("next");
  const next = safeNextPath(typeof nextField === "string" ? nextField : null);
  const backWith = (error: "wrong" | "slow") =>
    goTo(`/unlock?${new URLSearchParams({ error, next })}`);

  if (!allowed) return backWith("slow");

  const password = process.env.SITE_PASSWORD;
  if (!password?.trim()) return goTo(next); // Development only: middleware answers 503 in production.

  const typed = form?.get("password");
  const token = await siteToken(password);
  if (typeof typed !== "string" || !sameToken(await siteToken(typed), token)) return backWith("wrong");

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
