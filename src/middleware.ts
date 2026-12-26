import { NextRequest, NextResponse } from "next/server";
import { SITE_COOKIE, siteAccess } from "@/lib/site-password";

// No matcher on purpose: every request passes through here, so a new route is locked by default.
export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const access = await siteAccess({
    password: process.env.SITE_PASSWORD,
    production: process.env.NODE_ENV === "production",
    cookie: req.cookies.get(SITE_COOKIE)?.value,
    pathname,
  });
  if (access === "allow") return NextResponse.next();

  const headers = { "Cache-Control": "no-store" };
  const isApi = pathname.startsWith("/api/");

  if (access === "misconfigured") {
    const error = "This site isn't ready yet. Its owner needs to set SITE_PASSWORD.";
    return isApi
      ? NextResponse.json({ error }, { status: 503, headers })
      : new NextResponse(error, { status: 503, headers });
  }

  if (isApi) {
    return NextResponse.json({ error: "Enter the site password first." }, { status: 401, headers });
  }
  // Behind a proxy, req.url holds the server's own address, so use the one the visitor opened
  const site = `${req.nextUrl.protocol}//${req.headers.get("host")}`;
  const unlock = new URL("/unlock", req.headers.has("host") && URL.canParse(site) ? site : req.url);
  unlock.searchParams.set("next", pathname + search);
  return NextResponse.redirect(unlock, { status: 303, headers });
}
