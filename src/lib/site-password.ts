export const SITE_COOKIE = "kc_site";

/**
 * SHA-256 as hex. Only ever given to someone who typed the password. The first demo button gave everyone a hash of the
 * password alone, so this is of something more, and those no longer open the site.
 */
export async function siteToken(password: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`kaapi-2 ${password}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time compare for two siteToken() results, which are always the same length. */
export function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** SITE_PASSWORD without the stray spaces or newline a paste can add. Blank counts as not set. */
export function cleanPassword(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

/** Opt-in flag for a public demo: anyone may open a sample family of their own, without the password. */
export function isDemoPasswordShown(value: string | undefined): boolean {
  return /^(1|true|yes)$/i.test(value?.trim() ?? "");
}

const PUBLIC_PATHS = ["/unlock", "/api/unlock", "/api/status", "/icon.svg", "/manifest.json", "/sw.js"];

export function isPublicPath(pathname: string): boolean {
  // A private link is let through to its own route, which checks it and gives nothing for a bad one
  return PUBLIC_PATHS.includes(pathname) || pathname.startsWith("/_next/static/") || /^\/f\/[\w-]+$/.test(pathname);
}

export async function siteAccess(input: {
  password: string | undefined;
  production: boolean;
  cookie: string | undefined;
  pathname: string;
}): Promise<"allow" | "locked" | "misconfigured"> {
  const { production, cookie, pathname } = input;
  const password = cleanPassword(input.password);
  if (pathname === "/api/status") return "allow";
  if (!password) return production ? "misconfigured" : "allow";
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
  if (/^\/unlock\/?$/.test(url.pathname)) return "/"; // Or the right password leads back to the form.
  return url.pathname + url.search;
}

/**
 * The last entry in X-Forwarded-For is the one the nearest proxy added.
 * Earlier entries can be sent by the visitor, so trusting them would let a forged
 * header dodge the limit. Behind two proxies that would be the inner one, and visitors share a limit.
 */
export function clientAddress(headers: Headers): string {
  // Render sits behind Cloudflare, which always writes the visitor's own address here
  const seen = process.env.RENDER === "true" && headers.get("cf-connecting-ip");
  return network(seen || headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown");
}

/** The first half of an IPv6 address: a home or a phone has the whole other half to itself. IPv4 stays as it is. */
function network(address: string): string {
  if (!address.includes(":")) return address;
  if (address.includes(".")) return address.match(/\d+(\.\d+){3}/)?.[0] ?? address; // ::ffff:1.2.3.4 or 1.2.3.4:5678
  const [head, tail] = address.split("::").map((half) => half.split(":"));
  const zeros = tail ? Array(Math.max(0, 8 - head.length - tail.length)).fill("0") : [];
  return [...head, ...zeros, ...(tail ?? [])].slice(0, 4).map((group) => parseInt(group || "0", 16)).join(":");
}

// ponytail: kept in memory, so it resets on restart and covers one server. Move to the database if we run more.
let failures: { address: string; at: number }[] = [];

/** True after 10 wrong passwords in a minute from this address, or 600 in a minute from everyone. */
export function isLimited(address: string, now = Date.now()): boolean {
  failures = failures.filter((f) => now - f.at < 60_000);
  return failures.length >= 600 || failures.filter((f) => f.address === address).length >= 10;
}

export function recordFailure(address: string, now = Date.now()): void {
  failures.push({ address, at: now });
}
