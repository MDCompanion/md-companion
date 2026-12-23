// Half the random battles, and battle rewards at x1.5, x2 and x3 (houserules.ts).
// Needs the ROM and the saved positions. The long walks of the other rules stay in houserules.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import { patchFits, patchesOverlap } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import {
  HALF_RANDOM_BATTLES,
  NO_RANDOM_BATTLES,
  REWARDS_X15,
  REWARDS_X2,
  REWARDS_X3,
  THIRD_RANDOM_BATTLES,
  TWO_THIRDS_RANDOM_BATTLES,
} from "../houserules.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as word, u32 as long } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const noRom = found ? false : "no Phantasy Star II ROM found";
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const ROOT = resolve(import.meta.dirname, "../../../..");
const statePath = (name: string) => localPath(`runtime/dev/${name}.state`);
const noState = (name: string) => (noRom ? noRom : existsSync(statePath(name)) ? false : `no saved position ${name}`);
const load = (name: string) => decodeState(new Uint8Array(readFileSync(statePath(name)))) as MachineState;
const sinkL = new Float32Array(4096);
const sinkR = new Float32Array(4096);
/** Digit tiles in the window, in order from 0. Measured on this battle's window. */
const DIGIT = 0x597;
const shown = (vram: Uint8Array): string => {
  let s = "";
  let started = false;
  for (let i = 0; i < 32; i++) {
    const d = (word(vram, 0xc980 + i * 2) & 0x7ff) - DIGIT;
    if (d >= 0 && d <= 9) {
      s += String(d);
      started = true;
    } else if (started) break;
  }
  return s;
};
const DIRS = ["Left", "Right", "Up", "Down"].map((d) => buttonMask(d));
const dirAt = (frame: number) => DIRS[Math.floor(frame / 24) % 4];

const EXP = [0xc00c, 0xc04c];
const MONEY = 0xc620;

test("one battle pays Normal times the multiplier, and the window shows the same numbers", { skip: noState("ps2_battle") }, () => {
  const masks = masksPerFrame(JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-2/scripts/field.script.json"), "utf8")));
  const start = new Uint8Array(load("ps2_battle").ram);
  const run = (patch: RomPatch | null) => {
    const m = new Genesis(rom!, { sound: true, render: drawWide });
    m.restore(load("ps2_battle"));
    if (patch) assert.equal(m.applyPatch(patch), "done");
    let expText = "";
    let moneyText = "";
    while (m.frame < 9930) {
      m.setButtons(0, masks[m.frame] ?? 0);
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
      if (m.frame === 9800) expText = shown(m.vdp.vram);
      if (m.frame === 9880) moneyText = shown(m.vdp.vram);
    }
    return {
      exp: EXP.map((at) => long(m.ram, at) - long(start, at)),
      money: long(m.ram, MONEY) - long(start, MONEY),
      expText,
      moneyText,
      halted: m.cpu.halted,
    };
  };
  const normal = run(null);
  assert.equal(normal.halted, false);
  assert.deepEqual(normal.exp, [4, 4]);
  assert.equal(normal.money, 10);
  assert.equal(normal.expText, "4");
  assert.equal(normal.moneyText, "10");
  for (const [patch, times, expText, moneyText] of [
    [REWARDS_X15, 1.5, "6", "15"],
    [REWARDS_X2, 2, "8", "20"],
    [REWARDS_X3, 3, "12", "30"],
  ] as const) {
    const got = run(patch);
    assert.equal(got.halted, false, patch.id);
    assert.deepEqual(
      got.exp,
      normal.exp.map((n) => Math.floor(n * times)),
      patch.id,
    );
    assert.equal(got.money, Math.floor(normal.money * times), patch.id);
    assert.equal(got.expText, expText, patch.id);
    assert.equal(got.moneyText, moneyText, patch.id);
  }
});

test("a reward change during play applies without a restart, and still applies after a saved state and a rewind", {
  skip: noState("ps2_battle"),
}, () => {
  const masks = masksPerFrame(JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-2/scripts/field.script.json"), "utf8")));
  const start = load("ps2_battle");
  const expOf = (m: Genesis) => long(m.ram, EXP[0]) - long(new Uint8Array(start.ram), EXP[0]);
  const play = (m: Genesis, until: number) => {
    while (m.frame < until) {
      m.setButtons(0, masks[m.frame] ?? 0);
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
    }
  };
  const m = new Genesis(rom!, { sound: true });
  m.restore(start);
  play(m, 9600);
  assert.equal(expOf(m), 0, "the battle has not paid yet");
  assert.equal(m.applyPatch(REWARDS_X2), "done");
  play(m, 9930);
  assert.equal(expOf(m), 8, "changing it during the battle pays the new amount");
  const saved = m.snapshot();
  const again = new Genesis(rom!, { sound: true });
  again.restore(saved);
  assert.equal(again.applyPatch(REWARDS_X2), "done", "a loaded state takes the patch the setting names");
  assert.equal(expOf(again), 8);
  again.restore(start);
  play(again, 9930);
  assert.equal(expOf(again), 8, "rewinding to before the payment keeps the patch");
  assert.equal(again.removePatch(REWARDS_X2.id), "done");
  again.restore(start);
  play(again, 9930);
  assert.equal(expOf(again), 4, "taking the patch off pays the original amount");
});

test("two thirds and a third fit beside the reward patches and come off byte for byte", { skip: noRom }, () => {
  for (const rate of [TWO_THIRDS_RANDOM_BATTLES, THIRD_RANDOM_BATTLES]) {
    assert.ok(patchFits(rom!, rate), rate.id);
    let delta = 0;
    for (const one of rate.edits) {
      for (let i = 0; i < one.expect.length; i += 2)
        delta = (delta + (((one.put[i] << 8) | one.put[i + 1]) - ((one.expect[i] << 8) | one.expect[i + 1]))) & 0xffff;
    }
    assert.equal(delta, 0, `${rate.id} word sum`);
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
    assert.deepEqual(again.rom, rom, "a saved state does not carry the patch");
    assert.equal(again.applyPatch(rate), "done", "the patch still applies after the state is loaded");
    again.restore(saved);
    assert.equal(again.removePatch(rate.id), "done");
  }
});

test("the encounter check passes about half as often when the threshold is halved, over one walk", { skip: noState("ps2_field") }, () => {
  const walk = (half: boolean) => {
    const m = new Genesis(rom!, { sound: true });
    m.restore(load("ps2_field"));
    assert.equal(m.applyPatch(NO_RANDOM_BATTLES), "done");
    if (half) assert.equal(m.applyPatch(HALF_RANDOM_BATTLES), "done");
    let prev = -1;
    let shadowN = 0;
    let shadowH = 0;
    let shadowT = 0;
    let shadowA = 0;
    let normal = 0;
    let halved = 0;
    let twoThirds = 0;
    let oneThird = 0;
    let sample = -1;
    let twoSample = -1;
    let twoHit = -1;
    m.onExec(0x117dc, (mm) => {
      const d0 = mm.cpu.r[0] & 0xff;
      const counter = word(mm.ram, 0xcb0c);
      if (prev < 0 || counter < prev) {
        shadowN = counter;
        shadowH = counter;
        shadowT = counter;
        shadowA = counter;
      } else {
        const step = counter - prev;
        shadowN += step;
        shadowH += step;
        shadowT += step;
        shadowA += step;
      }
      prev = counter;
      const normalPass = d0 < shadowN >>> 3;
      const halfPass = d0 < shadowH >>> 4;
      const twoPass = d0 < Math.floor(((shadowT >>> 3) * 2) / 3);
      const thirdPass = d0 < Math.floor((shadowA >>> 3) / 3);
      if (sample < 0 && normalPass && !halfPass) sample = mm.frame;
      if (twoSample < 0 && normalPass && !twoPass) twoSample = mm.frame;
      if (twoHit < 0 && twoPass) twoHit = mm.frame;
      if (normalPass) {
        normal++;
        shadowN = 0;
      }
      if (halfPass) {
        halved++;
        shadowH = 0;
      }
      if (twoPass) {
        twoThirds++;
        shadowT = 0;
      }
      if (thirdPass) {
        oneThird++;
        shadowA = 0;
      }
    });
    const frames = 20000;
    for (let f = 0; f < frames; f++) {
      m.setButtons(0, dirAt(f));
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
    }
    return { normal, halved, twoThirds, oneThird, frames, sample, twoSample, twoHit, halted: m.cpu.halted };
  };
  const once = walk(false);
  assert.equal(once.halted, false);
  assert.equal(once.frames, 20000);
  assert.equal(once.normal, 27);
  assert.equal(once.halved, 12);
  assert.equal(once.twoThirds, 18);
  assert.equal(once.oneThird, 10);
  assert.ok(once.sample > 0);
  assert.deepEqual(
    HALF_RANDOM_BATTLES.edits.filter((e) => e.at < 0xbf000).map((e) => e.at),
    [0x117da],
  );
  const again = walk(true);
  assert.equal(again.normal, once.normal);
  assert.equal(again.halved, once.halved);
  const origin = load("ps2_field").frame;
  const replay = (patch: RomPatch | null, until: number) => {
    const m = new Genesis(rom!, { sound: true });
    m.restore(load("ps2_field"));
    if (patch) assert.equal(m.applyPatch(patch), "done");
    while (m.frame <= until) {
      m.setButtons(0, dirAt(m.frame - origin));
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
    }
    return m.ram[0xf600];
  };
  assert.equal(replay(null, once.sample), 0x14, "the draw only Normal accepts starts a battle");
  assert.notEqual(replay(HALF_RANDOM_BATTLES, once.sample), 0x14, "the same draw at half does not");
  assert.equal(replay(null, once.twoSample), 0x14, "a draw Two thirds rejects starts a battle with no patch");
  assert.notEqual(replay(TWO_THIRDS_RANDOM_BATTLES, once.twoSample), 0x14, "that draw at two thirds does not");
  assert.equal(replay(TWO_THIRDS_RANDOM_BATTLES, once.twoHit), 0x14, "a draw Two thirds accepts starts a battle");
});

test("the new bytes are not read while the machine boots", { skip: noRom }, () => {
  const masks = masksPerFrame(JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-2/scripts/boot.script.json"), "utf8")));
  const run = (patch: RomPatch | null) => {
    const m = new Genesis(rom!, { sound: true });
    if (patch) assert.equal(m.applyPatch(patch), "done");
    while (m.frame < 120 && m.frame < masks.length) {
      m.setButtons(0, masks[m.frame] ?? 0);
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
    }
    return createHash("sha1").update(m.ram).digest("hex");
  };
  const plain = run(null);
  assert.equal(run(HALF_RANDOM_BATTLES), plain);
  assert.equal(run(TWO_THIRDS_RANDOM_BATTLES), plain);
  assert.equal(run(THIRD_RANDOM_BATTLES), plain);
  assert.equal(run(REWARDS_X2), plain);
});
