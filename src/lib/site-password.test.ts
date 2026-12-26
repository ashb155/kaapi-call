import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../app/api/unlock/route";
import {
  clientAddress,
  isDemoPasswordShown,
  isLimited,
  isPublicPath,
  recordFailure,
  safeNextPath,
  siteAccess,
  siteToken,
} from "./site-password";

const password = "test-password";

test("right cookie is allowed", async () => {
  const cookie = await siteToken(password);
  assert.match(cookie, /^[0-9a-f]{64}$/);
  assert.equal(await siteAccess({ password, production: true, cookie, pathname: "/api/state" }), "allow");
});

test("wrong cookie is locked", async () => {
  for (const cookie of ["", "x", password, await siteToken("another-password")]) {
    assert.equal(await siteAccess({ password, production: true, cookie, pathname: "/" }), "locked");
  }
});

test("no cookie is locked", async () => {
  for (const pathname of ["/", "/api/state", "/api/media/notes/a.webm"]) {
    assert.equal(await siteAccess({ password, production: true, cookie: undefined, pathname }), "locked");
    assert.equal(await siteAccess({ password, production: false, cookie: undefined, pathname }), "locked");
  }
});

test("spaces or a newline pasted around SITE_PASSWORD are ignored", async () => {
  const cookie = await siteToken(password);
  assert.equal(
    await siteAccess({ password: ` ${password}\r\n`, production: true, cookie, pathname: "/" }),
    "allow"
  );
});

test("SHOW_DEMO_PASSWORD only enables the demo hint when explicitly true", () => {
  for (const on of ["true", "TRUE", "1", "yes", " true\n"]) {
    assert.equal(isDemoPasswordShown(on), true, JSON.stringify(on));
  }
  for (const off of [undefined, "", " ", "false", "0", "no", "maybe"]) {
    assert.equal(isDemoPasswordShown(off), false, JSON.stringify(off));
  }
});

test("no password in production is misconfigured", async () => {
  for (const missing of [undefined, "", "  "]) {
    for (const pathname of ["/", "/unlock", "/api/unlock", "/api/state", "/_next/static/a.js"]) {
      assert.equal(
        await siteAccess({ password: missing, production: true, cookie: undefined, pathname }),
        "misconfigured"
      );
    }
  }
});

test("no password in development is allowed", async () => {
  assert.equal(
    await siteAccess({ password: undefined, production: false, cookie: undefined, pathname: "/api/state" }),
    "allow"
  );
});

test("/api/status is always allowed", async () => {
  for (const p of [undefined, password]) {
    for (const production of [true, false]) {
      assert.equal(
        await siteAccess({ password: p, production, cookie: undefined, pathname: "/api/status" }),
        "allow"
      );
    }
  }
});

test("the unlock page and app shell files are public", () => {
  for (const pathname of [
    "/unlock",
    "/api/unlock",
    "/api/status",
    "/_next/static/chunks/main.js",
    "/icon.svg",
    "/manifest.json",
    "/sw.js",
    "/f/aB-_9", // the link itself is checked by its route, which gives nothing for a bad one
  ]) {
    assert.equal(isPublicPath(pathname), true, pathname);
  }
});

test("/api/statusx, /unlockme and /api/media/notes/a.webm are not public", () => {
  for (const pathname of [
    "/api/statusx",
    "/unlockme",
    "/api/media/notes/a.webm",
    "/",
    "/api/status/x",
    "/_next/staticx",
    "/_next/image",
    "/f",
    "/f/",
    "/f/a/b",
    "/f/../api/state",
    "/f/%2e%2e",
    "/f/a.b",
    "/family",
    "/elder",
  ]) {
    assert.equal(isPublicPath(pathname), false, pathname);
  }
});

test("after unlocking, only a path on this site is followed", () => {
  assert.equal(safeNextPath("/?tab=radio&lang=kn-IN"), "/?tab=radio&lang=kn-IN");
  assert.equal(safeNextPath("/f/aB-_9"), "/f/aB-_9"); // a private link still opens
  assert.equal(safeNextPath("/a/ಕಾಫಿ"), "/a/%E0%B2%95%E0%B2%BE%E0%B2%AB%E0%B2%BF");
  for (const bad of [
    null,
    undefined,
    "",
    "evil.test",
    "https://evil.test/",
    "javascript:alert(1)",
    "//evil.test",
    "/\\evil.test",
    "/ok\\evil.test",
    "/\t/evil.test",
    "/\n/evil.test",
    "/..//evil.test",
    "/.//evil.test",
    "/unlock",
    "/unlock/",
    "/unlock?next=%2F&error=wrong",
    "/x/../unlock",
  ]) {
    assert.equal(safeNextPath(bad), "/", String(bad));
  }
});

test("a path that only starts like /unlock is still followed", () => {
  assert.equal(safeNextPath("/unlockme?a=1"), "/unlockme?a=1");
});

test("the address is the one the nearest proxy added, not one the visitor sent", () => {
  const from = (h: Record<string, string>) => clientAddress(new Headers(h));
  assert.equal(from({ "x-forwarded-for": "1.1.1.1, 2.2.2.2,  3.3.3.3" }), "3.3.3.3");
  assert.equal(from({ "x-forwarded-for": "3.3.3.3" }), "3.3.3.3");
  assert.equal(from({}), "unknown");
  // One person on IPv6 has countless addresses, all with the same first half
  const v6 = (address: string) => from({ "x-forwarded-for": address });
  assert.equal(v6("2001:db8:1:2:aaaa::1"), v6("2001:0DB8:1:2:ffff:1:2:3"));
  assert.notEqual(v6("2001:db8:1:2::1"), v6("2001:db8:1:3::1"));
  assert.equal(v6("2001:db8::1"), v6("2001:db8:0:0:9::"));
  assert.equal(v6("::ffff:3.3.3.3"), "3.3.3.3");
  assert.equal(v6("3.3.3.3:5678"), "3.3.3.3");
  // Only Render is known to sit behind Cloudflare, which overwrites this one. Anywhere else a visitor could make it up.
  const both = { "x-forwarded-for": "9.9.9.9, 10.0.0.1", "cf-connecting-ip": "4.4.4.4" };
  assert.equal(from(both), "10.0.0.1");
  process.env.RENDER = "true";
  try {
    assert.equal(from(both), "4.4.4.4");
    assert.equal(from({ "x-forwarded-for": "3.3.3.3" }), "3.3.3.3");
  } finally {
    delete process.env.RENDER;
  }
});

test("10 wrong tries block that address only", () => {
  const start = 1_000_000;
  for (let i = 0; i < 10; i++) {
    assert.equal(isLimited("a", start + i), false);
    recordFailure("a", start + i);
  }
  assert.equal(isLimited("a", start + 10), true);
  assert.equal(isLimited("b", start + 10), false);
  assert.equal(isLimited("a", start + 59_999), true);
  assert.equal(isLimited("a", start + 60_000), false);
});

test("60 wrong tries from other addresses don't block a new address", () => {
  const start = 2_000_000;
  for (let i = 0; i < 60; i++) recordFailure(`other-${i}`, start);
  assert.equal(isLimited("new", start), false);
});

test("600 wrong tries in a minute block everyone until the minute is over", () => {
  const start = 3_000_000;
  for (let i = 0; i < 599; i++) recordFailure(`other-${i}`, start);
  assert.equal(isLimited("new", start), false);
  recordFailure("other-599", start);
  assert.equal(isLimited("new", start), true);
  assert.equal(isLimited("new", start + 60_000), false);
});

// The rest call the real route. Keep them last: they use the real clock, the ones above use small fake times.
function unlock(address: string, body: BodyInit, headers: Record<string, string> = {}) {
  process.env.SITE_PASSWORD = `${password}\n`;
  return POST(
    new NextRequest("http://internal.test/api/unlock", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-forwarded-for": address,
        ...headers,
      },
      body,
      duplex: "half",
    })
  );
}
const right = `password=${password}&next=%2F%3Ftab%3Dradio`;
const isSlow = (res: Response) => res.headers.get("location") === "/unlock?error=slow";

test("correct passwords never use up tries", async () => {
  for (let i = 0; i < 30; i++) {
    const res = await unlock("family", right);
    assert.equal(res.headers.get("location"), "/?tab=radio");
    assert.match(res.headers.get("set-cookie") ?? "", /^kc_site=[0-9a-f]{64};/);
  }
});

test("an address over its limit is refused even with the right password", async () => {
  for (let i = 0; i < 10; i++) {
    const res = await unlock("guesser", "password=nope");
    assert.equal(res.headers.get("location"), "/unlock?error=wrong&next=%2F");
    assert.equal(res.headers.get("set-cookie"), null);
  }
  const res = await unlock("guesser", right);
  assert.ok(isSlow(res));
  assert.equal(res.headers.get("set-cookie"), null);
});

test("wrong tries sent all at once can't slip past the limit", async () => {
  const all = await Promise.all(Array.from({ length: 50 }, () => unlock("burst", "password=nope")));
  assert.equal(all.filter((res) => !isSlow(res)).length, 10);
});

/** A 256 KB body that records how much of it was read. */
function bigBody() {
  const seen = { bytes: 0 };
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        seen.bytes += 1024;
        controller.enqueue(new Uint8Array(1024).fill(97));
        if (seen.bytes >= 256 * 1024) controller.close();
      },
    },
    { highWaterMark: 0 }
  );
  return { seen, stream };
}

test("a body over 4 KB is refused, whatever Content-Length says", async () => {
  for (const headers of [undefined, { "content-length": "10" }]) {
    const { seen, stream } = bigBody();
    assert.equal((await unlock("big", stream, headers)).status, 413);
    assert.ok(seen.bytes <= 8192, `read ${seen.bytes} bytes`);
  }
  assert.equal((await unlock("big", `${right}&x=${"a".repeat(4096)}`)).status, 413);
});

test("a limited address is refused before its body is read", async () => {
  for (let i = 0; i < 10; i++) await unlock("limited", "password=nope");
  const { seen, stream } = bigBody();
  assert.ok(isSlow(await unlock("limited", stream)));
  assert.equal(seen.bytes, 0);
});

test("a cookie from the first demo button, a bare hash of the password, no longer opens the site", async () => {
  const cookie = createHash("sha256").update(password).digest("hex");
  assert.equal(await siteAccess({ password, production: true, cookie, pathname: "/" }), "locked");
});

test("the demo button never gives the password's cookie, whatever a form says", async () => {
  const prev = process.env.SHOW_DEMO_PASSWORD;
  try {
    process.env.SHOW_DEMO_PASSWORD = "true";
    const res = await unlock("demo-on", "demo=1&next=%2F");
    assert.equal(res.headers.get("location"), "/unlock?error=wrong&next=%2F");
    assert.equal(res.headers.get("set-cookie"), null);
  } finally {
    if (prev === undefined) delete process.env.SHOW_DEMO_PASSWORD;
    else process.env.SHOW_DEMO_PASSWORD = prev;
  }
});
