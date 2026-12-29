import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ElderPage } from "@/components/ElderPage";
import { sessionForToken } from "@/lib/db";
import { elderPage } from "@/lib/elder";
import { SESSION_COOKIE } from "@/lib/session";

export const metadata: Metadata = { title: "Kaapi & Call", description: "Send a voice message to your family." };

export default async function Page() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const home = elderPage(token);
  if (typeof home === "string") redirect(home);
  const isSample = Boolean(token && sessionForToken(token)?.kind === "sample");
  return <ElderPage home={home} backHref={isSample ? "/" : undefined} />;
}
