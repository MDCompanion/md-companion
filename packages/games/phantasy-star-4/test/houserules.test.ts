// The Tweaks (houserules.ts). The first test needs nothing; the others need a ROM in the library
// (local/config.json) and the saved test positions (local/runtime/dev), and are skipped without
// them. tools/housecheck.ts runs the long checks.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import { patchFits, patchValid, patchesOverlap } from "../../../machine/src/patch.ts";
import {
  FAST_WALKING,
  HALF_RANDOM_BATTLES,
  NO_RANDOM_BATTLES,
  REWARDS_X15,
  REWARDS_X2,
  REWARDS_X3,
  THIRD_RANDOM_BATTLES,
  houseRules,
  thirdPatchFor,
  twoThirdsPatchFor,
} from "../houserules.ts";
import { game, ROM_SIZE } from "../module.ts";
import { loadRom } from "../tools/sweep.ts";
import { localPath } from "../../shared/localdata.ts";

const rom = loadRom();
const ROOT = resolve(import.meta.dirname, "../../../..");
const statePath = (name: string) => localPath(`runtime/dev/${name}.state`);
const noRom = rom ? false : "no ROM: local/config.json or the ROM it names is absent";
const noState = (name: string) => (noRom ? noRom : existsSync(statePath(name)) ? false : `no saved position ${name} (local/runtime/dev)`);
const load = (name: string) => decodeState(new Uint8Array(readFileSync(statePath(name)))) as MachineState;
const sinkL = new Float32Array(4096);
const sinkR = new Float32Array(4096);
const frame = (m: Genesis, mask: number) => {
  m.setButtons(0, mask);
  m.runFrame();
  m.sound!.drain(sinkL, sinkR);
};
const w = (m: Genesis, at: number) => (m.ram[at] << 8) | m.ram[at + 1];

test("the game module's house rules have well formed patches that can be on together", () => {
  assert.equal(game.houseRules, houseRules);
  assert.deepEqual(
    houseRules.map((r) => r.id),
    ["walking", "encounters", "rewards"],
  );
  for (const r of houseRules) assert.ok(patchValid(r.patch, ROM_SIZE), r.id);
  assert.equal(patchesOverlap(NO_RANDOM_BATTLES, FAST_WALKING), false);
  assert.equal(patchesOverlap(REWARDS_X2, NO_RANDOM_BATTLES), false);
  assert.equal(patchesOverlap(REWARDS_X2, FAST_WALKING), false);
  for (const extra of [HALF_RANDOM_BATTLES, REWARDS_X15, REWARDS_X3]) assert.ok(patchValid(extra, ROM_SIZE), extra.id);
  // Random battles off: two branch bytes change, nothing else. Half: the two immediates, nothing else.
  const e = NO_RANDOM_BATTLES.edits[0];
  assert.deepEqual(
    e.expect.flatMap((b, i) => (b === e.put[i] ? [] : [i])),
    [4, 12],
  );
  const h = HALF_RANDOM_BATTLES.edits[0];
  assert.deepEqual(
    h.expect.flatMap((b, i) => (b === h.put[i] ? [] : [i])),
    [3, 11],
  );
});

test("Two thirds and A third move to the reward code's second home when the usual padding is used", () => {
  const filled = new Uint8Array(ROM_SIZE).fill(0xff);
  const hook = THIRD_RANDOM_BATTLES.edits[0];
  filled.set(hook.expect, hook.at);
  filled.set(THIRD_RANDOM_BATTLES.edits[1].expect, THIRD_RANDOM_BATTLES.edits[1].at);
  const cave = THIRD_RANDOM_BATTLES.edits[2].at;
  filled.fill(0, cave, cave + 0x40);
  for (const patchFor of [twoThirdsPatchFor, thirdPatchFor]) {
    const p = patchFor(filled);
    assert.ok(p && patchFits(filled, p));
    assert.equal(p.edits[2].at, cave - 0x70000);
  }
});

test("on the Working Designs retranslation every Tweak goes to its moved hooks and to its own free space", () => {
  // Made from the description, not the game: the US hook bytes at the retranslation's addresses,
  // every padding the other homes use filled, and free bytes only from $2CB2C4 to $2CC000.
  const rom = new Uint8Array(0x310a14);
  rom.fill(0xff, 0x2cb2c4, 0x2cc000);
  const moved: [number, number][] = [
    [0x477b4, 0x47850],
    [0x578b0, 0x579a4],
    [0x303c, 0x3098],
    [0x30ec, 0x3148],
  ];
  for (const p of [FAST_WALKING, NO_RANDOM_BATTLES, REWARDS_X2])
    for (const e of p.edits) {
      const to = moved.find(([us]) => us === e.at)?.[1];
      if (to !== undefined) rom.set(e.expect, to);
    }
  const hooks = new Set(moved.map(([, to]) => to).concat(0x579ac));
  for (const r of houseRules)
    for (const v of [r, ...(r.more ?? [])]) {
      const p = v.patchFor?.(rom);
      assert.ok(p && patchFits(rom, p), `${r.id}: a patch that fits`);
      for (const e of p.edits)
        assert.ok(hooks.has(e.at) || (e.at >= 0x2cbf00 && e.at + e.put.length <= 0x2cc000), `${r.id} at ${e.at.toString(16)}`);
    }
});

test("every house rule's patch fits the US ROM, and taking them off gives the ROM back byte for byte", { skip: noRom }, () => {
  const m = new Genesis(rom!);
  for (const r of houseRules) {
    assert.ok(patchFits(rom!, r.patch), r.id);
    assert.equal(m.applyPatch(r.patch), "done");
  }
  for (const r of houseRules) assert.equal(m.removePatch(r.patch.id), "done");
  assert.deepEqual(m.rom, rom);
});

test("random encounters off: the dungeon script's buttons meet no random battle, and with the rule off they do", {
  skip: noState("dungeon"),
}, () => {
  const masks = masksPerFrame(
    JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-4/scripts/dungeon.script.json"), "utf8")),
  );
  const firstBattle = (on: boolean): number => {
    const m = new Genesis(rom!, { sound: true });
    m.restore(load("dungeon"));
    if (on) assert.equal(m.applyPatch(NO_RANDOM_BATTLES), "done");
    while (m.frame < 18400) {
      frame(m, masks[m.frame]);
      if (w(m, 0xec20) === 20) return m.frame;
    }
    return -1;
  };
  assert.equal(firstBattle(false), 18006, "the script's battle, on its frame");
  assert.equal(firstBattle(true), -1);
});

test("faster walking: the party walks twice as far in the same frames and stops on the grid", { skip: noState("field") }, () => {
  const walk = (on: boolean) => {
    const m = new Genesis(rom!, { sound: true });
    m.restore(load("field"));
    if (on) assert.equal(m.applyPatch(FAST_WALKING), "done");
    const x0 = w(m, 0xc030);
    for (let i = 0; i < 48; i++) frame(m, buttonMask("Right"));
    for (let i = 0; i < 20; i++) frame(m, 0);
    return { dx: w(m, 0xc030) - x0, rest: w(m, 0xc028) === 0 && w(m, 0xc02a) === 0, follower: w(m, 0xc070) - x0 };
  };
  const plain = walk(false);
  const fast = walk(true);
  assert.ok(plain.dx > 0, "the plain party moved");
  assert.equal(plain.dx % 16, 0);
  assert.equal(fast.dx % 16, 0);
  assert.ok(fast.rest && plain.rest);
  assert.ok(fast.dx >= 2 * plain.dx - 16 && fast.dx <= 2 * plain.dx + 16, `fast ${fast.dx}, plain ${plain.dx}`);
  assert.equal(fast.dx - fast.follower, plain.dx - plain.follower, "the follower keeps its place in the line");
});
