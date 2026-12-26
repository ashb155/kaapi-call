import { NextResponse, type NextRequest } from "next/server";
import { isSampleToken, sessionForToken } from "./db";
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

/** An id made on the phone by newId, or undefined. */
export const phoneId = (value: unknown): string | undefined =>
  typeof value === "string" && /^[0-9a-f]{32}$/.test(value) ? value : undefined;

export const NO_STORE = "private, no-store";

function refuse(status: number, code: string, error: string, more = {}): NextResponse {
  return NextResponse.json({ error, code, ...more }, { status, headers: { "Cache-Control": NO_STORE } });
}

/** A JSON object, or the answer to send instead. Also stops another site's plain form from posting here. */
export async function readJson(req: NextRequest): Promise<Record<string, unknown> | NextResponse> {
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return refuse(415, "bad_request", "Send this as application/json.");
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : refuse(400, "bad_request", "That request couldn't be read. Please try again.");
}

interface Bodies {
  none: undefined;
  json: Record<string, unknown>;
  form: FormData;
}

interface Rule<B extends keyof Bodies> {
  /** Callers only, unless this says otherwise. */
  who?: "anyone";
  feature?: [Feature, "view" | "change"];
  /** It changes the family or its people. A sample's stay as they are, or one more language would make its notes cost more. */
  changesFamily?: boolean;
  body?: B;
}

/** Whoever is asking, or the answer to send instead. */
function check(req: NextRequest, { who, feature, changesFamily }: Rule<keyof Bodies>): Session | NextResponse {
  const session = getSession(req);
  if (!session) {
    return isSampleToken(req.cookies.get(SESSION_COOKIE)?.value ?? "")
      ? refuse(401, "no_session", "This sample has ended. You can open a new one.", { ended: true })
      : refuse(401, "no_session", "Open your private family link first.");
  }
  // The page says whose it is. If another person's link was opened on this phone since, an old page
  // or draft must not save the first person's words or recording as the second one's.
  const pageIsFor = req.headers.get("x-kaapi-me");
  if (pageIsFor && pageIsFor !== session.memberId) {
    return refuse(409, "other_person", "Someone else's link is open on this phone now. Open yours again first.");
  }
  if (who !== "anyone" && session.role !== "caller") {
    return refuse(403, "elder", "Your link is for sending voice notes only.");
  }
  if (changesFamily && session.kind === "sample") {
    return refuse(403, "sample", "You can't change the sample family. Start your own family to do that.");
  }
  if (feature && !canUse(session, ...feature)) {
    return refuse(403, "not_open", "This part of the app isn't open yet.");
  }
  return session;
}

/**
 * Wraps every private route: checks who is asking, reads the body, and keeps the reply out of caches.
 * The check runs again once the body is in, because a link can be reset while a slow upload arrives.
 */
export function privateRoute<B extends keyof Bodies = "none">(
  rule: Rule<B>,
  handler: (request: {
    req: NextRequest;
    session: Session;
    body: Bodies[B];
    params: Record<string, string>;
  }) => Promise<Response>
) {
  return async (
    req: NextRequest,
    context: { params: Promise<Record<string, string>> }
  ): Promise<Response> => {
    let session = check(req, rule);
    if (session instanceof NextResponse) return session;

    let body: unknown;
    if (rule.body === "json") body = await readJson(req);
    if (rule.body === "form") {
      body = await req
        .formData()
        .catch(() => refuse(400, "bad_request", "That upload couldn't be read. Please try again."));
    }
    if (body instanceof NextResponse) return body;
    if (rule.body) session = check(req, rule);
    if (session instanceof NextResponse) return session;

    const res = await handler({ req, session, body: body as Bodies[B], params: await context.params });
    if (!res.headers.has("Cache-Control")) res.headers.set("Cache-Control", NO_STORE);
    return res;
  };
}
