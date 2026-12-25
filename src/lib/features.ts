import type { Session } from "./session";

export type Feature = "radio" | "memories" | "ask";

/** These three come back for real families last, one at a time, each after passing the privacy tests (D13). */
export function canUse(session: Session, feature: Feature, action: "view" | "change"): boolean {
  return session.kind === "sample" && feature !== "ask" && action === "view";
}
