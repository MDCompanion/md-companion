import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, writePatch } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { FULL_FOOD_EU, FULL_FOOD_US, HOUSE_RULES, NINE_LIVES_EU, NINE_LIVES_US, SLOW_TIMER_EU, SLOW_TIMER_US } from "../houserules.ts";
import { EU_DELTA, US_DELTA } from "../wideview.ts";

function word(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

function enterStage1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  const hA = () => {
    const b = (machine.vdp.reg[13] & 0x3f) << 10;
    return ((machine.vdp.vram[b] << 8) | machine.vdp.vram[b + 1]) & 0x3ff;
  };
  for (let k = 0; k < 20; k++) {
    run(4, "Start");
    run(120);
    const h0 = hA();
    run(20);
    const hStill = hA();
    run(30, "Right");
    const h1 = hA();
    const dR = (hStill - h1) & 0x3ff;
    if (h0 === hStill && dR > 5 && dR < 300) return;
  }
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "asterix-and-the-great-rescue");
  assert.equal(game.title, "Asterix and the Great Rescue");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [NINE_LIVES_US, NINE_LIVES_EU, SLOW_TIMER_US, SLOW_TIMER_EU, FULL_FOOD_US, FULL_FOOD_EU]) {
    assert.equal(patchValid(p, 0x200000), true);
  }
});

test("Tweaks refuse a blank or unrelated ROM", () => {
  const blank = new Uint8Array(0x200000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
    assert.equal(rule.patchFor?.(blank), null);
  }
});

test("verified ROMs: Tweaks fit and take effect in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Asterix and the Great Rescue ROM found");
    return;
  }

  for (const copy of found) {
    const base = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const isEu = copy.identity.version === "Europe (dump)";
    const version = isEu ? 0xe0 : 0xa0;
    const delta = isEu ? EU_DELTA : US_DELTA;
    const fps = isEu ? 50 : 60;

    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor?.(base) ?? null;
      assert.ok(p, `${copy.identity.version}: ${rule.id} fits`);
      assert.equal(patchFits(base, p), true);
    }

    // Plain game: starts with 3 lives, stage timer drops by 2 seconds in 2*fps frames
    const plain = new Genesis(new Uint8Array(base), { sound: true, version });
    enterStage1(plain);
    assert.equal(word(plain.ram, 0xaac6), 3, `${copy.identity.version}: plain starts with 3 lives`);
    const timerAddr = 0xabae + delta;
    const t0Plain = word(plain.ram, timerAddr);
    for (let i = 0; i < fps * 2; i++) plain.runFrame();
    const t1Plain = word(plain.ram, timerAddr);
    assert.equal(t0Plain - t1Plain, 2, `${copy.identity.version}: plain timer drops 2s in 2s`);

    // Patched game (all three Tweaks on): starts with 9 lives, timer drops by 1 second in 2*fps frames
    const patched = new Uint8Array(base);
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor!(patched)!;
      writePatch(patched, p, true);
    }
    const tweaked = new Genesis(patched, { sound: true, version });
    enterStage1(tweaked);
    assert.equal(word(tweaked.ram, 0xaac6), 9, `${copy.identity.version}: tweaked starts with 9 lives`);
    const t0Tweak = word(tweaked.ram, timerAddr);
    for (let i = 0; i < fps * 2; i++) tweaked.runFrame();
    const t1Tweak = word(tweaked.ram, timerAddr);
    assert.equal(t0Tweak - t1Tweak, 1, `${copy.identity.version}: half-speed timer drops 1s in 2s`);
  }
});
