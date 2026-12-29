import { getFullState, getMemberById, sessionForToken } from "./db";
import type { Session } from "./session";
import type { SupportedLang } from "./types";

/** All that an elder's page is ever told. */
export interface ElderHome {
  id: string;
  name: string; // first name only
  language: SupportedLang;
  family: string;
}

export function elderHome({ familyId, memberId }: Session): ElderHome {
  const me = getMemberById(familyId, memberId)!; // a session belongs to a member who is still there
  // ponytail: reads the whole family for its name. Give db.ts a small query if this is ever slow.
  const { family } = getFullState(familyId);
  return { id: me.id, name: me.name.trim().split(/\s+/)[0], language: me.preferredLang, family: family.name };
}

/** What /elder shows for this link, or the address to go to instead. */
export function elderPage(token: string | undefined): ElderHome | "/" | "/start" {
  const session = token ? sessionForToken(token) : null;
  if (!session) return "/start";
  return session.role === "elder" || session.kind === "sample" ? elderHome(session) : "/";
}
