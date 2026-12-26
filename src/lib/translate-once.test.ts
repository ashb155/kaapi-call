import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { translateOnce } from "./translate-once";

test("the same translation is asked for once, in flight and afterwards", async () => {
  let asked = 0;
  globalThis.fetch = (async () => {
    asked++;
    return Response.json({ translatedText: "नमस्ते" });
  }) as typeof fetch;
  const both = await Promise.all([
    translateOnce("hello", "en-IN", "hi-IN"),
    translateOnce("hello", "en-IN", "hi-IN"),
  ]);
  assert.deepEqual(both, ["नमस्ते", "नमस्ते"]);
  await translateOnce("hello", "en-IN", "hi-IN");
  assert.equal(asked, 1);
  await translateOnce("hello", "en-IN", "kn-IN");
  assert.equal(asked, 2);
});

test("a failure is remembered, and Try again really asks again, once", async () => {
  mock.timers.enable({ apis: ["setTimeout"] }); // or the minute it is remembered for would be a real one
  let asked = 0;
  let works = false;
  globalThis.fetch = (async () => (asked++, Response.json(works ? { translatedText: "ನಮಸ್ಕಾರ" } : { error: "down" }))) as typeof fetch;
  const ask = (again?: boolean) => translateOnce("bye", "en-IN", "kn-IN", again);
  await assert.rejects(ask());
  await assert.rejects(ask()); // the page was refreshed
  assert.equal(asked, 1);
  works = true;
  assert.deepEqual(await Promise.all([ask(true), ask(true)]), ["ನಮಸ್ಕಾರ", "ನಮಸ್ಕಾರ"]); // two quick taps
  assert.equal(asked, 2);
  await ask(true);
  assert.equal(asked, 2); // it worked, so nothing is paid for again
});
