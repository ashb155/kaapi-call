import { NextRequest, NextResponse } from "next/server";
import { isSampleToken, sessionForToken } from "@/lib/db";
import { setSessionCookie } from "@/lib/session";
import { SITE_COOKIE, cleanPassword, siteToken } from "@/lib/site-password";

/**
 * Opens a private link. It changes nothing in the database, because WhatsApp opens links too, to preview them.
 * A bad link leaves the cookie alone, so it can't sign anyone out.
 * One that works counts as the site password too: an elder can't be asked for a password in English.
 */
export async function GET(_req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const session = sessionForToken(token);
  const res = new NextResponse(null, {
    status: 303,
    headers: {
      // Relative, because behind Render's proxy the request URL can hold an internal host
      Location: !session
        ? isSampleToken(token) ? "/start?sample=ended" : "/start?error=link"
        : session.role === "elder" ? "/elder" : "/",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
  if (session) setSessionCookie(res, token);
  const password = cleanPassword(process.env.SITE_PASSWORD);
  if (session?.kind === "real" && password) {
    res.cookies.set(SITE_COOKIE, await siteToken(password), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 365 * 24 * 60 * 60, // as long as the link's own cookie
      path: "/",
    });
  }
  return res;
}
