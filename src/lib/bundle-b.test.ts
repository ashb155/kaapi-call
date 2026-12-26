import assert from "node:assert/strict";
import { test } from "node:test";
import { parseByteRange } from "./byte-range";
import { hashTtsKey } from "./storage";

test("parseByteRange handles standard, open-ended, and suffix byte ranges", () => {
  assert.deepEqual(parseByteRange("bytes=0-99", 500), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange("bytes=400-", 500), { start: 400, end: 499 });
  assert.deepEqual(parseByteRange("bytes=-100", 500), { start: 400, end: 499 });
  assert.deepEqual(parseByteRange("bytes=-900", 500), { start: 0, end: 499 });
  assert.equal(parseByteRange("bytes=500-600", 500), null);
  assert.equal(parseByteRange("bytes=200-100", 500), null);
  assert.equal(parseByteRange("bytes=-0", 500), null);
  assert.equal(parseByteRange("bytes=-", 500), null);
});

test("hashTtsKey differentiates model, speaker, and gender", () => {
  const kV4F = hashTtsKey("hello", "kn-IN", 0.96, "female", "bulbul:v4-flash", "chaitra_kn_conversation");
  const kV4M = hashTtsKey("hello", "kn-IN", 0.96, "male", "bulbul:v4-flash", "chetan_kn_conversation");
  const kV3F = hashTtsKey("hello", "kn-IN", 0.96, "female", "bulbul:v3", "kavitha");
  assert.notEqual(kV4F, kV4M);
  assert.notEqual(kV4F, kV3F);
  assert.equal(
    kV4F,
    hashTtsKey("hello", "kn-IN", 0.96, "female", "bulbul:v4-flash", "chaitra_kn_conversation")
  );
});
