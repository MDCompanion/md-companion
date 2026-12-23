// Gauntlet IV's Tweak: "Health: Infinite" names the bytes it expects, and (with a local game
// file and the saved state at the start of the fourth maze, skipped without them) through the same
// patch the player applies: fifteen seconds standing among monsters costs the plain game health
// (hits and the clock) and the changed one none.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { HEALTH_STAYS, HOUSE_RULES } from "../houserules.ts";
import { game } from "../module.ts";
import { playerStatus } from "../status.ts";

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");
const STATE = join(process.env.GAUNTLET4_STATES ?? localPath("states/gauntlet-4"), "maze-level4.state");

test("one Tweak, whose edits keep their length", () => {
  assert.equal(game.houseRules, HOUSE_RULES);
  assert.deepEqual(
    HOUSE_RULES.map((r) => [r.id, r.normal, r.changed]),
    [["health", "Normal", "Infinite"]],
  );
  for (const edit of HEALTH_STAYS.edits) assert.equal(edit.expect.length, edit.put.length);
});

test("in play: the plain game loses health among monsters, the changed one none", {
  skip: found && existsSync(STATE) ? false : "no Gauntlet IV ROM or no saved state",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const state = decodeState(new Uint8Array(readFileSync(STATE))) as MachineState;
  const lost = (patched: boolean) => {
    const m = new Genesis(rom);
    m.restore(state);
    if (patched) assert.equal(m.applyPatch(HEALTH_STAYS), "done");
    const before = playerStatus(m.ram)[0].health;
    for (let f = 0; f < 900; f++) m.runFrame();
    return before - playerStatus(m.ram)[0].health;
  };
  assert.ok(lost(false) >= 100, "the plain game loses health");
  assert.equal(lost(true), 0, "none lost with the Tweak");
});
