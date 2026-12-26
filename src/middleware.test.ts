import assert from "node:assert/strict";
import { after, test } from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

const before = process.env.SITE_PASSWORD;
after(() => {
  if (before === undefined) delete process.env.SITE_PASSWORD;
  else process.env.SITE_PASSWORD = before;
});

test("the password page is on the address the visitor opened, not the server's own", async () => {
  process.env.SITE_PASSWORD = "made-up-password-1";
  // Behind a proxy, Next.js gives the request its own local address
  const open = (url: string, host?: string) => middleware(new NextRequest(url, { headers: host ? { host } : {} }));
  const res = await open("https://localhost:3130/f/abc?x=1", "laptop.example.ts.net");
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "https://laptop.example.ts.net/unlock?next=%2Ff%2Fabc%3Fx%3D1");
  assert.equal((await open("http://localhost:3000/", "localhost:3000")).headers.get("location"), "http://localhost:3000/unlock?next=%2F");
  assert.equal((await open("http://localhost:3000/")).headers.get("location"), "http://localhost:3000/unlock?next=%2F");
  // A host that can't be one falls back, and never breaks the page
  assert.equal((await open("http://localhost:3000/", "bad host/evil")).headers.get("location"), "http://localhost:3000/unlock?next=%2F");
});
