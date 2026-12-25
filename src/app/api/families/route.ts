import { NextRequest, NextResponse } from "next/server";
import { createFamily, createLink, getSampleVisitor } from "@/lib/db";
import { isSupportedLang } from "@/lib/languages";
import { NO_STORE, readJson, setSessionCookie } from "@/lib/session";

/** The name if Intl knows it, or "" for unknown. An offset such as +05:30 isn't a place, so it doesn't count. */
function knownTimeZone(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z]/.test(value)) return "";
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return value;
  } catch {
    return "";
  }
}

const shortText = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 60) : "");

/** Starts a real family, or gives this visitor their own way into the sample. Public: there is no session yet. */
export async function POST(req: NextRequest) {
  try {
    const body = await readJson(req);
    if (body instanceof NextResponse) return body;
    let person: { familyId: string; memberId: string };
    if (body.sample === true) {
      person = getSampleVisitor();
    } else {
      const name = shortText(body.familyName);
      const memberName = shortText(body.myName);
      const preferredLang = shortText(body.language);
      if (!name || !memberName || !isSupportedLang(preferredLang)) {
        return NextResponse.json(
          { error: "Enter a family name, your name and your language." },
          { status: 400 }
        );
      }
      person = createFamily({ name, memberName, preferredLang, timezone: knownTimeZone(body.timezone) });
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
