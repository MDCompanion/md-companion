// The enemies in battle, decoded from the saved first random battle. Needs the ROM (names and
// full hit points) and the saved battle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { partyView } from "../panels.ts";
import { openCompanion } from "../companion/pagepanels.ts";

for (const position of ["battle-first-random", "battle-knife-held", "open-field-near-start"]) {
  const file = localPath(`states/phantasy-star-3/${position}.state`);
  test(`Rhys shows zero TP despite stored points at ${position}`, { skip: !existsSync(file) }, () => {
    const { ram } = decodeState(new Uint8Array(readFileSync(file))) as MachineState;
    const [rhys] = partyView(ram);
    const record = new DataView(ram.buffer, ram.byteOffset + 0xc080);
    assert.deepEqual([record.getUint8(0x3e), record.getUint16(0x30), record.getUint16(0x34)], [1, 8, 8]);
    assert.deepEqual([rhys.tp, rhys.tpMax], [0, 0]);
  });
}

const found = findGames().find((g) => g.known.game.id === "phantasy-star-3");
const STATE = localPath("states/phantasy-star-3/battle-first-random.state");
const skip = !found
  ? "no Phantasy Star III ROM found"
  : !existsSync(STATE)
    ? "needs states/phantasy-star-3/battle-first-random.state"
    : false;

test("the first random battle shows its two enemies with names and hit points", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const ram = (decodeState(new Uint8Array(readFileSync(STATE))) as MachineState).ram;
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  assert.deepEqual(logic.observe(ram).enemies, [
    { name: "Chirper", hp: 10, hpMax: 10 },
    { name: "Chirper", hp: 10, hpMax: 10 },
  ]);
  assert.equal(logic.observe(new Uint8Array(0x10000)).enemies, undefined, "out of battle: no enemies");
});
