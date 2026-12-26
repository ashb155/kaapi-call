import { cookies } from "next/headers";
import { StartForm } from "@/components/StartForm";
import { getFullState, isSampleToken, sessionForToken } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/session";
import { SITE_COOKIE, siteAccess } from "@/lib/site-password";

export default async function StartPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { error, sample } = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = token ? sessionForToken(token) : null;
  const sampleOver = token !== undefined && !session && isSampleToken(token);
  // In a public demo this page is open to all, but only the password starts a real family
  const access = await siteAccess({
    password: process.env.SITE_PASSWORD,
    production: process.env.NODE_ENV === "production",
    cookie: (await cookies()).get(SITE_COOKIE)?.value,
    pathname: "/start",
  });
  const ended = sample === "ended" || sampleOver; // the first can be an old link, while another sample is open

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF6EE] px-6 py-10 text-[#231A14]">
      <div className="w-full max-w-sm">
        <h1 className="font-display text-3xl font-semibold">Kaapi &amp; Call</h1>
        <p className="mt-2 text-base text-[#6E5B4B]">
          See who in your family needs a call today, and why.
        </p>
        {error === "link" && (
          <p role="alert" className="mt-4 rounded-xl bg-[#C2522D]/10 px-4 py-3 text-base text-[#9F3E1E]">
            That link doesn&apos;t work any more. Ask your family for a new one.
          </p>
        )}
        {ended && (
          <p role="alert" className="mt-4 rounded-xl bg-[#C2522D]/10 px-4 py-3 text-base text-[#9F3E1E]">
            That sample has ended. Each one lasts up to 24 hours. You can open a new one below.
          </p>
        )}
        <StartForm
          signedIn={session?.kind === "real"}
          mayStart={access === "allow"}
          sampleFirst={ended || sample === "new" || sample === "now" || access !== "allow"}
          openNow={sample === "now" && !session}
          openedAs={session?.memberId ?? null}
          sampleOver={sampleOver}
        >
          {session && (
            <div className="mt-6 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] p-4 text-base">
              <p>
                This phone is signed in to{" "}
                <strong>{session.role === "elder" ? "your family" : getFullState(session.familyId).family.name}</strong>.
              </p>
              {/* A plain link: it must load the page again with the cookie as it is now */}
              <a
                href={session.role === "elder" ? "/elder" : "/"}
                className="mt-3 flex min-h-12 items-center justify-center rounded-xl bg-[#2F6B55] px-4 font-semibold text-white"
              >
                Go back
              </a>
              <p className="mt-3 text-sm text-[#6E5B4B]">
                {session.kind === "real"
                  ? "Choosing something below signs this phone out. You will need your private link to come back."
                  : "Choosing something below closes this sample for good."}
              </p>
            </div>
          )}
        </StartForm>
      </div>
    </main>
  );
}
