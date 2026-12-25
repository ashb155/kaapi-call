import { NextRequest, NextResponse } from "next/server";
import { createLink, getMemberById, getMembers, resetLink } from "@/lib/db";
import { requireSession, setSessionCookie } from "@/lib/session";

/** Makes a person's private link, or replaces it with `reset`. The link is in this answer and nowhere else. */
export async function POST(req: NextRequest) {
  const session = requireSession(req);
  if (session instanceof NextResponse) return session;
  if (session.kind === "sample") {
    return NextResponse.json({ error: "The sample family has no private links." }, { status: 403 });
  }
  try {
    const { memberId, reset } = (await req.json()) as { memberId?: unknown; reset?: unknown };
    const member = getMemberById(session.familyId, String(memberId ?? ""));
    if (!member) return NextResponse.json({ error: "Family member not found" }, { status: 404 });
    if (!member.role) {
      return NextResponse.json({ error: `Choose what ${member.name} can do first.` }, { status: 400 });
    }
    if (member.hasLink && reset !== true) {
      return NextResponse.json(
        { error: `${member.name} already has a link. Reset it to get a new one.` },
        { status: 409 }
      );
    }
    const token = member.hasLink
      ? resetLink(session.familyId, member.id)
      : createLink(session.familyId, member.id, member.role);
    const res = NextResponse.json(
      { link: `/f/${token}`, members: getMembers(session.familyId) },
      { headers: { "Cache-Control": "no-store" } }
    );
    // A reset cancels this phone's link too when it is mine, so move this phone to the new one
    if (member.id === session.memberId) setSessionCookie(res, token);
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not make the link";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
