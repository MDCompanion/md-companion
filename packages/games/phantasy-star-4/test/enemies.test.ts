// The enemies in battle, decoded from a saved battle on the open field (skipped without it).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { localPath } from "../../shared/localdata.ts";
import { decodeState } from "../../../machine/src/state.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { inBattle } from "../bot/read.ts";
import { enemiesView, panelViews } from "../panels.ts";

const STATE = localPath("states/phantasy-star-4/battle.state");

test("a saved battle decodes its enemies: names and hit points", {
  skip: !existsSync(STATE) ? "needs states/phantasy-star-4/battle.state" : false,
}, () => {
  const ram = (decodeState(new Uint8Array(readFileSync(STATE))) as MachineState).ram;
  assert.ok(inBattle(ram));
  const enemies = [
    { name: "MONSTERFLY", hp: 20, hpMax: 20 },
    { name: "MONSTERFLY", hp: 20, hpMax: 20 },
    { name: "CRAWLER", hp: 30, hpMax: 30 },
  ];
  assert.deepEqual(enemiesView(ram), enemies);
  assert.deepEqual(panelViews()(ram).enemies, enemies);
});

test("out of battle the views carry no enemies", () => {
  assert.equal(panelViews()(new Uint8Array(0x10000)).enemies, undefined);
});
