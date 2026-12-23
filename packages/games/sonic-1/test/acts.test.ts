import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { starts } from "../bot/play.ts";
import { wideView } from "../wideview.ts";
import { u16 } from "../../shared/bytes.ts";
import { aidPlacement } from "../../../player/aid.ts";

import { views } from "../status.ts";
import { MAP_VIEW, pagePanels, statusRows, paintTerrain } from "../pagepanels.ts";
import { viewportLimits } from "../../shared/artmappanel.ts";
import { GAMES } from "../../index.ts";
import { tweakRows } from "../../../player/tweaks.ts";
const file = findGames().find((g) => g.known.game.id === "sonic-1" && g.identity.support === "supported");
test("each normal level select row and a moving Green Hill start, with no ROM changes", { skip: !file }, () => {
  const rom = new Uint8Array(readFileSync(file!.path));
  assert.equal(GAMES.find((g) => g.game.id === "sonic-1")?.pagePanels, pagePanels);
  assert.equal(views(new Uint8Array(65536)), null);
  let checks = 0;
  starts(rom, (source, i) => {
    const m = new Genesis(rom, { sound: true, render: drawWide });
    const plain = new Genesis(rom, { sound: true, render: drawWide });
    for (const g of [m, plain]) {
      g.restore(source.snapshot());
      g.renderer!.spriteLimit = false;
    }
    const v = views(m.ram);
    assert.ok(v);
    const row = i === 19 ? 0 : i === 20 ? 9 : i;
    const zone = ["Green Hill", "Marble", "Spring Yard", "Labyrinth", "Star Light", "Scrap Brain"][Math.floor(row / 3)];
    assert.equal(v.name, row === 18 ? "Final Zone" : zone + " " + ((row % 3) + 1));
    assert.equal(v.lives, 3);
    assert.equal(v.score, 0);
    if (i === 0 || i === 19) assert.deepEqual([v.x, v.y], i === 0 ? [80, 944] : [1059, 876]);
    if (i === 0) {
      const below = v.terrain.layout[3 * 64];
      assert.ok(v.terrain.chunks[below][12] & (1 << 5));
    }
    assert.equal(v.rings, i === 19 ? 10 : i === 20 ? 3 : 0);
    assert.equal(v.time, i === 19 ? "0:09" : i === 20 ? "0:08" : "0:05");
    if (i === 20) {
      assert.equal(v.air, 29);
      assert.equal(statusRows(v)[0][0], "Air");
    } else assert.equal(v.air, null);
    let squares = 0;
    paintTerrain(
      {
        fillRect(x: number, y: number, w: number, h: number) {
          assert.ok(x >= 0 && x + w <= v.terrain.width * 64 && y >= 0 && y + h <= v.terrain.height * 64);
          if (w === 4) squares++;
        },
      } as CanvasRenderingContext2D,
      v.terrain,
    );
    assert.ok(squares > 0);
    assert.ok(v.x < v.terrain.width * 256 && v.y < v.terrain.height * 256);
    const view = wideView(m);
    assert.deepEqual(
      tweakRows([], view.aid).map((row) => row.label),
      ["Find Sonic"],
    );
    view.viewWidth = 640;
    view.viewHeight = 360;
    view.panelsAtEdges = true;
    assert.equal(view.aidOn, false);
    assert.deepEqual(view.pointer(), []);
    let moved = 0,
      far = 0;
    for (let f = 0; f < 96; f++) {
      view.beforeFrame();
      m.runFrame();
      if (i === 20 && f === 0) assert.equal(views(m.ram)?.air, 28);
      plain.runFrame();
      const r = wideRenderer(m)!;
      if (!r.mapDrawn) continue;
      if (view.map.extraCount) far++;
      if (view.map.spriteSet[0] !== 2) continue;
      assert.equal(r.outWidth, 640);
      assert.equal(view.map.spriteSet.filter((x) => x === 2).length, 10);
      assert.deepEqual(m.ram, plain.ram);
      view.aidOn = true;
      const marks = aidPlacement(640, 360, view.pointer());
      assert.equal(marks.length, 1);
      assert.ok(marks[0].inside);
      assert.equal(marks[0].x, 160 + u16(m.ram, 0xd008) - u16(m.ram, 0xf700));
      assert.equal(marks[0].y, 68 + u16(m.ram, 0xd00c) - u16(m.ram, 0xf704) - 28);
      view.aidOn = false;
      if (moved === 0) {
        // Match opaque pixels of the score label and life icon in both corners.
        // These tiles are static even when digit patterns change during the frame.
        for (const [tile, x, y, dy] of [
          [0x6ca, 16, 8, 0],
          [0x7d4, 16, 200, 136],
        ]) {
          let ink = 0;
          for (let py = 0; py < 8; py++)
            for (let px = 0; px < 8; px++) {
              const byte = m.vdp.vram[tile * 32 + py * 4 + (px >> 1)];
              if (!(px & 1 ? byte & 15 : byte >> 4)) continue;
              const orig = plain.renderer!.pixels[(y + py) * 320 + x + px];
              assert.equal(r.pixels[(y + dy + py) * 640 + x + px], orig, "row " + (i + 1) + " tile " + tile);
              ink++;
            }
          assert.ok(ink > 0);
        }
      }
      moved++;
    }
    console.log("row", i + 1, "moved", moved, "far", far);
    assert.ok(moved > 0);
    checks++;
  });
  assert.equal(checks, 21);
});

test("the map starts close round Sonic and a pinch out still shows the whole act", () => {
  // Green Hill 1 is 40 by 5 chunks of 64 map pixels; the Duo's bottom-screen map is about 533 by 356 CSS pixels.
  const l = viewportLimits(40 * 64, 5 * 64, 533, 356, MAP_VIEW);
  assert.equal(l.minScale, l.fitScale, "the whole act is one pinch away");
  assert.ok(l.defaultScale > 4 * l.fitScale, "the start is far closer than the thin whole-act strip");
});
