import assert from "node:assert/strict";
import { test } from "node:test";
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
