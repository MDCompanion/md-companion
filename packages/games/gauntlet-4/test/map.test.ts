// The wide picture against the console: cells from the maze, the middle of the picture, work RAM,
// and every object kind drawn outside the picture. The way into play is the module test's button list.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { isDark } from "../../shared/fog.ts";
import { cellName, floorGroup, mazeByte, planeName } from "../maze.ts";
import { GRID, farSprites } from "../objects.ts";
import { CAMERA_X, inMaze, planeX } from "../wideview.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");

function isFloor(byte: number): boolean {
  return byte <= 3 || (byte >= 0x1b && byte <= 0x2b);
}

function boot(press: [number, string][]): { plain: Genesis; wide: Genesis; rules: ReturnType<NonNullable<typeof game.wideView>> } {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  // The panel where the game puts it, so the middle matches a plain machine (panel.test.ts covers the right edge).
  rules.panelAtRight = false;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  for (const [frames, button] of press) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
    }
  }
  return { plain, wide, rules };
}

const OPENING: [number, string][] = [[1500, ""]];
for (let k = 0; k < 6; k++) OPENING.push([5, "Start"], [195, ""]);
OPENING.push([5, "C"], [100, ""], [5, "Start"], [300, ""], [5, "Start"], [100, ""]);

test("cells, the middle and work RAM agree, and far objects are only the ones with a pattern", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const opened = boot(OPENING);
  assert.ok(inMaze(opened.plain), "the opening reaches play");
  const rules = opened.rules;
  // The four standing points are snapshots, so each direction starts from the same place.
  const shots = [{ plain: opened.plain.snapshot(), wide: opened.wide.snapshot() }];
  for (const dir of ["Right", "Down", "Left"]) {
    const mask = buttonMask(dir);
    for (let i = 0; i < 240; i++) {
      rules.beforeFrame();
      opened.plain.setButtons(0, mask);
      opened.wide.setButtons(0, mask);
      opened.plain.runFrame();
      opened.wide.runFrame();
    }
    shots.push({ plain: opened.plain.snapshot(), wide: opened.wide.snapshot() });
  }
  let agree = 0;
  let contradict = 0;
  let ramDiff = 0;
  let midDiff = 0;
  let tall = 0;
  const drawn = new Map<number, Set<number>>();
  const seenKind = new Map<number, Set<number>>();
  const dest = new Int16Array(400 * 4);
  for (const shot of shots) {
    for (const dir of ["Right", "Down", "Left", "Up"]) {
      opened.plain.restore(shot.plain);
      opened.wide.restore(shot.wide);
      const mask = buttonMask(dir);
      for (let i = 0; i < 240; i++) {
        rules.beforeFrame();
        opened.plain.setButtons(0, mask);
        opened.wide.setButtons(0, mask);
        opened.plain.runFrame();
        opened.wide.runFrame();
        if (!opened.plain.ram.every((v, a) => v === opened.wide.ram[a])) ramDiff++;
        const wr = opened.wide.renderer!;
        const pr = opened.plain.renderer!;
        for (let y = 0; y < 224; y++) {
          const a = (y + wr.top) * wr.outWidth + wr.left;
          const b = y * pr.outWidth;
          for (let x = 0; x < 320; x++) if (wr.pixels[a + x] !== pr.pixels[b + x]) midDiff++;
        }
        if (wr.outHeight > 224 && wr.outWidth > 320) tall++;
        if (inMaze(opened.plain) && !isDark(opened.plain)) {
          const ram = opened.plain.ram;
          const camX = word(ram, CAMERA_X);
          const camY = word(ram, 0xe742);
          const px = planeX(opened.plain);
          const py = opened.plain.vdp.vsram[0] & 0x3ff;
          for (let sy = 0; sy + 8 <= 224; sy += 8) {
            for (let sx = 0; sx + 8 <= 216; sx += 8) {
              if ((camX + sx) >> 3 !== (px + sx) >> 3 || (camY + sy) >> 3 !== (py + sy) >> 3) continue;
              const col8 = (camX + sx) >> 3;
              const row8 = (camY + sy) >> 3;
              const byte = mazeByte(ram, col8 >> 1, row8 >> 1);
              const got = planeName(opened.plain, col8, row8);
              let group = 0;
              if (isFloor(byte)) {
                group = floorGroup(rom, ram, col8 >> 1, row8 >> 1, (c, r) => planeName(opened.plain, c, r));
                if (group < 0) {
                  contradict++;
                  continue;
                }
              }
              const exp = cellName(rom, ram, col8, row8, group);
              if (exp === got) agree++;
              else contradict++;
            }
          }
          const far = farSprites(opened.plain, camX, (camY << 16) >> 16, dest);
          for (const at of far.drawnAt) {
            const kind = word(ram, at);
            let set = drawn.get(kind);
            if (!set) drawn.set(kind, (set = new Set()));
            set.add(at);
          }
          // Every record the game's own grid of squares holds.
          for (let i = 0; i < 32 * 32; i++) {
            if (word(ram, GRID + i * 4) !== 0xff) continue;
            const at = word(ram, GRID + i * 4 + 2);
            const kind = word(ram, at);
            if (kind === 0) continue;
            let set = seenKind.get(kind);
            if (!set) seenKind.set(kind, (set = new Set()));
            set.add(at);
          }
        }
      }
    }
  }
  const size = opened.wide.renderer!.outWidth + "x" + opened.wide.renderer!.outHeight;
  console.log("agree", agree, "contradict", contradict, "tall", tall, "ram", ramDiff, "mid", midDiff, "size", size);
  for (const kind of [...seenKind.keys()].sort((a, b) => a - b)) {
    console.log("kind", kind.toString(16), "records", seenKind.get(kind)!.size, "drawnOutside", drawn.get(kind)?.size ?? 0);
  }
  assert.equal(ramDiff, 0, "work RAM differs");
  assert.equal(midDiff, 0, "the middle differs");
  assert.equal(contradict, 0, `cells contradict ${contradict}, agree ${agree}`);
  assert.ok(agree > 0, "no cell could be compared");
  assert.ok(tall > 0, "the picture never grew up and down");
  assert.ok(opened.wide.renderer!.outHeight > 224 && opened.wide.renderer!.outWidth > 320, size);
  // Monsters, things on the floor and generators: each one is drawn when it lies outside the picture.
  for (const [kind, records] of [
    [0x0004, 63],
    [0x0020, 7],
    [0x8004, 12],
  ]) {
    assert.equal(seenKind.get(kind)!.size, records, "kind " + kind.toString(16));
    assert.equal(drawn.get(kind)!.size, records, "kind " + kind.toString(16) + " drawn outside");
  }
});
