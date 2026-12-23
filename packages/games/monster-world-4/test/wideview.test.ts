import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { patchFits, writePatch } from "../../../machine/src/patch.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { FASTER_WALKING, FIVE_DROPS, GOLD_PAIRS, GOLD_TABLE, HOUSE_RULES, MORE_GOLD } from "../houserules.ts";
import { game } from "../module.ts";
import { HUD_LINES, type MonsterWorld4WideView, planeMismatches } from "../wideview.ts";

const dir = join(MAIN, "genesis-roms", "Monster World IV");
const copies = existsSync(dir)
  ? readdirSync(dir)
      .filter((name) => /\.(gen|md|bin)$/i.test(name))
      .map((name) => {
        const rom = new Uint8Array(readFileSync(join(dir, name)));
        const identity = game.identify(rom);
        return { rom, identity, version: identity.version };
      })
  : [];

const mini = "Official English (Genesis Mini)";
const findCopy = (version: string) => copies.find((c) => c.version === version);

function restoreWide(rom: Uint8Array, file: string): { m: Genesis; wv: MonsterWorld4WideView } {
  const m = new Genesis(rom, { sound: false, render: drawWide, version: versionRegister(game.region?.(rom)) });
  m.restore(decodeState(new Uint8Array(readFileSync(file))) as MachineState);
  const wv = game.wideView!(m) as MonsterWorld4WideView;
  wv.viewWidth = 400;
  wv.viewHeight = 224;
  return { m, wv };
}

function stepWide(m: Genesis, wv: MonsterWorld4WideView, buttons: number, frames: number) {
  m.setButtons(0, buttons);
  let wide = 0;
  for (let i = 0; i < frames; i++) {
    wv.beforeFrame();
    m.runFrame();
    if (wv.scene === "level") wide++;
  }
  return wide;
}

test("wide view and three comfort Tweaks are wired and refuse a blank ROM", () => {
  assert.equal(typeof game.wideView, "function");
  assert.deepEqual(
    game.houseRules?.map((r) => r.id),
    ["walking", "gold", "drops"],
  );
  const blank = new Uint8Array(0x200000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
  }
});

test("every Tweak fits all recognised local Monster World IV builds", { skip: !copies.length }, () => {
  const seen = new Set<string>();
  for (const { rom, identity } of copies) {
    if (seen.has(identity.sha1)) continue;
    seen.add(identity.sha1);
    for (const rule of HOUSE_RULES) {
      assert.equal(patchFits(rom, rule.patch), true, `${rule.id} should fit ${identity.version}`);
    }
  }
  assert.ok(seen.size >= 1);
});

for (const [stateName, version] of [
  ["village-mini", mini],
  ["village-japan", "Japan"],
  ["village-fan", "Fan English 1.02"],
]) {
  const file = localPath(`states/monster-world-4/${stateName}.state`);
  const copy = findCopy(version);
  test(`${version}: wide view grows in village, stays steady walking, drops on door fade and widens in Asha’s house`, {
    skip: !copy || !existsSync(file),
  }, () => {
    const { m, wv } = restoreWide(copy!.rom, file);
    stepWide(m, wv, 0, 35);
    assert.equal(wv.scene, "level");
    assert.equal(m.renderer!.outWidth, 400);
    assert.equal(m.renderer!.outHeight, 224);
    assert.equal(wv.topPanel, HUD_LINES);
    assert.equal(wv.topPanelInMiddle, false);
    assert.equal(planeMismatches(m, 0, 1), 0);
    assert.equal(planeMismatches(m, 1, 1), 0);
    // The panels float: sky in the top-right corner, but the Life Drop's black outline inside its panel stays.
    const px = m.renderer!.pixels;
    const outline = px[8 * 400 + 293];
    assert.equal(outline & 0xffffff, 0);
    assert.notEqual(px[399], outline);
    // Above the far layer's top, under the bar's lines: plain sky, not its cloud row repeated.
    for (let y = 0; y < HUD_LINES; y += 4) for (let x = 140; x < 270; x++) assert.equal(px[y * 400 + x], px[200], `sky pixel ${x},${y}`);
    // Walking right across Estafan Village stays wide on every frame.
    const wide = stepWide(m, wv, 8, 172);
    assert.equal(wide, 172);
    // Entering Asha's house drops during the door fade and widens again inside.
    stepWide(m, wv, 0, 12);
    stepWide(m, wv, 1, 8);
    const inHouse = stepWide(m, wv, 0, 200);
    assert.ok(inHouse > 0 && inHouse < 200, `expected door fade then wide house, got ${inHouse}/200`);
    assert.equal(wv.scene, "level");
    assert.equal(planeMismatches(m, 0, 1), 0);
    assert.equal(planeMismatches(m, 1, 1), 0);
  });
}

const official = findCopy(mini);
const villageFile = localPath("states/monster-world-4/village-mini.state");
const grandmotherFile = localPath("states/monster-world-4/grandmother.state");
const menuFile = localPath("states/monster-world-4/crystal-menu.state");

test("status bars in the middle, dialogue strip under corners, and console size on menu and title demo", {
  skip: !official || !existsSync(villageFile) || !existsSync(grandmotherFile) || !existsSync(menuFile),
}, () => {
  const rom = official!.rom;
  // Status bars: In the middle keeps the HUD centred.
  {
    const { m, wv } = restoreWide(rom, villageFile);
    wv.panelsAtEdges = false;
    stepWide(m, wv, 0, 35);
    assert.equal(wv.scene, "level");
    assert.equal(wv.topPanelInMiddle, true);
    assert.equal(wv.topPanel, HUD_LINES);
  }
  // Dialogue box opens below the top bar while keeping the bar in the corners.
  {
    const { m, wv } = restoreWide(rom, grandmotherFile);
    stepWide(m, wv, 4, 104);
    stepWide(m, wv, 0, 12);
    stepWide(m, wv, 2, 8);
    stepWide(m, wv, 0, 180);
    stepWide(m, wv, 4, 136);
    stepWide(m, wv, 0, 16);
    stepWide(m, wv, 1, 6);
    stepWide(m, wv, 0, 80);
    stepWide(m, wv, 32, 5);
    stepWide(m, wv, 0, 65);
    stepWide(m, wv, 32, 5);
    stepWide(m, wv, 0, 60);
    assert.equal(wv.scene, "level");
    assert.equal(wv.topPanel, HUD_LINES);
    assert.ok(wv.topPanelBelow > 0, `expected dialogue strip below top bar, got ${wv.topPanelBelow}`);
  }
  // Full-screen item menu stays at the console picture.
  {
    const { m, wv } = restoreWide(rom, menuFile);
    stepWide(m, wv, 0, 40);
    assert.equal(wv.scene, "console");
    assert.equal(m.renderer!.outWidth, 256);
  }
  // Title and attract demo never widen.
  {
    const m = new Genesis(rom, { sound: false, render: drawWide, version: versionRegister(game.region?.(rom)) });
    const wv = game.wideView!(m) as MonsterWorld4WideView;
    wv.viewWidth = 400;
    wv.viewHeight = 224;
    assert.equal(stepWide(m, wv, 0, 1100), 0);
  }
});

test("Walking speed Tweak raises Asha's horizontal speed by a quarter in both directions", {
  skip: !official || !existsSync(villageFile),
}, () => {
  const plainRom = official!.rom;
  const fastRom = new Uint8Array(plainRom);
  assert.equal(patchFits(fastRom, FASTER_WALKING), true);
  writePatch(fastRom, FASTER_WALKING, true);

  const walk = (rom: Uint8Array, buttons: number) => {
    const m = new Genesis(rom, { sound: false, version: versionRegister(game.region?.(rom)) });
    m.restore(decodeState(new Uint8Array(readFileSync(villageFile))) as MachineState);
    const x0 = u16(m.ram, 0xa122);
    m.setButtons(0, buttons);
    for (let i = 0; i < 40; i++) m.runFrame();
    return { dx: u16(m.ram, 0xa122) - x0, vx: u16(m.ram, 0xa42e) };
  };

  const rightPlain = walk(plainRom, 8);
  const rightFast = walk(fastRom, 8);
  assert.equal(rightPlain.vx, 0x0200);
  assert.equal(rightFast.vx, 0x0280);
  assert.ok(rightFast.dx > rightPlain.dx + 10);

  // Walk right first so there is room to walk left cleanly.
  const walkLeft = (rom: Uint8Array) => {
    const m = new Genesis(rom, { sound: false, version: versionRegister(game.region?.(rom)) });
    m.restore(decodeState(new Uint8Array(readFileSync(villageFile))) as MachineState);
    m.setButtons(0, 8);
    for (let i = 0; i < 40; i++) m.runFrame();
    m.setButtons(0, 4);
    for (let i = 0; i < 20; i++) m.runFrame();
    return u16(m.ram, 0xa42e);
  };
  assert.equal(walkLeft(plainRom), 0xfe00);
  assert.equal(walkLeft(fastRom), 0xfd80);
});

test("Gold from coins and Life Drops per heart Tweaks patch and unpatch cleanly", {
  skip: !official,
}, () => {
  const rom = new Uint8Array(official!.rom);
  assert.equal(patchFits(rom, MORE_GOLD), true);
  writePatch(rom, MORE_GOLD, true);
  for (let i = 0; i < GOLD_PAIRS.length; i++) {
    const [mask, least] = GOLD_PAIRS[i];
    assert.equal(u16(rom, GOLD_TABLE + i * 4), mask * 2);
    assert.equal(u16(rom, GOLD_TABLE + i * 4 + 2), least * 2);
  }
  writePatch(rom, MORE_GOLD, false);
  assert.equal(u16(rom, GOLD_TABLE + 2), 1);

  assert.equal(patchFits(rom, FIVE_DROPS), true);
  writePatch(rom, FIVE_DROPS, true);
  assert.equal(u16(rom, 0x29918), 5);
  writePatch(rom, FIVE_DROPS, false);
  assert.equal(u16(rom, 0x29918), 10);
});

test("all three Tweaks boot cleanly from power-on on Mini, Japan and Fan English 1.02", {
  skip: !copies.length,
}, () => {
  for (const version of [mini, "Japan", "Fan English 1.02"]) {
    const copy = findCopy(version);
    if (!copy) continue;
    const patched = new Uint8Array(copy.rom);
    for (const rule of HOUSE_RULES) writePatch(patched, rule.patch, true);
    const m = new Genesis(patched, { sound: false, version: versionRegister(game.region?.(patched)) });
    m.onExec(0x31a2, () => assert.fail(`Region refusal on patched ${version}`));
    for (let i = 0; i < 440; i++) m.runFrame();
    assert.ok(
      m.vdp.cram.some((c) => c !== 0),
      `patched ${version} did not light the title`,
    );
  }
});
