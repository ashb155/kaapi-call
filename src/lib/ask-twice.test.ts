import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { askTwice } from "./ask-twice";

let removed = 0;
let drawn = 0;
const make = () => askTwice(() => removed++, () => drawn++);

beforeEach(() => {
  removed = drawn = 0;
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
});

test("one tap only asks, and a second one later removes, once", () => {
  const remove = make();
  remove.tap();
  assert.deepEqual([remove.asking, removed, drawn], [true, 0, 1]);
  mock.timers.tick(1000);
  remove.tap();
  assert.deepEqual([remove.asking, removed], [false, 1]);
  mock.timers.tick(10_000);
  remove.tap(); // starts over
  assert.deepEqual([remove.asking, removed], [true, 1]);
});

test("a double tap, or fast tapping, never removes", () => {
  const remove = make();
  for (let i = 0; i < 12; i++) {
    remove.tap();
    mock.timers.tick(250);
  }
  assert.equal(removed, 0);
});

test("the question goes away after a few seconds, or when it is about something else", () => {
  const remove = make();
  remove.tap();
  mock.timers.tick(6000);
  assert.deepEqual([remove.asking, drawn], [false, 2]);
  remove.tap();
  assert.equal(removed, 0, "this is a first tap again");
  mock.timers.tick(1000);
  remove.forget(); // another clip came
  assert.equal(remove.asking, false);
  remove.tap();
  assert.equal(removed, 0);
});
