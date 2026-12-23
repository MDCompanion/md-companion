// X-Men 2: Clone Wars: the module is the catalogue line with Tweaks and a status panel; with a local
// game file (skipped without it) the game boots into Siberia by itself, the status reads it, and each
// Tweak does what it says, and the bot follows its route (bot/play.ts), played by buttons only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits } from "../../../machine/src/patch.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { runRoute } from "../bot/play.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { game } from "../module.ts";
import { RAM, healthBars, xmenView } from "../status.ts";

test("the module is listed with page panels and a wide view, and knows only the verified file", () => {
  const known = GAMES.find((k) => k.game.id === "x-men-2");
  assert.ok(known?.pagePanels?.margin, "the status panel also fills the bar beside the picture");
  assert.equal(game.title, "X-Men 2: Clone Wars");
  assert.equal(typeof game.wideView, "function");
  const rom = new Uint8Array(0x200000);
  rom.set(new TextEncoder().encode("SEGA GENESIS    "), 0x100);
  rom.set(new TextEncoder().encode("GM MK-1550 -00"), 0x180);
  assert.equal(game.identify(rom).support, "not-this-game", "the serial alone is not enough");
});

test("health in HUD bars", () => {
  assert.deepEqual([0, 0x100, 0x101, 0x600, 0x700, 0x900, 0xa00].map(healthBars), [0, 1, 2, 6, 7, 9, 9]);
});

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
const skip = romFile ? false : "no X-Men 2 ROM";

/** A machine at power-on with the given Tweaks on. */
function boot(...patches: RomPatch[]): Genesis {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { sound: true });
  for (const p of patches) assert.equal(m.applyPatch(p), "done", p.id);
  return m;
}
function play(m: Genesis, buttons: string, frames: number): void {
  m.setButtons(0, buttons ? buttonMask(buttons) : 0);
  for (let i = 0; i < frames; i++) m.runFrame();
}
const patch = (id: string, value = "on") => {
  const rule = HOUSE_RULES.find((r) => r.id === id)!;
  return value === "on" ? rule.patch : rule.more!.find((c) => c.value === value)!.patch;
};
const playerX = (m: Genesis) => (m.ram[RAM.player1 + 0x4e] << 8) | m.ram[RAM.player1 + 0x4f];

test("every Tweak fits the verified file", { skip }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  for (const r of HOUSE_RULES) for (const p of [r.patch, ...(r.more ?? []).map((c) => c.patch)]) assert.ok(patchFits(rom, p), p.id);
});

test("power-on is play in Siberia: the status shows the X-Man, 7 bars and 8 lives", { skip }, () => {
  const m = boot();
  play(m, "", 200);
  const v = xmenView(m.ram);
  assert.equal(v.on, true);
  assert.equal(v.stage, "Siberia");
  assert.ok(v.character, "a character is in play");
  assert.equal(v.health, 7);
  assert.equal(v.lives, 8);
});

test("Tweaks: starting lives, full health each life and faster walking", { skip }, () => {
  const plain = boot();
  const tweaked = boot(patch("lives", "30"), patch("health"), patch("walk"));
  for (const m of [plain, tweaked]) {
    play(m, "", 200);
    play(m, "Right", 40);
  }
  const [p, t] = [xmenView(plain.ram), xmenView(tweaked.ram)];
  assert.equal(t.character, p.character, "the same X-Man: the Tweaks leave the game's choice alone");
  assert.equal(t.lives, 29);
  assert.equal(t.health, 9);
  assert.ok(playerX(tweaked) - playerX(plain) >= 8, `walked further: ${playerX(plain)} -> ${playerX(tweaked)}`);
});

test("the bot follows the route from power-on to the end of Siberia", { skip }, () => {
  assert.deepEqual(runRoute(boot()), { reached: 22, failed: 0 });
});

test("Fill moves the first player's bars and portrait as a pair and Middle restores the console picture", { skip }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { render: drawWide, sound: true });
  const plain = new Genesis(rom, { render: drawWide, sound: true });
  const view = wideView(m);
  view.viewWidth = 640;
  view.viewHeight = 360;
  const r = wideRenderer(m)!;
  for (let i = 0; i < 300; i++) {
    view.beforeFrame();
    m.runFrame();
    plain.runFrame();
  }
  assert.ok(r.mapDrawn);
  assert.equal(view.spriteSet.filter((n) => n === 2).length, 2);
  const gap = xmenView(m.ram).meter < 0 ? 23 : 15;
  assert.equal(view.spriteEntry[4] + r.left, 2 * gap);
  assert.equal(view.spriteEntry[5] + r.top + 32, 360 - Math.round((13 * 360) / 224));
  assert.equal(view.spriteEntry[0] - view.spriteEntry[4], 37 - gap);
  assert.equal(view.spriteEntry[1] - view.spriteEntry[5], -1);
  view.panelsAtEdges = false;
  view.beforeFrame();
  m.runFrame();
  plain.runFrame();
  assert.deepEqual(m.ram, plain.ram);
  assert.ok(!view.spriteSet.includes(2));
  for (let y = 0; y < 224; y++) {
    const start = (y + r.top) * r.outWidth + r.left;
    assert.deepEqual(r.pixels.subarray(start, start + 320), plain.renderer!.pixels.subarray(y * 320, y * 320 + 320));
  }
});
