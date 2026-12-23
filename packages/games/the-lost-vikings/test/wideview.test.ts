import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { tabLayout } from "../../../standalone/overlayer.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { enterRoom } from "../bot/opening.ts";
import { cell } from "../level.ts";
import { game } from "../module.ts";
import { pagePanels } from "../pagepanels.ts";

const copies = findGames().find((g) => g.known.game.id === game.id)?.copies;
for (const version of ["US (dump)", "Europe (dump)"]) {
  const copy = copies?.find((c) => c.identity.version === version && c.identity.support === "supported");
  test(`The Lost Vikings, ${version}: both margins and a far Viking during the camera pan`, { skip: !copy }, () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy!.path)));
    const options = { sound: true, sixButton: true, version: versionRegister(game.region?.(rom)) };
    const plain = new Genesis(rom, options);
    const m = new Genesis(rom, { ...options, render: drawWide });
    const draw = wideRenderer(m)!;
    const view = game.wideView!(m);
    view.viewWidth = 640;
    view.viewHeight = 400;
    view.beforeFrame();
    assert.equal(draw.outWidth, 320);
    enterRoom(plain);
    m.restore(plain.snapshot());
    const control = new Genesis(rom, { ...options, render: true });
    control.restore(plain.snapshot());

    // Frame 0 (before any Viking switch): unwoken placements in the right margin
    // (exit barrier and dynamic robot) already supply extra pieces.
    const startSnap = m.snapshot();
    view.beforeFrame();
    m.runFrame();
    assert.ok(draw.mapDrawn);
    assert.ok((draw.map!.extraCount ?? 0) >= 4, "unwoken margin pieces in opening room");
    m.restore(startSnap);

    for (let frame = 0; frame < 180; frame++) {
      const buttons = frame % 120 < 2 ? buttonMask("Z") : 0;
      m.setButtons(0, buttons);
      control.setButtons(0, buttons);
      const before = frame === 26 ? m.snapshot() : null;
      view.beforeFrame();
      m.runFrame();
      control.runFrame();
      assert.ok(draw.mapDrawn, `frame ${frame}`);
      if (before) {
        const map = draw.map!;
        const x = map.originX[0],
          y = map.originY[0];
        assert.ok(x >= 32 && x <= 144);
        for (const col of [2, 59]) {
          const colours = new Set<number>();
          for (let row = 24; row < 36; row++) {
            assert.equal(map.tile(0, col, row), cell(rom, m.ram, 0, col, row));
            for (let dy = 0; dy < 8; dy++) {
              const at = (88 + row * 8 + dy - y) * 640 + 160 + col * 8 - x;
              for (const pixel of draw.pixels.subarray(at, at + 8)) colours.add(pixel);
            }
          }
          assert.ok(colours.size > 3, `scenery in column ${col}`);
        }
        for (let row = 0; row < 224; row++) {
          const at = (88 + row) * 640 + 160;
          assert.deepEqual(draw.pixels.subarray(at, at + 320), control.renderer!.pixels.subarray(row * 320, (row + 1) * 320));
        }
        // Replay the same frame with the extra pieces switched off.
        const picture = draw.pixels.slice();
        const ready = map.ready;
        map.ready = (renderer) => {
          const ok = ready.call(map, renderer);
          map.extraCount = 0;
          return ok;
        };
        m.restore(before);
        view.beforeFrame();
        m.runFrame();
        map.ready = ready;
        assert.ok(draw.mapDrawn);
        // Olaf to the left and the food below the original picture.
        for (const [wx, wy, size] of [
          [17, 80, 32],
          [136, 360, 16],
        ]) {
          const left = 160 + wx - x,
            top = 88 + wy - y;
          assert.ok(left + size <= 160 || top >= 88 + 224);
          assert.ok(left >= 0 && top >= 0 && top + size <= 400);
          let changed = 0;
          for (let row = top; row < top + size; row++)
            for (let i = row * 640 + left; i < row * 640 + left + size; i++) if (picture[i] !== draw.pixels[i]) changed++;
          assert.ok(changed > 40, `far object at ${wx}, ${wy}`);
        }
        // Check corner HUD (panelsAtEdges = true) vs middle, and one-screen tab clearance.
        m.restore(before);
        view.panelsAtEdges = true;
        view.beforeFrame();
        m.runFrame();
        assert.ok(draw.mapDrawn);
        const edge = draw.pixels.slice();
        const ctrl = control.renderer!.pixels;
        for (let row = 0; row < 48; row++) {
          assert.deepEqual(edge.subarray(row * 640, row * 640 + 188), ctrl.subarray(row * 320, row * 320 + 188));
          assert.deepEqual(edge.subarray(row * 640 + 640 - 132, row * 640 + 640), ctrl.subarray(row * 320 + 188, row * 320 + 320));
        }
        const layout = tabLayout({
          width: 1280,
          height: 800,
          dpr: 1,
          touch: true,
          count: pagePanels.panels.length + 1,
          picture: { left: 0, right: 1280, gamePx: 2 },
          inset: pagePanels.oneScreenTabs?.inset ?? 0,
          side: pagePanels.oneScreenTabs?.side,
          top: pagePanels.oneScreenTabs?.top,
        })!;
        const cLeft = Math.floor(layout.x / 2),
          cRight = Math.ceil((layout.x + layout.side) / 2);
        const cTop = Math.floor(Math.min(...layout.ys) / 2),
          cBot = Math.ceil((Math.max(...layout.ys) + layout.side) / 2);
        for (let row = cTop; row < cBot; row++) {
          assert.deepEqual(edge.subarray(row * 640 + cLeft, row * 640 + cRight), picture.subarray(row * 640 + cLeft, row * 640 + cRight));
        }
        view.panelsAtEdges = false;
      }
    }
    assert.deepEqual(m.ram, control.ram);
    view.forceConsole = true;
    view.beforeFrame();
    assert.equal(draw.outWidth, 320);
  });
}
