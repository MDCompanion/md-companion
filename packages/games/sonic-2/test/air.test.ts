import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { actView } from "../status.ts";

test("air is for the first player during a live one-player act", () => {
  const ram = new Uint8Array(65536);
  ram[0xf600] = 0x0c;
  ram[0xb000] = 1;
  ram[0xb024] = 2;
  ram[0xfe1e] = 1;
  ram[0xb062] = 0x40;
  ram[0xb068] = 3;
  assert.equal(actView(ram)?.air, null, "only Tails is underwater");
  ram[0xb022] = 0x40;
  ram[0xb028] = 0;
  assert.equal(actView(ram)?.air, 0);
  ram[0xb028] = 30;
  assert.equal(actView(ram)?.air, 30, "full air while underwater is valid");
  ram[0xb01c] = 0x17;
  assert.equal(actView(ram)?.air, null, "drowning reloads the raw count");
  ram[0xb01c] = 0;
  ram[0xb024] = 6;
  assert.equal(actView(ram)?.air, null, "player dead");
  ram[0xb024] = 2;
  ram[0xfe1e] = 0;
  assert.equal(actView(ram)?.air, null, "tally");
  ram[0xfe1e] = 1;
  ram[0xffd9] = 1;
  assert.equal(actView(ram), null, "two-player");
  ram[0xffd9] = 0;
  ram[0xf600] = 0x10;
  assert.equal(actView(ram), null, "special stage");
});

const romFile = findGames().find((g) => g.known.game.id === "sonic-2" && g.identity.support === "supported")?.path;
const ruin = localPath("states/sonic-2/ruin-1.state");
const plant = localPath("states/sonic-2/plant-2.state");
test("Aquatic Ruin air falls while submerged and is restored by surfacing", {
  skip: !romFile || !existsSync(ruin) || !existsSync(plant),
  timeout: 120000,
}, () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { sound: true });
  function load(path: string) {
    m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
  }
  function frames(count: number, button = "") {
    m.setButtons(0, buttonMask(button));
    for (let i = 0; i < count; i++) m.runFrame();
  }

  load(plant);
  assert.equal(actView(m.ram)?.air, null);
  load(ruin);
  assert.equal(actView(m.ram)?.air, null);
  // Aquatic Ruin Act 1's lower path runs into water. Follow it right without jumping.
  // https://soniczone0.com/games/sonic2/aquaticruin/
  frames(245, "Right");
  assert.equal(actView(m.ram)?.air, 29);
  frames(61);
  assert.equal(actView(m.ram)?.air, 28);
  frames(1020);
  assert.equal(actView(m.ram)?.air, 11);
  frames(60);
  assert.equal(actView(m.ram)?.air, 10);
  assert.equal(m.ram[0xb068], 30);
  const beforeJump = m.snapshot();

  frames(3, "C");
  assert.equal(m.ram[0xb022] & 0x40, 0);
  assert.equal(m.ram[0xb028], 30);
  assert.equal(actView(m.ram)?.air, null);

  m.restore(beforeJump);
  frames(600);
  assert.equal(actView(m.ram)?.air, 0);
  frames(60);
  assert.equal(m.ram[0xb01c], 0x17);
  assert.equal(m.ram[0xb028], 30);
  assert.equal(actView(m.ram)?.air, null);
});
