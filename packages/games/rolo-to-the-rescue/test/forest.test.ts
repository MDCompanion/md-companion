import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";

import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
const found = findGames().find((f) => f.known.game.id === game.id);
function machine() {
  return new Genesis(new Uint8Array(readFileSync(found!.path)), { render: drawWide, sound: false });
}
function press(m: Genesis, frames: number, b = "") {
  m.setButtons(0, b ? buttonMask(b) : 0);
  for (let i = 0; i < frames; i++) m.runFrame();
}

import { forest } from "../bot/forest.ts";
import { status, statusRows, ground, pagePanels } from "../companion/pagepanels.ts";
import { GAMES } from "../../index.ts";
import { wideView, contradictions, layoutEntry, BLOCKS } from "../wideview.ts";
import { u16 } from "../../shared/bytes.ts";
import { MORE_LIVES, INFINITE_LIVES, INVINCIBLE } from "../houserules.ts";

test("the standalone panels start empty and register the terrain shortcut", () => {
  assert.equal(GAMES.find((k) => k.game === game)?.pagePanels, pagePanels);
  assert.equal(pagePanels.quick?.panel, "map");
  assert.deepEqual(pagePanels.open!({} as never).observe(new Uint8Array(65536), 0), { info: null, map: null, gameStyle: null });
});
test("buttons rescue two friends and enter another forest stage with every Tweak off", { skip: !found, timeout: 120000 }, () => {
  const m = machine(),
    plain = machine(),
    view = wideView(m),
    r = wideRenderer(m)!;
  view.viewWidth = 640;
  view.viewHeight = 360;
  let shown = 0,
    second = 0,
    far = 0,
    matched = 0,
    secondFar = 0;
  let previous: number[][] = [];
  let painted = 0;
  const comparison = wideView(plain);
  comparison.viewWidth = 640;
  comparison.viewHeight = 360;
  for (const [step, [frames, b]] of forest.entries()) {
    for (let j = 0; j < frames; j++) {
      view.beforeFrame();
      press(m, 1, b);
      // Same wide frame with only the game’s own list. The only differing pixels must be outside.
      comparison.beforeFrame();
      comparison.extraCount = 0;
      press(plain, 1, b);
      if (step === 27 && j === 68) assert.equal(status(m.ram)?.friends, 2);
      if (j === frames - 1) assert.deepEqual(m.ram, plain.ram);
      if (view.scene !== "level") {
        previous = [];
        continue;
      }
      shown++;
      if (step >= 32) second++;
      assert.equal(r.outWidth, 640);
      assert.equal(contradictions(m), 0, "step " + step + " frame " + j);
      const current: number[][] = [];
      for (let k = 0; k < view.extraCount; k++) {
        const piece = Array.from(view.extraEntry.slice(k * 4, k * 4 + 4));
        const [x, y] = piece;
        assert.ok(x < -32 || x > 320 || y < -32 || y > 224);
        if (x > 320 && x < 448 && y >= 0 && y < 200) {
          far++;
          if (step >= 32) secondFar++;
          current.push(piece);
        }
      }
      // The next frame the chip accepts the piece, its attributes and size
      // must still agree with our copy immediately outside the picture.
      for (let i = 5; i < 80 && previous.length; i++) {
        const at = 0xf400 + i * 8,
          v = m.vdp.vram;
        const x = u16(v, at + 6) - 128,
          y = u16(v, at) - 128;
        if (
          x <= 320 &&
          previous.some(
            ([px, py, size, attr]) => px - x <= 10 && Math.abs(py - y) < 8 && size === v[at + 2] && (attr & 65535) === u16(v, at + 4),
          )
        )
          matched++;
        if (!v[at + 3]) break;
      }
      if (current.length) {
        const other = plain.renderer!.pixels;
        for (let y = 68; y < 292; y += 2) {
          const start = y * 640;
          for (let x = 480; x < 640; x += 2) if (r.pixels[start + x] !== other[start + x]) painted++;
          for (let x = 160; x < 480; x += 8) assert.equal(r.pixels[start + x], other[start + x]);
        }
      }
      previous = current;
    }
    if (step === 8) {
      assert.deepEqual(
        statusRows(status(m.ram)!).map((row) => row[1]),
        [3, 0, 0, 1000000, 1000000],
      );
      assert.equal(view.spriteSet.filter((v) => v === 2).length, 5);
      assert.deepEqual(
        [view.spriteEntry[0] + 160, view.spriteEntry[1] + 68, view.spriteEntry[12] + 160, view.spriteEntry[13] + 68],
        [32, 19, 576, 331],
      );
      assert.ok(ground(m.ram)!.rows.some((row) => row !== 0));
      assert.deepEqual([ground(m.ram)!.x, ground(m.ram)!.y], [10, 10]);
    }
    if (step === 14) assert.equal(status(m.ram)?.score, 5100);
    if (step === 24) assert.equal(status(m.ram)?.friends, 1);
    if (step === 26) assert.equal(status(m.ram)?.lives, 3);
    if (step === 32) assert.equal(u16(m.ram, 0xf31c), 215);
    if (step === 28) {
      assert.equal(status(m.ram), null);
      assert.equal(view.scene, "console");
    }
  }
  assert.equal(status(m.ram)?.score, 5300);
  assert.equal(status(m.ram)?.remaining, 994700);
  assert.ok(ground(m.ram));
  assert.equal(u16(m.ram, 0xf31c), 625);
  assert.ok(secondFar > 0);
  assert.ok(painted > 100);
  assert.ok(shown > 700 && second > 30 && far > 20 && matched >= 1, JSON.stringify({ shown, second, far, matched, secondFar }));
  view.panelsAtEdges = false;
  view.beforeFrame();
  press(m, 1);
  assert.ok(view.spriteSet.every((v) => !v));
  assert.equal(r.outWidth, 640);
});
test("lives count down after a hit and the three comfort settings change the same run", { skip: !found, timeout: 120000 }, () => {
  const m = machine();
  for (const [n, b] of forest.slice(0, 9)) press(m, n, b);
  const start = m.snapshot();
  press(m, 235, "Right");
  assert.equal(m.ram[0xc51d], 2);
  for (const patch of [INFINITE_LIVES, INVINCIBLE]) {
    const changed = machine();
    changed.restore(start);
    assert.equal(changed.applyPatch(patch), "done");
    press(changed, 235, "Right");
    assert.equal(changed.ram[0xc51d], 3);
    if (patch === INVINCIBLE) assert.ok(u16(changed.ram, 0xf31c) > 700);
  }
  const nine = machine();
  assert.equal(nine.applyPatch(MORE_LIVES), "done");
  for (const [n, b] of forest.slice(0, 9)) press(nine, n, b);
  assert.equal(status(nine.ram)?.lives, 9);
});
test("a flipped priority block swaps the rows and keeps the name flags", () => {
  const ram = new Uint8Array(65536);
  const data = new DataView(ram.buffer);
  data.setUint16(0, 0x9001);
  data.setUint16(BLOCKS + 8, 0x2123);
  data.setUint16(BLOCKS + 12, 0x1256);
  assert.equal(layoutEntry(ram, 0, 0, 0), 0x9256);
  assert.equal(layoutEntry(ram, 0, 1, 0), 0xb123);
});

import { islands } from "../bot/islands.ts";
test("later island nodes with the title code", { skip: !found, timeout: 180000 }, () => islands(readFileSync(found!.path)));
