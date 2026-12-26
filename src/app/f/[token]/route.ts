import { NextRequest, NextResponse } from "next/server";
import { isSampleToken, sessionForToken } from "@/lib/db";
import { setSessionCookie } from "@/lib/session";

/**
 * Opens a private link. It changes nothing in the database, because WhatsApp opens links too, to preview them.
 * A bad link leaves the cookie alone, so it can't sign anyone out.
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
  return res;
}
