import assert from "node:assert/strict";
import { test } from "node:test";
import { allowTry, clientAddress, isPublicPath, safeNextPath, siteAccess, siteToken } from "./site-password";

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
  ]) {
    assert.equal(isPublicPath(pathname), false, pathname);
  }
});

test("after unlocking, only a path on this site is followed", () => {
  assert.equal(safeNextPath("/?tab=radio&lang=kn-IN"), "/?tab=radio&lang=kn-IN");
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
  ]) {
    assert.equal(safeNextPath(bad), "/", String(bad));
  }
});

test("the address is the one the nearest proxy added, not one the visitor sent", () => {
  assert.equal(clientAddress("1.1.1.1, 2.2.2.2,  3.3.3.3"), "3.3.3.3");
  assert.equal(clientAddress("3.3.3.3"), "3.3.3.3");
  assert.equal(clientAddress(null), "unknown");
});

test("ten tries a minute for each address", () => {
  const start = 1_000_000;
  for (let i = 0; i < 10; i++) assert.equal(allowTry("a", start + i), true);
  assert.equal(allowTry("a", start + 10), false);
  assert.equal(allowTry("b", start + 10), true);
  assert.equal(allowTry("a", start + 60_000), true);
});

test("many addresses together still hit a total limit", () => {
  const start = 2_000_000;
  const allowed = Array.from({ length: 500 }, (_, i) => allowTry(`forged-${i}`, start)).filter(Boolean);
  assert.equal(allowed.length, 60);
  assert.equal(allowTry("new", start + 60_000), true);
});
