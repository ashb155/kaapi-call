import assert from "node:assert/strict";
import { after, test } from "node:test";
import { NextRequest } from "next/server";
import { siteToken } from "./lib/site-password";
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
  const res = await open("https://localhost:3130/elder?x=1", "laptop.example.ts.net");
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "https://laptop.example.ts.net/unlock?next=%2Felder%3Fx%3D1");
  assert.equal((await open("http://localhost:3000/", "localhost:3000")).headers.get("location"), "http://localhost:3000/unlock?next=%2F");
  assert.equal((await open("http://localhost:3000/")).headers.get("location"), "http://localhost:3000/unlock?next=%2F");
  // A host that can't be one falls back, and never breaks the page
  assert.equal((await open("http://localhost:3000/", "bad host/evil")).headers.get("location"), "http://localhost:3000/unlock?next=%2F");
});

test("an upload that may pass has arrived before its route starts, and one that may not is never read", async () => {
  process.env.SITE_PASSWORD = "made-up-password-1";
  // Next.js itself doesn't wait on the Node runtime, and the route then fails with "body is disturbed or locked"
  const upload = async (cookie: string) => {
    let sent = 0;
    const body = new ReadableStream({
      async pull(to) {
        await new Promise((done) => setTimeout(done, 5));
        if (++sent > 5) to.close();
        else to.enqueue(new Uint8Array(1000));
      },
    });
    const init = { method: "POST", headers: { cookie }, body, duplex: "half" } as ConstructorParameters<typeof NextRequest>[1];
    const res = await middleware(new NextRequest("http://localhost:3000/api/voice-note", init));
    return { status: res.status, all: sent > 5 };
  };
  assert.deepEqual(await upload(`kc_site=${await siteToken("made-up-password-1")}`), { status: 200, all: true });
  assert.deepEqual(await upload(""), { status: 401, all: false });
  // Next.js would cut this one short
  const cookie = `kc_site=${await siteToken("made-up-password-1")}`;
  const big = await middleware(new NextRequest("http://localhost:3000/api/voice-note", { method: "POST", headers: { cookie, "content-length": "16777217" }, body: "x" }));
  assert.equal(big.status, 413);
  assert.match((await big.json()).error, /too big/);
});
