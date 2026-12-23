// Half the random battles (houserules.ts). The timer rolled when one expires averages twice
// the original, so a walk meets about half as many. Needs the ROM and a saved position.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import { findGames } from "../../library.ts";
import { HALF_RANDOM_BATTLES, NO_RANDOM_BATTLES } from "../houserules.ts";
import { localPath } from "../../shared/localdata.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-3");
const noRom = found ? false : "no Phantasy Star III ROM found";
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const ROOT = resolve(import.meta.dirname, "../../../..");
const statePath = localPath("runtime/dev/ps3_field.state");
const noState = noRom ? noRom : existsSync(statePath) ? false : "no saved position ps3_field";
const load = () => decodeState(new Uint8Array(readFileSync(statePath))) as MachineState;
const sinkL = new Float32Array(4096);
const sinkR = new Float32Array(4096);
const DIRS = ["Left", "Right", "Up", "Down"].map((d) => buttonMask(d));

test("the timer expires about half as often when it is rolled at twice the length, over one walk", { skip: noState }, () => {
  const frames = 20000;
  const masks = new Uint16Array(frames);
  const normal = new Genesis(rom!, { sound: true });
  normal.restore(load());
  assert.equal(normal.applyPatch(NO_RANDOM_BATTLES), "done");
  let rolls = 0;
  let calls = 0;
  let last = normal.ram[0xc03f];
  let idle = 0;
  let dir = 0;
  normal.onExec(0x2f2c, () => {
    calls++;
  });
  for (let f = 0; f < frames; f++) {
    masks[f] = DIRS[dir];
    normal.setButtons(0, masks[f]);
    normal.runFrame();
    normal.sound!.drain(sinkL, sinkR);
    const t = normal.ram[0xc03f];
    if (t !== last) {
      if (t > last) rolls++;
      last = t;
      idle = 0;
    } else if (++idle > 30) {
      dir = (dir + 1) % 4;
      idle = 0;
    }
  }
  const half = new Genesis(rom!, { sound: true });
  half.restore(load());
  assert.equal(half.applyPatch(NO_RANDOM_BATTLES), "done");
  assert.equal(half.applyPatch(HALF_RANDOM_BATTLES), "done");
  let halfRolls = 0;
  let halfCalls = 0;
  let halfLast = half.ram[0xc03f];
  half.onExec(0x2f2c, () => {
    halfCalls++;
  });
  for (let f = 0; f < frames; f++) {
    half.setButtons(0, masks[f]);
    half.runFrame();
    half.sound!.drain(sinkL, sinkR);
    const t = half.ram[0xc03f];
    if (t > halfLast) halfRolls++;
    halfLast = t;
  }
  assert.equal(normal.cpu.halted, false);
  assert.equal(half.cpu.halted, false);
  assert.equal(normal.ram[0xd005] & 2, 0);
  assert.equal(half.ram[0xd005] & 2, 0);
  assert.equal(rolls, 44);
  assert.equal(halfRolls, 25);
  assert.equal(calls, 44);
  assert.equal(halfCalls, 25);
  assert.deepEqual(
    HALF_RANDOM_BATTLES.edits.filter((e) => e.at < 0x68000).map((e) => e.at),
    [0x2f2e, 0x2f32],
  );
});

test("the half rule's new bytes are not read while the machine boots", { skip: noRom }, () => {
  const masks = masksPerFrame(JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-3/scripts/boot.script.json"), "utf8")));
  const run = (on: boolean) => {
    const m = new Genesis(rom!, { sound: true });
    if (on) assert.equal(m.applyPatch(HALF_RANDOM_BATTLES), "done");
    while (m.frame < 120 && m.frame < masks.length) {
      m.setButtons(0, masks[m.frame] ?? 0);
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
    }
    return createHash("sha1").update(m.ram).digest("hex");
  };
  assert.equal(run(true), run(false));
});
