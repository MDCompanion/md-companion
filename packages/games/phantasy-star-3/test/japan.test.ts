// The Japanese build is a known alternate, so the verified-copy boot sweep misses it.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { faults, runFrom, tweakValues } from "../../../../tools/dev/tweakcheck.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { localPath } from "../../shared/localdata.ts";
import { houseRules } from "../houserules.ts";
import { FACTS, game } from "../module.ts";

const copy = findGames()
  .find((g) => g.known.game === game)
  ?.copies?.find((c) => c.extras && c.identity.version === "Japan" && c.identity.size === FACTS.romSize && c.identity.checksumValid);
const rom = copy && new Uint8Array(readFileSync(copy.path));
const skip = rom ? false : "no Japanese Phantasy Star III cartridge";
const machine = () => new Genesis(rom!, { version: versionRegister("japan"), battery: true });

function patchFor(rule: string, value: string) {
  const option = houseRules.find((r) => r.id === rule)!;
  return tweakValues(option, rom!).find((v) => v.value === value)!.patch;
}

test("Japan boots with each battle patch and refuses a changed hook or occupied free space", { skip }, () => {
  const plain = runFrom(game, rom!, null);
  assert.ok(typeof plain !== "string");
  for (const [rule, value] of [
    ["encounters", "two-thirds"],
    ["encounters", "third"],
    ["rewards", "x1.5"],
    ["rewards", "on"],
    ["rewards", "x3"],
  ]) {
    const patch = patchFor(rule, value);
    const boot = runFrom(game, rom!, patch);
    assert.ok(typeof boot !== "string", patch.id);
    assert.deepEqual(faults(plain, boot), [], patch.id);
    const m = machine();
    assert.equal(m.applyPatch(patch), "done");
    assert.equal(game.identify(m.rom).checksumValid, true);
    assert.equal(m.removePatch(patch.id), "done");
    assert.deepEqual(m.rom, rom);
    for (const edit of patch.edits) {
      const changed = rom!.slice();
      changed[edit.at] ^= 1;
      const row = houseRules.find((r) => r.id === rule)!;
      const choice = value === "on" ? row : row.more!.find((v) => v.value === value)!;
      assert.equal(choice.patchFor!(changed), null, patch.id);
    }
  }
});

function press(m: Genesis, button: string, frames: number, held = 2) {
  const mask = button ? buttonMask(button) : 0;
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, i < held ? mask : 0);
    m.runFrame();
  }
}

// Recreate the position when only the cartridge is available. Follow the recorded
// opening through the cell and the south gate, then Run and equip as in the route.
function beforeBattle(): MachineState {
  const path = localPath("states/phantasy-star-3/japan-before-battle.state");
  return existsSync(path) ? (decodeState(readFileSync(path)) as MachineState) : replayOpening();
}

function replayOpening(): MachineState {
  const m = machine();
  const field = masksPerFrame(JSON.parse(readFileSync(new URL("../scripts/field.script.json", import.meta.url), "utf8")));
  const replay = (from: number, to: number) => {
    for (const mask of field.subarray(from, to)) {
      m.setButtons(0, mask);
      m.runFrame();
    }
  };
  replay(0, 604);
  press(m, "", 196);
  for (let i = 0; i < 5; i++) press(m, "C", 120);
  press(m, "", 4841 - m.frame);
  replay(4695, 17999);
  for (const [button, frames] of [
    ["Left", 60],
    ["Right", 120],
    ["Left", 120],
    ["Right", 60],
  ] as const)
    press(m, button, frames, frames);
  press(m, "", 170);
  press(m, "Down", 12);
  press(m, "Right", 12);
  for (let i = 0; i < 3; i++) press(m, "C", 47);
  press(m, "", 240);
  for (const button of ["C", "Down", "Down", "Down", "C", "C", "Down", "Down", "C", "C", "B", "B", "B"])
    press(m, button, button === "C" ? 100 : 45);
  press(m, "", 150);
  for (let i = 0; i < 42; i++) press(m, i % 2 ? "Right" : "Left", 12);
  press(m, "", 2);
  return m.snapshot();
}

let position: MachineState;
for (const [label, rate, reward, wait, payout] of [
  ["Normal", "", "", 51, 2],
  ["Two thirds", "two-thirds", "", 76, 2],
  ["A third", "third", "", 153, 2],
  ["x1.5", "", "x1.5", 51, 3],
  ["x2", "", "on", 51, 4],
  ["x3", "", "x3", 51, 6],
  ["Two thirds and x1.5", "two-thirds", "x1.5", 76, 3],
  ["A third and x3", "third", "x3", 153, 6],
] as const) {
  test(`Japan, saved field position: ${label}`, { skip }, () => {
    const m = machine();
    position ??= beforeBattle();
    m.restore(position);
    const r = m.ram;
    assert.equal(u16(r, 0xc0dc), 8, "knife equipped");
    assert.equal(r[0xc03f], 1);
    if (rate) assert.equal(m.applyPatch(patchFor("encounters", rate)), "done");
    if (reward) assert.equal(m.applyPatch(patchFor("rewards", reward)), "done");
    const coins = u32(r, 0xc040);
    const xp = u16(r, 0xc0bc);
    press(m, "Right", 12);
    press(m, "", 160);
    assert.equal(u16(r, 0xd022), 562);
    assert.equal(r[0xc03f], wait, "next encounter timer");
    // Fight at the command cross, C to advance battle messages.
    for (let i = 0; i < 3000 && u16(r, 0xd022) === 562; i++) {
      const down = u16(r, 0xd284) === 0x24 && r[0xd28c] === 0;
      press(m, down ? "Down" : m.frame % 30 < 3 ? "C" : "", 1);
    }
    assert.equal(u16(r, 0xd022), 0);
    assert.ok(u16(r, 0xc0b2) > 0);
    assert.equal(u32(r, 0xc040) - coins, payout);
    assert.equal(u16(r, 0xc0bc) - xp, payout);
    if (!reward) {
      press(m, "", 150);
      // Count the taps to the reroll itself. The scene changes a few frames later.
      let steps = 0;
      while (steps < 200 && u16(r, 0xd284) >= 0xff00) {
        press(m, steps % 2 ? "Right" : "Left", 12);
        steps++;
      }
      assert.equal(steps, wait, "steps to the next encounter");
      press(m, "", 60);
      assert.equal(u16(r, 0xd022), 562);
    }
  });
}
