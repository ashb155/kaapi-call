export const SITE_COOKIE = "kc_site";

/** SHA-256 as hex. Web Crypto, because middleware runs on the Edge runtime. */
export async function siteToken(password: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time compare for two siteToken() results, which are always the same length. */
export function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const PUBLIC_PATHS = ["/unlock", "/api/unlock", "/api/status", "/icon.svg", "/manifest.json", "/sw.js"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname) || pathname.startsWith("/_next/static/");
}

export async function siteAccess(input: {
  password: string | undefined;
  production: boolean;
  cookie: string | undefined;
  pathname: string;
}): Promise<"allow" | "locked" | "misconfigured"> {
  const { password, production, cookie, pathname } = input;
  if (pathname === "/api/status") return "allow";
  // A blank password counts as not set, so a live site is never open by accident.
  if (!password?.trim()) return production ? "misconfigured" : "allow";
  if (isPublicPath(pathname)) return "allow";
  return cookie && sameToken(cookie, await siteToken(password)) ? "allow" : "locked";
}

/** Where to go after unlocking: a path on this site, or the home page. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next?.startsWith("/") || next.includes("\\")) return "/";
  // Parse it as a browser would, so tabs, newlines and "/..//" can't hide a second slash.
  const base = "http://site.invalid";
  const url = URL.canParse(next, base) ? new URL(next, base) : null;
  if (url?.origin !== base || url.pathname.startsWith("//")) return "/";
  return url.pathname + url.search;
}

/**
 * The last entry in X-Forwarded-For is the one the nearest proxy (Render's) added.
 * Earlier entries can be sent by the visitor, so trusting them would let a forged
 * header dodge the limit. If Render adds an inner proxy, visitors share a limit.
 */
export function clientAddress(forwardedFor: string | null): string {
  return forwardedFor?.split(",").at(-1)?.trim() || "unknown";
}

// ponytail: kept in memory, so it resets on restart and covers one server. Move to the database if we run more.
let tries: { address: string; at: number }[] = [];

/** Counts one password try. False when over 10 a minute for an address, or 60 a minute in total. */
export function allowTry(address: string, now = Date.now()): boolean {
  tries = tries.filter((t) => now - t.at < 60_000);
  if (tries.length >= 60 || tries.filter((t) => t.address === address).length >= 10) return false;
  tries.push({ address, at: now });
  return true;
}
