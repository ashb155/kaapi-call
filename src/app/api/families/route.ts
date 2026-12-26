import { NextRequest, NextResponse } from "next/server";
import { checkText } from "@/lib/contact";
import { createFamily, createLink, createSampleCopy } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { NO_STORE, readJson, setSessionCookie } from "@/lib/session";
import { SITE_COOKIE, clientAddress, siteAccess } from "@/lib/site-password";
import { isTimeZone } from "@/lib/when";

// ponytail: kept in memory, so a restart forgets it and it covers one server. Move it to the database if we run more.
let made: { by: string; at: number }[] = [];

/** True once `most` were made from this address in the last hour. If not, this one counts. */
function tooMany(req: NextRequest, what: "sample" | "family", most: number): boolean {
  if (!req.headers.has("x-forwarded-for")) return false; // Next always sets it, so only our own tests get here
  const by = `${what} ${clientAddress(req.headers)}`;
  made = made.filter((m) => Date.now() - m.at < 3600_000);
  if (made.filter((m) => m.by === by).length >= most) return true;
  made.push({ by, at: Date.now() });
  return false;
}

const refuse = (error: string) =>
  NextResponse.json({ error }, { status: 429, headers: { "Cache-Control": NO_STORE } });

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Starts a real family, or makes this visitor a sample family of their own. Public: there is no session yet. */
export async function POST(req: NextRequest) {
  try {
    const body = await readJson(req);
    if (body instanceof NextResponse) return body;
    let person: { familyId: string; memberId: string } | null;
    if (body.sample === true) {
      if (tooMany(req, "sample", 20)) {
        return refuse("Many samples were opened from this connection. Please try again in an hour.");
      }
      person = createSampleCopy();
      if (!person) return refuse("All the samples for today have been opened. Please try again tomorrow.");
    } else {
      // With the demo on, the gate lets everyone come this far. A real family has no spending limit.
      const access = await siteAccess({
        password: process.env.SITE_PASSWORD,
        production: process.env.NODE_ENV === "production",
        cookie: req.cookies.get(SITE_COOKIE)?.value,
        pathname: "/api/families",
      });
      if (access !== "allow") {
        return NextResponse.json({ error: "Enter the site password first. Only samples are open to everyone." }, { status: 401 });
      }
      const name = text(body.familyName);
      const memberName = text(body.myName);
      const preferredLang = text(body.language);
      if (!name || !memberName || !isSupportedLang(preferredLang)) {
        return NextResponse.json(
          { error: "Enter a family name, your name and your language." },
          { status: 400 }
        );
      }
      const tooLong = checkText("A family name", name, 60) ?? checkText("A name", memberName, 60);
      if (tooLong) return NextResponse.json({ error: tooLong }, { status: 400 });
      if (tooMany(req, "family", 5)) {
        return refuse("Many families were started from this connection. Please try again in an hour.");
      }
      person = createFamily({ name, memberName, preferredLang, timezone: isTimeZone(body.timezone) ? body.timezone : "" });
    }
    const token = createLink(person.familyId, person.memberId, "caller");
    // A real family's first person gets their link here, once: it is the only way back in
    const res = NextResponse.json(
      { link: body.sample === true ? null : `/f/${token}` },
      { headers: { "Cache-Control": NO_STORE } }
    );
    setSessionCookie(res, token);
    return res;
  } catch (err) {
    console.error("Could not start a family:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "That didn't work. Please try again." }, { status: 500 });
  }
}
