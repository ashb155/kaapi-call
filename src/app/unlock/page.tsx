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
  // Someone whose link was reset lands here, and may never have had a password
  const badLink = next === "/start?error=link";
  const message = typeof error === "string" ? ERRORS[error] : undefined;
  const nextPath = safeNextPath(typeof next === "string" ? next : null);
  const showDemoButton =
    isDemoPasswordShown(process.env.SHOW_DEMO_PASSWORD) &&
    Boolean(cleanPassword(process.env.SITE_PASSWORD));

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF6EE] px-6 py-10 text-[#231A14]">
      <div className="w-full max-w-sm">
        <h1 className="font-display text-3xl font-semibold">Kaapi &amp; Call</h1>
        {badLink && <p className="mt-2 text-base font-semibold">That link doesn&apos;t work any more. Ask your family for a new one.</p>}
        <p className="mt-2 text-base text-[#6E5B4B]">
          {showDemoButton
            ? "A quiet voice-first space to keep up with family."
            : badLink
              ? "Or enter the password you were given."
              : "Enter the password you were given."}
        </p>

        {/* Plain forms, so unlocking works without JavaScript and inside WhatsApp's browser. */}
        {showDemoButton && (
          <form method="post" action="/api/unlock" className="mt-6">
            <input type="hidden" name="next" value={nextPath} />
            <input type="hidden" name="demo" value="1" />
            <button
              type="submit"
              className="min-h-12 w-full rounded-xl bg-[#C2522D] px-4 text-base font-semibold text-white outline-offset-2 hover:bg-[#9F3E1E] focus-visible:outline-2 focus-visible:outline-[#231A14]"
            >
              Open demo
            </button>
          </form>
        )}

        <form method="post" action="/api/unlock" className={showDemoButton ? "mt-6" : "mt-8"}>
          {showDemoButton && (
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
              showDemoButton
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
