import type { Session } from "./session";

export type Feature = "radio" | "memories" | "ask";

/** These three open for real families one at a time, each after passing the privacy tests (D13). */
export function canUse(session: Session, feature: Feature, action: "view" | "change"): boolean {
  // A real family's radio is made on the phone from its own notes, so there is only something to view
  if (feature === "radio" && action === "view") return true;
  if (feature === "memories") return session.kind === "real" || action === "view";
  if (feature === "ask") return session.kind === "real"; // never in a sample
  return session.kind === "sample" && action === "view";
}
