// Battle rewards (houserules.ts) and encounters at half the rate. Needs the ROM and the saved
// positions. The long rate count is tools/housecheck.ts half, not this file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import {
  HALF_RANDOM_BATTLES,
  REWARDS_X15,
  REWARDS_X2,
  REWARDS_X3,
  THIRD_RANDOM_BATTLES,
  TWO_THIRDS_RANDOM_BATTLES,
} from "../houserules.ts";
import { patchFits, patchesOverlap } from "../../../machine/src/patch.ts";
import { FAST_WALKING } from "../houserules.ts";
import { loadRom } from "../tools/sweep.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as word, u32 as long } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const rom = loadRom();
const ROOT = resolve(import.meta.dirname, "../../../..");
const statePath = (name: string) => localPath(`runtime/dev/${name}.state`);
const noRom = rom ? false : "no ROM: local/config.json or the ROM it names is absent";
const noState = (name: string) => (noRom ? noRom : existsSync(statePath(name)) ? false : `no saved position ${name} (local/runtime/dev)`);
const load = (name: string) => decodeState(new Uint8Array(readFileSync(statePath(name)))) as MachineState;
const sinkL = new Float32Array(4096);
const sinkR = new Float32Array(4096);
const play = (m: Genesis, masks: ArrayLike<number>, until: number) => {
  while (m.frame < until) {
    m.setButtons(0, masks[m.frame] ?? 0);
    m.runFrame();
    m.sound!.drain(sinkL, sinkR);
  }
};
/** Digit tiles in the result window, in order from '0'. Measured on this battle's window. */
const DIGIT = 0x7da;
const digits = (ram: Uint8Array, at: number): string => {
  let s = "";
  for (let i = 0; i < 4; i++) {
    const tile = word(ram, at + i * 2) & 0x7ff;
    if (tile < DIGIT || tile > DIGIT + 9) break;
    s += String(tile - DIGIT);
  }
  return s;
};

const EXP = [0xf50a, 0xf58a, 0xf60a];
const MONEY = 0xf438;
/** Experience digits and money digits in the window buffer that is copied to the name table. */
const EXP_TILES = 0x8a8;
const MONEY_TILES = 0x996;

test("two thirds and a third fit beside the reward patches and come off byte for byte", { skip: noRom }, () => {
  for (const rate of [TWO_THIRDS_RANDOM_BATTLES, THIRD_RANDOM_BATTLES]) {
    assert.ok(patchFits(rom!, rate), rate.id);
    assert.equal(patchesOverlap(rate, FAST_WALKING), false, rate.id);
    for (const reward of [REWARDS_X15, REWARDS_X2, REWARDS_X3])
      assert.equal(patchesOverlap(rate, reward), false, `${rate.id} ${reward.id}`);
    const m = new Genesis(rom!);
    assert.equal(m.applyPatch(rate), "done");
    assert.equal(m.applyPatch(REWARDS_X2), "done");
    const saved = m.snapshot();
    assert.equal(m.removePatch(rate.id), "done");
    assert.equal(m.removePatch(REWARDS_X2.id), "done");
    assert.deepEqual(m.rom, rom);
    const again = new Genesis(rom!);
    again.restore(saved);
    assert.deepEqual(again.rom, rom);
    assert.equal(again.applyPatch(rate), "done");
    again.restore(saved);
    assert.equal(again.hasPatch(rate.id), true);
    assert.equal(again.removePatch(rate.id), "done");
  }
});

test("one battle pays Normal times the multiplier, and the window shows the same numbers", { skip: noState("battle_menu") }, () => {
  const masks = masksPerFrame(
    JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-4/scripts/dungeon.script.json"), "utf8")),
  );
  const start = new Uint8Array(load("battle_menu").ram);
  const run = (patch: RomPatch | null) => {
    const m = new Genesis(rom!, { sound: true, render: drawWide });
    m.restore(load("battle_menu"));
    if (patch) assert.equal(m.applyPatch(patch), "done");
    // The battle pays at 19394; from 19427 a level-up message (at x3) covers the window.
    play(m, masks, 19400);
    const exp = EXP.map((at) => long(m.ram, at) - long(start, at));
    const money = long(m.ram, MONEY) - long(start, MONEY);
    const screenExp = digits(m.ram, EXP_TILES);
    const screenMoney = digits(m.ram, MONEY_TILES);
    const onScreen = digits(m.vdp.vram, EXP_TILES + 0xc000) === screenExp && digits(m.vdp.vram, MONEY_TILES + 0xc000) === screenMoney;
    return { exp, money, screenExp, screenMoney, onScreen, halted: m.cpu.halted };
  };
  const normal = run(null);
  assert.equal(normal.halted, false);
  assert.deepEqual(normal.exp, [9, 9, 9]);
  assert.equal(normal.money, 6);
  assert.equal(normal.screenExp, "9");
  assert.equal(normal.screenMoney, "6");
  assert.equal(normal.onScreen, true);
  for (const [patch, times, expText, moneyText] of [
    [REWARDS_X15, 1.5, "13", "9"],
    [REWARDS_X2, 2, "18", "12"],
    [REWARDS_X3, 3, "27", "18"],
  ] as const) {
    const got = run(patch);
    assert.equal(got.halted, false, patch.id);
    assert.deepEqual(
      got.exp,
      normal.exp.map((n) => Math.floor(n * times)),
      patch.id,
    );
    assert.equal(got.money, Math.floor(normal.money * times), patch.id);
    assert.equal(got.screenExp, expText, patch.id);
    assert.equal(got.screenMoney, moneyText, patch.id);
    assert.equal(got.onScreen, true, patch.id);
  }
});

// From map 23, just before the scripted battle: the walk there may meet a random battle at one rate
// and not another (two thirds tests "divides by 48", which the plain "one in 32" need not pass).
test("a battle the story sets up still starts at the same frame with encounters at half", { skip: noState("before_battle_2") }, () => {
  const masks = masksPerFrame(JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-4/scripts/field.script.json"), "utf8")));
  const first = (patch: RomPatch | null) => {
    const m = new Genesis(rom!, { sound: true });
    m.restore(load("before_battle_2"));
    if (patch) assert.equal(m.applyPatch(patch), "done");
    while (m.frame < masks.length) {
      m.setButtons(0, masks[m.frame] ?? 0);
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
      if (word(m.ram, 0xef00) === 20) return { frame: m.frame, map: word(m.ram, 0xec28), routine: word(m.ram, 0xec20) };
    }
    return { frame: -1, map: -1, routine: -1 };
  };
  const plain = first(null);
  assert.ok(plain.frame > 0);
  assert.notEqual(plain.routine, 20);
  for (const patch of [HALF_RANDOM_BATTLES, TWO_THIRDS_RANDOM_BATTLES, THIRD_RANDOM_BATTLES]) {
    const got = first(patch);
    assert.equal(got.frame, plain.frame, patch.id);
    assert.equal(got.map, plain.map, patch.id);
    assert.equal(got.routine, plain.routine, patch.id);
  }
});

test("a reward change during play applies without a restart, and still applies after a saved state and a rewind", {
  skip: noState("battle_menu"),
}, () => {
  const masks = masksPerFrame(
    JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-4/scripts/dungeon.script.json"), "utf8")),
  );
  const start = load("battle_menu");
  const expOf = (m: Genesis) => long(m.ram, EXP[0]) - long(new Uint8Array(start.ram), EXP[0]);
  const m = new Genesis(rom!, { sound: true });
  m.restore(start);
  play(m, masks, 19390);
  assert.equal(expOf(m), 0, "the battle has not paid yet");
  assert.equal(m.applyPatch(REWARDS_X2), "done");
  play(m, masks, 19490);
  assert.equal(expOf(m), 18, "changing it during the battle pays the new amount");
  const saved = m.snapshot();
  const again = new Genesis(rom!, { sound: true });
  again.restore(saved);
  assert.equal(again.applyPatch(REWARDS_X2), "done", "a loaded state takes the patch the setting names");
  assert.equal(expOf(again), 18);
  again.restore(start);
  play(again, masks, 19490);
  assert.equal(expOf(again), 18, "rewinding to before the payment keeps the patch");
  assert.equal(again.removePatch(REWARDS_X2.id), "done");
  again.restore(start);
  play(again, masks, 19490);
  assert.equal(expOf(again), 9, "taking the patch off pays the original amount");
});

test("two thirds and a third: the same walks meet their battles later than the plain game, and every walk meets one", {
  skip: noState("after_battle"),
}, () => {
  const dirs = ["Up", "Down", "Left", "Right"].map((d) => buttonMask(d));
  // Frames from the position to the first random battle (routine 20), on walks of held directions chosen by a fixed sequence.
  const walk = (patch: RomPatch | null, trial: number): number => {
    const m = new Genesis(rom!, { sound: true });
    m.restore(load("after_battle"));
    if (patch) assert.equal(m.applyPatch(patch), "done");
    const f0 = m.frame;
    let seed = 0x1234567 + trial * 7919;
    let dir = 0;
    let until = 0;
    while (m.frame - f0 < 9000) {
      if (m.frame >= until) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        dir = dirs[(seed >>> 16) & 3];
        until = m.frame + 8 + ((seed >>> 8) % 33);
      }
      m.setButtons(0, dir);
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
      if (word(m.ram, 0xec20) === 20) return m.frame - f0;
    }
    return -1;
  };
  const total = (patch: RomPatch | null) =>
    [5, 6, 7].map((t) => walk(patch, t)).reduce((sum, f) => (assert.ok(f >= 0, "a battle"), sum + f), 0);
  const plain = total(null);
  const twoThirds = total(TWO_THIRDS_RANDOM_BATTLES);
  const third = total(THIRD_RANDOM_BATTLES);
  assert.ok(plain < twoThirds && twoThirds < third, `${plain} ${twoThirds} ${third}`);
});
