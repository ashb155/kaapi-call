import { safeNextPath } from "@/lib/site-password";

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

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF6EE] px-6 py-10 text-[#231A14]">
      {/* A plain form, so it works without JavaScript and inside WhatsApp's browser. */}
      <form method="post" action="/api/unlock" className="w-full max-w-sm">
        <h1 className="font-display text-3xl font-semibold">Kaapi &amp; Call</h1>
        {badLink && <p className="mt-2 text-base font-semibold">That link doesn&apos;t work any more. Ask your family for a new one.</p>}
        <p className="mt-2 text-base text-[#6E5B4B]">{badLink ? "Or enter the password you were given." : "Enter the password you were given."}</p>
        <input type="hidden" name="next" value={safeNextPath(typeof next === "string" ? next : null)} />
        <label htmlFor="password" className="mt-8 block text-base font-semibold">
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
          className="mt-6 min-h-12 w-full rounded-xl bg-[#C2522D] px-4 text-base font-semibold text-white outline-offset-2 hover:bg-[#9F3E1E] focus-visible:outline-2 focus-visible:outline-[#231A14]"
        >
          Open
        </button>
      </form>
    </main>
  );
}
