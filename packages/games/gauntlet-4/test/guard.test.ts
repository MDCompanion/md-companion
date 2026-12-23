// The maze guard on three ways into play, and off on the title and in the attract maze.
// The checks are the ones map.test.ts names: built cells, the middle of the picture, work RAM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { cellName, floorGroup, mazeByte, planeName } from "../maze.ts";
import { CAMERA_X, MODE, mazeCamera, planeX } from "../wideview.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");

function isFloor(byte: number): boolean {
  return byte <= 3 || (byte >= 0x1b && byte <= 0x2b);
}

function list(idle: number, starts: number, gap: number, tail: [number, string][]): [number, string][] {
  const steps: [number, string][] = [[idle, ""]];
  for (let k = 0; k < starts; k++) steps.push([5, "Start"], [gap, ""]);
  return steps.concat(tail);
}

/**
 * The module test's list: six Starts, C, then two Starts. The idle is 1530, not 1500: the mode byte
 * follows the exact frame of the presses (2 frames moved it between 6 and 10), and 1526-1540 all give
 * 6.
 */
const MODULE = list(1530, 6, 195, [
  [5, "C"],
  [100, ""],
  [5, "Start"],
  [300, ""],
  [5, "Start"],
  [100, ""],
]);
/** A second list: a longer idle and wider gaps, then C and two Starts. */
const LEAD = list(1680, 6, 205, [
  [5, "C"],
  [115, ""],
  [5, "Start"],
  [115, ""],
  [5, "Start"],
  [700, ""],
]);
/** Down on the screen after three Starts, then Start and C. Idle 1380, not 1400: 1370-1389 give 7. */
const DOWN = list(1380, 3, 180, [
  [10, "Down"],
  [40, ""],
  [5, "Start"],
  [180, ""],
  [5, "C"],
  [200, ""],
]);

test("the guard is off on the title and through the attract maze", { skip: found ? false : "no Gauntlet IV ROM found" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom);
  let attractMatch = 0;
  let attractOn = 0;
  for (let i = 0; i < 3600; i++) {
    machine.runFrame();
    const on = mazeCamera(machine) >= 0;
    if (on) attractOn++;
    if (machine.frame === 2700) {
      const x = word(machine.ram, CAMERA_X);
      attractMatch = Math.abs(x - planeX(machine)) <= 4 && machine.ram[MODE] === 0 ? 1 : 0;
    }
  }
  assert.equal(machine.ram[MODE], 0);
  assert.equal(attractMatch, 1, "the attract maze's camera matches while the mode byte stays 0");
  assert.equal(attractOn, 0, "the guard turned on with no buttons");
});

test("three ways into play agree on cells, the middle and work RAM", { skip: found ? false : "no Gauntlet IV ROM found" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const ways: { name: string; steps: [number, string][]; mode: number }[] = [
    { name: "module", steps: MODULE, mode: 6 },
    { name: "lead", steps: LEAD, mode: 9 },
    { name: "down", steps: DOWN, mode: 7 },
  ];
  for (const way of ways) {
    const plain = new Genesis(rom, { render: drawWide });
    const wide = new Genesis(rom, { render: drawWide });
    plain.renderer!.spriteLimit = false;
    wide.renderer!.spriteLimit = false;
    const rules = game.wideView!(wide);
    // The panel where the game puts it, so the middle matches a plain machine (panel.test.ts covers the right edge).
    rules.panelAtRight = false;
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    let seen = -1;
    let play = 0;
    let agree = 0;
    let contradict = 0;
    let ramDiff = 0;
    let midDiff = 0;
    let byteAt = -1;
    const targets: string[] = [];
    let size = "";
    for (const [frames, button] of way.steps) {
      const mask = button ? buttonMask(button) : 0;
      for (let i = 0; i < frames; i++) {
        rules.beforeFrame();
        plain.setButtons(0, mask);
        wide.setButtons(0, mask);
        plain.runFrame();
        wide.runFrame();
        const camera = mazeCamera(plain);
        if (camera < 0) continue;
        if (seen < 0) {
          seen = plain.frame;
          byteAt = plain.ram[0xf1b6];
          assert.equal(plain.ram[MODE], way.mode, way.name);
        }
        play++;
        if (play <= 90) {
          if (!plain.ram.every((v, a) => v === wide.ram[a])) ramDiff++;
          const wr = wide.renderer!;
          const pr = plain.renderer!;
          for (let y = 0; y < 224; y++) {
            const a = (y + wr.top) * wr.outWidth + wr.left;
            const b = y * pr.outWidth;
            for (let x = 0; x < 320; x++) if (wr.pixels[a + x] !== pr.pixels[b + x]) midDiff++;
          }
          const ram = plain.ram;
          const camX = word(ram, CAMERA_X);
          const camY = word(ram, 0xe742);
          const px = planeX(plain);
          const py = plain.vdp.vsram[0] & 0x3ff;
          for (let sy = 0; sy + 8 <= 224; sy += 16) {
            for (let sx = 0; sx + 8 <= 216; sx += 16) {
              if ((camX + sx) >> 3 !== (px + sx) >> 3 || (camY + sy) >> 3 !== (py + sy) >> 3) continue;
              const col8 = (camX + sx) >> 3;
              const row8 = (camY + sy) >> 3;
              const byte = mazeByte(ram, col8 >> 1, row8 >> 1);
              const got = planeName(plain, col8, row8);
              let group = 0;
              if (isFloor(byte)) {
                group = floorGroup(rom, ram, col8 >> 1, row8 >> 1, (c, r) => planeName(plain, c, r));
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
        }
        if (way.name === "lead" && play === 600) {
          size = wide.renderer!.outWidth + "x" + wide.renderer!.outHeight;
          targets.push(...rules.pointer!().map((t) => t.kind + " " + t.x + "," + t.y));
        }
      }
    }
    console.log(
      way.name,
      "frame",
      seen,
      "byte",
      byteAt,
      "mode",
      way.mode,
      "play",
      play,
      "agree",
      agree,
      "contradict",
      contradict,
      "ram",
      ramDiff,
      "mid",
      midDiff,
      "size",
      size,
      targets.join(" "),
    );
    assert.ok(seen > 0, way.name + " never entered a maze");
    assert.ok(play >= 90, way.name);
    assert.equal(ramDiff, 0, way.name + " work RAM");
    assert.equal(midDiff, 0, way.name + " middle");
    assert.equal(contradict, 0, way.name + " cells contradict, agree " + agree);
    assert.ok(agree > 0, way.name);
    if (way.name === "lead") {
      assert.equal(size, "640x360");
      assert.ok(targets.length > 0, "no pointer targets");
    }
  }
});
