import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ElderPage } from "@/components/ElderPage";
import { elderPage } from "@/lib/elder";
import { SESSION_COOKIE } from "@/lib/session";

export const metadata: Metadata = { title: "Kaapi & Call", description: "Send a voice message to your family." };

export default async function Page() {
  const home = elderPage((await cookies()).get(SESSION_COOKIE)?.value);
  if (typeof home === "string") redirect(home);
  return <ElderPage home={home} />;
}
