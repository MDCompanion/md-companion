// The enemies in battle, from the saved first random battle one frame on (the battle is still
// being set up in the saved frame). Needs the ROM (the names) and the saved battle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { panelViews } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const STATE = localPath("states/phantasy-star-2/ps2_battle.state");
const skip = !found ? "no Phantasy Star II ROM found" : !existsSync(STATE) ? "needs states/phantasy-star-2/ps2_battle.state" : false;

test("the first random battle shows its two enemies with names and hit points", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom);
  machine.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  machine.runFrame();
  assert.deepEqual(panelViews(null, rom)(machine.ram).enemies, [
    { name: "MOSQUITO", hp: 9, hpMax: 9 },
    { name: "FIRE ANT", hp: 9, hpMax: 9 },
  ]);
  assert.equal(panelViews(null, rom)(new Uint8Array(0x10000)).enemies, undefined, "out of battle: no enemies");
});
