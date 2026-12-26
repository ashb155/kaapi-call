import { NextRequest, NextResponse } from "next/server";
import { isSampleToken, sessionForToken } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/session";
import { SITE_COOKIE, isDemoPasswordShown, siteAccess } from "@/lib/site-password";
import { TOO_BIG } from "@/lib/types";

export const config = { runtime: "nodejs" }; // so that it can look a private link up in the database

// A private link alone doesn't open these. Someone could start a family there, and stay after their link is reset.
const PASSWORD_ONLY = /^\/(start|try|api\/families)(\/|$)/;

// No matcher on purpose: every request passes through here, so a new route is locked by default. A private link
// does open it, so use privateRoute, or add it to PASSWORD_ONLY.
export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const access = await siteAccess({
    password: process.env.SITE_PASSWORD,
    production: process.env.NODE_ENV === "production",
    cookie: req.cookies.get(SITE_COOKIE)?.value,
    pathname,
  });
  if (access === "allow") return pass(req);

  // A real family's link that works counts too: an elder can't be asked for a password in English.
  // Looked up each time, so a reset works at once.
  const link = req.cookies.get(SESSION_COOKIE)?.value;
  const mine = access === "locked" && link ? sessionForToken(link) : null;
  if (mine?.kind === "real" && !PASSWORD_ONLY.test(pathname)) return pass(req);
  // In a public demo anyone may open a sample, and use the one they opened. Its own limits hold. The routes say when it
  // has ended, and /api/families asks for the password itself before it starts a real family.
  const demo = access === "locked" && isDemoPasswordShown(process.env.SHOW_DEMO_PASSWORD);
  if (demo && (PASSWORD_ONLY.test(pathname) || (link && isSampleToken(link)))) return pass(req);
  const badLink = Boolean(link) && !mine && !isSampleToken(link!); // a sample has no family to ask for a new one

  const headers = { "Cache-Control": "no-store" };
  const isApi = pathname.startsWith("/api/");

  if (access === "misconfigured") {
    const error = "This site isn't ready yet. Its owner needs to set SITE_PASSWORD.";
    return isApi
      ? NextResponse.json({ error }, { status: 503, headers })
      : new NextResponse(error, { status: 503, headers });
  }

  if (isApi) {
    // The code tells an open page that its link was reset
    const body = badLink ? { error: "Open your private family link first.", code: "no_session" } : { error: "Enter the site password first." };
    return NextResponse.json(body, { status: 401, headers });
  }
  // Behind a proxy, req.url holds the server's own address, so use the one the visitor opened
  const site = `${req.nextUrl.protocol}//${req.headers.get("host")}`;
  const unlock = new URL("/unlock", req.headers.has("host") && URL.canParse(site) ? site : req.url);
  unlock.searchParams.set("next", badLink ? "/start?error=link" : pathname + search);
  return NextResponse.redirect(unlock, { status: 303, headers });
}

/**
 * Lets a request through once its whole body is here. On the Node runtime Next.js 15.5 doesn't wait for that itself
 * (`finalize()` in next-server.js has no await), so some uploads failed with "body is disturbed or locked".
 */
async function pass(req: NextRequest) {
  // Next.js cuts a longer one short: see middlewareClientMaxBodySize in next.config.ts
  if (Number(req.headers.get("content-length")) > 16 * 1024 * 1024) {
    return NextResponse.json({ error: TOO_BIG }, { status: 413, headers: { "Cache-Control": "no-store" } });
  }
  if (req.body) for await (const _ of req.body as unknown as AsyncIterable<Uint8Array>);
  return NextResponse.next();
}
