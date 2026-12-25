import { NextResponse, type NextRequest } from "next/server";
import { sessionForToken } from "./db";
import { canUse, type Feature } from "./features";

export interface Session {
  familyId: string;
  memberId: string;
  role: "caller" | "elder";
  kind: "real" | "sample";
}

export const SESSION_COOKIE = "kc_session";

/** The cookie holds the link's own token and is looked up every time, so a reset works at once. */
export function getSession(req: NextRequest): Session | null {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  return token ? sessionForToken(token) : null;
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 365 * 24 * 60 * 60,
    path: "/",
  });
}

function refuse(status: number, code: string, error: string): NextResponse {
  return NextResponse.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Whoever is asking, or the answer to send instead. Every private route starts with this. */
export function requireSession(
  req: NextRequest,
  who: "caller" | "anyone" = "caller"
): Session | NextResponse {
  const session = getSession(req);
  if (!session) return refuse(401, "no_session", "Open your private family link first.");
  // The page says who it was loaded for. If another person's link was opened on this phone since,
  // an old page must not save the first person's words or recording as the second one's.
  const pageIsFor = req.headers.get("x-kaapi-me");
  if (pageIsFor && pageIsFor !== session.memberId) {
    return refuse(409, "other_person", "Someone else's link is open on this phone now. Open yours again first.");
  }
  if (who === "caller" && session.role !== "caller") {
    return refuse(403, "elder", "Your link is for sending voice notes only.");
  }
  return session;
}

export function requireFeature(
  req: NextRequest,
  feature: Feature,
  action: "view" | "change"
): Session | NextResponse {
  const session = requireSession(req);
  if (session instanceof NextResponse || canUse(session, feature, action)) return session;
  return refuse(403, "not_open", "This part of the app isn't open yet.");
}
