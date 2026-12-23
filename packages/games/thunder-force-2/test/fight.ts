// Thunder Force II: the fights at the ends of the side views, reached and fought by buttons from
// power-on. The game unpacks each boss's graphics over the map's block tables in work RAM, so the wide
// view takes the map from the ROM; the ground in both margins is checked against what the game itself drew or unpacked there.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { WideViewRules } from "../../../machine/src/game.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { buttons } from "../bot/routes.ts";
import { sideColumns, sideMap } from "../sidemap.ts";
import { ADDR_BOSS, MISMATCH_LIMIT, cellEntry, fieldPlane, inPlay, planeMismatches, wideView } from "../wideview.ts";
import { compare, copies } from "./uncut.ts";

const word = (mem: Uint8Array, at: number) => (mem[at] << 8) | mem[at + 1];
const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";

/** Plays a route on both releases and checks the fight in it, from frame `from` to `to`. */
export function checkFight(stage: number, route: string, from: number, to: number): void {
  test("both releases are checked", { skip }, () => assert.equal(found.length, 2));
  for (const { version, rom } of found) {
    test(`${version}: stage ${stage}'s boss, wide on every frame with the right ground`, () => {
      const m = new Genesis(rom, { sound: true });
      const view = wideView(m) as WideViewRules & {
        ready(): boolean;
        tile(layer: number, x: number, y: number): number;
        originX: Int32Array;
        originY: Int32Array;
      };
      const ground = sideMap(rom, stage);
      let fight = 0;
      const beside = { left: 0, drawnRight: 0, mapRight: 0, pastEnd: 0 };
      // Work RAM in the last frame before the boss's graphics are unpacked over the map.
      let before = m.ram.slice();
      let ramMisses = 0;
      let nextStage = 0;
      for (const pad of buttons(route)) {
        m.setButtons(0, pad);
        m.runFrame();
        if (m.frame === from + 400) {
          const seen = compare(rom, m.snapshot(), 60, 640, 224, `${version} stage ${stage} boss`);
          assert.ok(seen.compared > 40, JSON.stringify(seen));
        }
        if (word(m.ram, ADDR_BOSS) === 0 && m.frame > from - 100 && m.frame < from) before = m.ram.slice();
        if (m.frame < from || m.frame > to) continue;
        const where = `${version} frame ${m.frame}`;
        const now = word(m.ram, 0x981a);
        if (now === stage + 1 && inPlay(m) && m.frame > 8810) {
          // Beaten: the next stage's top view opens, from work RAM again.
          assert.ok(view.ready(), `${where}: stage ${now} wide`);
          nextStage++;
        }
        if (now !== stage || word(m.ram, ADDR_BOSS) === 0 || !inPlay(m) || !m.vdp.cram.some((c) => c !== 0)) continue;
        assert.ok(view.ready(), `${where}: wide`);
        fight++;
        if (fight % 8) continue;
        const [ox, oy] = [view.originX[fieldPlane(m)], view.originY[fieldPlane(m)]];
        ramMisses = Math.max(ramMisses, planeMismatches(m, 1, ox, oy));
        for (let y = 3; y < 28; y++)
          for (let x = 0; x < 40; x++) {
            const cx = (ox >> 3) + x;
            const cy = (oy >> 3) + y;
            const plane = word(m.vdp.vram, 0xc000 + (((cy & 63) << 6) + (cx & 63)) * 2);
            assert.equal(plane, cellEntry(ground, 1, 0, cx, cy & 31, stage), `${where}: cell ${x},${y}`);
          }
        // What is drawn in the margins, on both planes, against what the game itself drew or has there.
        for (const layer of [0, 1]) {
          const x0 = view.originX[layer] >> 3;
          const drawn = ((x0 >> 2) + 11) * 4;
          const end = sideColumns(layer, stage) * 4;
          for (let y = 0; y < 32; y++) {
            const row = (layer === 0 ? 0xc000 : 0xe000) + (y << 7);
            // Left: the chip's plane still holds the 20 columns before the picture.
            for (let x = x0 - 20; x < x0; x++) {
              assert.equal(
                view.tile(layer, x, y),
                word(m.vdp.vram, row + (x & 63) * 2),
                `${where}: left margin, layer ${layer}, cell ${x - x0},${y}`,
              );
              beside.left++;
            }
            for (let x = x0 + 40; x < x0 + 60; x++) {
              const got = view.tile(layer, x, y);
              const cell = `${where}: right margin, layer ${layer}, cell ${x - x0},${y}`;
              if (x >= end) {
                assert.equal(got, 0, cell);
                beside.pastEnd++;
              } else if (x < drawn) {
                // Right: the game's own copy of the plane is drawn a block or so ahead of the picture...
                assert.equal(got, word(before, row + (x & 63) * 2), cell);
                beside.drawnRight++;
              } else {
                // ...and beyond it there is the map the game had unpacked.
                assert.equal(got, cellEntry(before, 1, layer, x, y, stage), cell);
                beside.mapRight++;
              }
            }
          }
        }
      }
      assert.ok(
        fight > 900 && Object.values(beside).every((cells) => cells > 10000),
        `${fight} frames of the fight, ${JSON.stringify(beside)}`,
      );
      assert.ok(ramMisses > MISMATCH_LIMIT, "work RAM's own map is spoilt in the fight");
      if (stage === 2) assert.ok(nextStage > 200, `${nextStage} frames of stage 3`);
    });
  }
}
