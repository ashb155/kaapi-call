import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseEpisode } from "./choose-episode";
import { SEED_EPISODE } from "./seed";

const show = (id: string, title = id) => ({ ...SEED_EPISODE, id, title });
const archive = [show("new"), show("middle"), show("old")]; // newest first, as the server sends it

test("nothing picked: the newest show", () => {
  assert.equal(chooseEpisode(archive, null).id, "new");
});

test("a picked show stays when a newer one arrives, in its fresh copy", () => {
  const reloaded = [show("newest"), show("new"), show("middle"), show("old", "fresh title")];
  assert.equal(chooseEpisode(reloaded, "old").title, "fresh title");
});

test("a picked show that no longer exists: the newest", () => {
  assert.equal(chooseEpisode(archive, "gone").id, "new");
});

test("asked for a language: its newest show, or the newest of all when it has none", () => {
  const kannada = (id: string) => ({ ...show(id), language: "kn-IN" as const });
  const mixed = [show("new"), kannada("kn-new"), kannada("kn-old")];
  assert.equal(chooseEpisode(mixed, "kn-IN").id, "kn-new");
  assert.equal(chooseEpisode(mixed, "ta-IN").id, "new");
});

test("a newest show with nothing in it is passed over", () => {
  assert.equal(chooseEpisode([{ ...show("empty"), segments: [] }, ...archive], null).id, "new");
});
