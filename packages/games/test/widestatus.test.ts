// Compare the finished console picture with the same frame in Fill. The
// portions between the sprites are scenery, so compare only opaque pixels.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../machine/src/genesis.ts";
import { decodeState } from "../../machine/src/state.ts";
import type { MachineState } from "../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { pixelAspect, SHAPE_DEFAULT, viewSize } from "../../player/filters.ts";
import { tabLayout } from "../../standalone/overlayer.ts";
import { GAMES } from "../index.ts";
import { findGames } from "../library.ts";
import { localPath } from "../shared/localdata.ts";
import { menuInput } from "../dune/menuinput.ts";
import type { DuneTapSession } from "../dune/menuinput.ts";

const library = findGames();
for (const [id, name] of [
  ["dune", "mission1-start"],
  ["dune", "atreides-mission5"],
  ["ecco-the-dolphin", "lagoon"],
  ["ecco-tides-of-time", "big-water"],
  ["ecco-tides-of-time", "first-swim"],
  ["shining-force-2", "battle2_start"],
  ["shining-force-2", "battle2_bottom"],
  ["fantastic-dizzy", "forest-keys"],
]) {
  const file = localPath(`states/${id}/${name}.state`);
  const copy = library.find((g) => g.known.game.id === id);
  const skip = !copy || !existsSync(file) ? "no game file or saved position" : false;
  test(`${id}, ${name}: each display stays whole at both screen shapes, including cropped Fill`, { skip }, () => {
    const game = GAMES.find((g) => g.game.id === id)!.game;
    const rom = new Uint8Array(readFileSync(copy!.path));
    const state = decodeState(new Uint8Array(readFileSync(file))) as MachineState;
    const make = () => {
      const m = new Genesis(rom, { render: drawWide });
      m.restore(state);
      m.renderer!.spriteLimit = false;
      return m;
    };
    const plain = make(),
      wide = make();
    const rules = game.wideView!(wide)!;
    assert.ok(rules.movesPanels);
    const r = wideRenderer(wide)!,
      p = wideRenderer(plain)!;
    const step = (frames: number) => {
      for (let n = 0; n < frames; n++) {
        rules.beforeFrame();
        plain.runFrame();
        wide.runFrame();
      }
    };
    const bottom = name === "battle2_bottom";
    step(1);
    for (const height of [1080, 1200])
      for (const zoom of bottom ? [3, 4, 5, 6] : [4, 5, 6]) {
        const aspect = pixelAspect(SHAPE_DEFAULT, p.width);
        const size = viewSize(1920, height, zoom, aspect);
        rules.viewWidth = size.width;
        rules.viewHeight = Math.max(224, size.height);
        r.seenWidth = 1920 / (zoom * aspect);
        r.seenHeight = height / zoom;
        rules.panelsAtEdges = true;
        r.rightTabInset = 0;
        step(!bottom && height === 1080 && zoom === 4 ? 90 : 2);
        assert.ok(r.mapDrawn);
        assert.deepEqual(wide.ram, plain.ram);
        const w = r.outWidth,
          h = r.outHeight,
          cut = Math.max(0, Math.ceil((h - r.seenHeight) / 2));
        const why = `${height} at ${zoom}x`;
        const block = (x: number, y: number, width: number, rows: number, dx: number, dy: number) => {
          assert.ok(dy >= cut && dy + rows <= h - cut && dx >= 0 && dx + width <= w, why);
          for (let row = 0; row < rows; row++) {
            const src = (y + row) * p.width + x,
              dst = (dy + row) * w + dx;
            assert.deepEqual(r.pixels.subarray(dst, dst + width), p.pixels.subarray(src, src + width), why + " row " + row);
          }
        };
        if (id === "shining-force-2") {
          const y = cut + Math.round((8 * h) / 224);
          block(16, 8, 64, 40, Math.round((16 * w) / 256), y);
          const right = w - Math.round((8 * w) / 256);
          if (bottom) {
            const first = h - y - 40;
            block(128, 176, 120, 40, right - 120, first);
            // The enemy's window (11 cells: name, HP and its bar, MP) at the top right, whole.
            block(160, 8, 88, 40, right - 88, y);
            const panels = GAMES.find((g) => g.game.id === id)!.pagePanels!;
            const gamePx = zoom * aspect;
            const left = (1920 - w * gamePx) / 2;
            const tabs = tabLayout({
              width: 1920,
              height,
              dpr: 1,
              touch: true,
              count: panels.panels.length + 1,
              picture: { left, right: 1920 - left, gamePx },
              inset: 0,
              ...panels.oneScreenTabs,
            })!;
            assert.ok(left + right * gamePx > tabs.x, "without clearance the squares cover the unit box");
            r.rightTabInset = tabs.rightTabInset;
            step(1);
            const end = Math.floor((tabs.x - left) / gamePx);
            block(128, 176, 120, 40, end - 120, first);
            assert.deepEqual(wide.ram, plain.ram);
          } else block(128, 8, 120, 40, right - 120, y);
        } else if (id === "fantastic-dizzy") {
          // The strip right under the area, whatever the zoom; when the zoom cuts the picture, the
          // area's last 32 lines (the ground, the player's feet) are still shown whole above it.
          const y = r.top + 192;
          block(0, 160, 320, 32, r.left, r.top + 160);
          block(0, 192, 104, 32, 0, y);
          block(104, 192, 128, 32, r.left + 104, y);
          block(232, 192, 88, 32, w - 88, y);
        } else {
          const map = r.map as MapSource;
          const { reg, vram } = plain.vdp;
          const base = (reg[5] & 126) << 9;
          let count = 0,
            checked = 0;
          for (let i = 0; i < 80; i++) {
            if (map.spriteSet[i] !== 2) continue;
            count++;
            const at = base + i * 8;
            const x = ((vram[at + 6] & 1) << 8) + vram[at + 7] - 128,
              y = ((vram[at] & 1) << 8) + vram[at + 1] - 128;
            const size = vram[at + 2],
              tile = ((vram[at + 4] & 7) << 8) + vram[at + 5];
            const rows = ((size & 3) + 1) * 8,
              cols = (((size >> 2) & 3) + 1) * 8;
            const right = w - Math.round((16 * w) / 320);
            const destX =
              id === "dune"
                ? right - 304 + x
                : id === "ecco-the-dolphin"
                  ? Math.round((10 * w) / 320) + x - 10
                  : w - Math.round((6 * w) / 320) + x - 314;
            const gap = Math.round((16 * h) / 224);
            const destY =
              id !== "dune" || y === 16
                ? cut + Math.round((y * h) / 224)
                : y >= 144
                  ? h - cut - gap + y - 208
                  : cut + Math.min(Math.round((48 * h) / 224), h - 2 * cut - 132 - gap) + y - 48;
            assert.ok(destY >= cut && destY + rows <= h - cut, why);
            for (let j = 0; j < rows; j++)
              for (let k = 0; k < cols; k++) {
                const byte = vram[tile * 32 + (k >> 3) * rows * 4 + j * 4 + ((k & 7) >> 1)];
                if (!((byte >> (k & 1 ? 0 : 4)) & 15)) continue;
                assert.equal(r.pixels[(destY + j) * w + destX + k], p.pixels[(y + j) * 320 + x + k], why + " sprite " + i);
                checked++;
              }
          }
          assert.equal(count, id === "dune" ? (name === "mission1-start" ? 10 : 7) : name === "first-swim" ? 2 : 4, why);
          assert.ok(checked > 0, why);
          if (id === "dune") {
            const tap = menuInput.open(rom) as DuneTapSession;
            const picture = r;
            const right = w - Math.round((16 * w) / 320);
            assert.ok(tap.tap(wide, right - 12, h - cut - Math.round((16 * h) / 224) - 8, picture));
            assert.ok(tap.jumper.waiting);
            tap.jumper.cancel();
            const selectionY = cut + Math.min(Math.round((48 * h) / 224), h - 2 * cut - 132 - Math.round((16 * h) / 224));
            assert.equal(
              tap.tap(wide, right - 16, selectionY + 4, picture),
              name === "atreides-mission5",
              "only a visible selection blocks terrain taps",
            );
            if (zoom === 4) {
              assert.ok(tap.tap(wide, r.left + 292, r.top + 200, picture));
              assert.equal(tap.jumper.waiting, false, "the old radar position is terrain");
            }
          }
        }
        rules.panelsAtEdges = false;
        step(1);
        const first = id === "shining-force-2" ? 8 : 0;
        block(first, cut, p.width - first, 224 - 2 * cut, r.left + first, r.top + cut);
      }
  });
}
