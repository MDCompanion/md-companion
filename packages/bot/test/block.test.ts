import { test } from "node:test";
import assert from "node:assert/strict";
import { freshBlocker, noteBlock } from "../src/block.ts";

test("a block waits, then steps round, then reports stuck", () => {
  const blocker = freshBlocker(3, 2);
  assert.equal(noteBlock(blocker, false), "wait");
  assert.equal(noteBlock(blocker, false), "wait");
  assert.equal(noteBlock(blocker, false), "wait");
  assert.equal(noteBlock(blocker, false), "around");
  assert.equal(noteBlock(blocker, false), "around");
  assert.equal(noteBlock(blocker, false), "stuck");
});

test("moving clears the wait", () => {
  const blocker = freshBlocker(2, 2);
  noteBlock(blocker, false);
  noteBlock(blocker, false);
  assert.equal(noteBlock(blocker, true), "clear");
  assert.equal(blocker.waited, 0);
  assert.equal(noteBlock(blocker, false), "wait");
});
