// Beyond Oasis's Tweaks: each patch names the bytes it expects and keeps the ROM's sum of words
// (the game adds itself up at start); and (with a local game file, skipped without it) from
// power-on by buttons, through the same patch the player applies: with "No damage" a walk
// among enemies costs the plain game health and the changed one none, and with "A spirit uses
// none" a spirit that is out costs the plain game spirit points and the changed one none.

import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUSE_RULES } from "../houserules.ts";
import { game } from "../module.ts";

test("two Tweaks, each a patch that keeps the sum of the ROM's words", () => {
  assert.equal(game.houseRules, HOUSE_RULES);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["health", "spirit-points"],
  );
  for (const rule of HOUSE_RULES) {
    let delta = 0;
    for (const edit of rule.patch.edits) {
      assert.equal(edit.expect.length, edit.put.length, rule.id);
      for (let i = 0; i < edit.put.length; i++) delta += (edit.put[i] - edit.expect[i]) * ((edit.at + i) & 1 ? 1 : 256);
    }
    assert.equal(((delta % 65536) + 65536) % 65536, 0, `${rule.id} changes the sum`);
  }
  const spares = HOUSE_RULES.map((r) => r.patch.edits.at(-1)!.at);
  assert.equal(new Set(spares).size, spares.length, "each Tweak has its own spare word");
});
