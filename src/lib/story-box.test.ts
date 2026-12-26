import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./fake-indexeddb.fixture";
import { load } from "./phone-store";
import { dropStory, sendStory, waitingStories } from "./story-box";

const story = { id: "a".repeat(32), meId: "me", memoryId: "m", audioBlob: new Blob(["x"], { type: "audio/webm" }) };
const answers = (body: unknown, status = 200) =>
  mock.method(globalThis, "fetch", async () => Response.json(body, { status }));

test("a story waits on the phone until a card has its id", async () => {
  for (const [body, status] of [[{ error: "gone" }, 404], [{ memories: [] }, 200]] as const) {
    answers(body, status);
    await assert.rejects(sendStory(story));
  }
  assert.equal(waitingStories("me").length, 1);
  assert.equal((await load("me")).filter((r) => r.kind === "story").length, 1);
  answers({ memories: [{ storyId: story.id }] });
  assert.ok(await sendStory(story));
  assert.equal(waitingStories("me").length, 0);
  assert.equal((await load("me")).length, 0);
  dropStory(story.id);
});
