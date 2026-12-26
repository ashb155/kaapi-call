import { cleanPassword, isDemoPasswordShown, safeNextPath } from "@/lib/site-password";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  wrong: "That password isn't right. Try again.",
  slow: "Too many tries. Wait a minute and try again.",
};

export default async function UnlockPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { error, next } = await searchParams;
  const message = typeof error === "string" ? ERRORS[error] : undefined;
  const nextPath = safeNextPath(typeof next === "string" ? next : null);
  const demoPassword = isDemoPasswordShown(process.env.SHOW_DEMO_PASSWORD)
    ? cleanPassword(process.env.SITE_PASSWORD)
    : undefined;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF6EE] px-6 py-10 text-[#231A14]">
      <div className="w-full max-w-sm">
        <h1 className="font-display text-3xl font-semibold">Kaapi &amp; Call</h1>
        <p className="mt-2 text-base text-[#6E5B4B]">
          {demoPassword
            ? "A quiet voice-first space to keep up with family."
            : "Enter the password you were given."}
        </p>

        {/* Plain forms, so unlocking works without JavaScript and inside WhatsApp's browser. */}
        {demoPassword && (
          <section className="mt-6 rounded-xl border border-[#E8DCCA] bg-[#FFFBF4] p-4">
            <p className="text-sm font-semibold text-[#231A14]">Hackathon demo access</p>
            <p className="mt-1 text-sm text-[#6E5B4B]">
              Demo password:{" "}
              <code className="rounded bg-[#F3EDE2] px-1.5 py-0.5 font-mono text-[#231A14] select-all">
                {demoPassword}
              </code>
            </p>
            <form method="post" action="/api/unlock" className="mt-4">
              <input type="hidden" name="next" value={nextPath} />
              <input type="hidden" name="password" value={demoPassword} />
              <button
                type="submit"
                className="min-h-12 w-full rounded-xl bg-[#C2522D] px-4 text-base font-semibold text-white outline-offset-2 hover:bg-[#9F3E1E] focus-visible:outline-2 focus-visible:outline-[#231A14]"
              >
                Open demo
              </button>
            </form>
          </section>
        )}

        <form method="post" action="/api/unlock" className={demoPassword ? "mt-6" : "mt-8"}>
          {demoPassword && (
            <div className="mb-4 flex items-center gap-3 text-xs text-[#6E5B4B]">
              <span className="h-px flex-1 bg-[#E8DCCA]" />
              <span>or enter the password</span>
              <span className="h-px flex-1 bg-[#E8DCCA]" />
            </div>
          )}
          <input type="hidden" name="next" value={nextPath} />
          <label htmlFor="password" className="block text-base font-semibold">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? "password-error" : undefined}
            className="mt-2 block min-h-12 w-full rounded-xl border border-[#6E5B4B] bg-[#FFFBF4] px-4 text-base outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#C2522D]"
          />
          {message && (
            <p id="password-error" role="alert" className="mt-2 text-base text-[#9F3E1E]">
              {message}
            </p>
          )}
          <button
            type="submit"
            className={
              demoPassword
                ? "mt-4 min-h-12 w-full rounded-xl border border-[#6E5B4B] bg-transparent px-4 text-base font-semibold text-[#231A14] outline-offset-2 hover:bg-[#F3EDE2] focus-visible:outline-2 focus-visible:outline-[#231A14]"
                : "mt-6 min-h-12 w-full rounded-xl bg-[#C2522D] px-4 text-base font-semibold text-white outline-offset-2 hover:bg-[#9F3E1E] focus-visible:outline-2 focus-visible:outline-[#231A14]"
            }
          >
            Open
          </button>
        </form>
      </div>
    </main>
  );
}
