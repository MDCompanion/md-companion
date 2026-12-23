// QuackShot's wide view: the map reader follows the measured layout on invented work RAM (a byte
// per 256-pixel chunk, 32 a row; 16 x 16 metatile numbers per chunk; four entries per metatile;
// nothing outside the area, plane B repeated sideways); the guard wants the game's play state;
// and (with a local game file, skipped without it) buttons from power-on keep the console's picture
// through the title and the plane's map, then in Duckburg the picture grows, its middle is the
// console's pixel for pixel, work RAM stays equal to a plain machine's and far pieces are caught.

import { test } from "node:test";
import assert from "node:assert/strict";
import { waiting } from "../objects.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { DROP_AT, LAYER, MAIN_STATE, VBLANK_HANDLER, areaSize, cellEntry, inPlay, recordSane, wideView } from "../wideview.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function put32(mem: Uint8Array, at: number, value: number): void {
  put16(mem, at, value >>> 16);
  put16(mem, at + 2, value & 0xffff);
}

/** Work RAM with both records as the game sets them: an area 1,024 by 512 pixels for A, 512 by 256 for B. */
function records(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const at = [
    [0xfffb00, 0xff0000, 0xff5000, 1024 - 320, 512 - 224],
    [0xfffbc0, 0xff2800, 0xff5800, 512 - 320, 256 - 224],
  ];
  for (const layer of [0, 1]) {
    const rec = LAYER[layer];
    const [layout, chunks, metatiles, maxX, maxY] = at[layer];
    put16(ram, rec, maxX);
    put16(ram, rec + 8, maxY);
    put32(ram, rec + 0x10, layout);
    put32(ram, rec + 0x14, chunks);
    put32(ram, rec + 0x18, metatiles);
  }
  return ram;
}

test("the module offers a wide view and keeps its Tweaks", () => {
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
});

test("the map reader: chunk layout, chunks of metatile numbers, four entries per metatile", () => {
  const ram = records();
  assert.deepEqual(areaSize(ram, 0), [1024, 512]);
  assert.equal(recordSane(ram, 0), true);
  // Chunk (2, 1) of plane A is chunk number 3; its metatile (5, 7) is metatile 9.
  ram[0xfb00 + 1 * 32 + 2] = 3;
  ram[0x0000 + 3 * 256 + 7 * 16 + 5] = 9;
  for (let q = 0; q < 4; q++) put16(ram, 0x5000 + 9 * 8 + q * 2, 0x2100 + q);
  const cx = 2 * 32 + 5 * 2;
  const cy = 1 * 32 + 7 * 2;
  assert.equal(cellEntry(ram, 0, cx, cy), 0x2100, "top-left");
  assert.equal(cellEntry(ram, 0, cx + 1, cy), 0x2101, "top-right");
  assert.equal(cellEntry(ram, 0, cx, cy + 1), 0x2102, "bottom-left");
  assert.equal(cellEntry(ram, 0, cx + 1, cy + 1), 0x2103, "bottom-right");
  assert.equal(cellEntry(ram, 0, -1, 0), 0, "left of the area");
  assert.equal(cellEntry(ram, 0, 128, 0), 0, "right of the area");
  assert.equal(cellEntry(ram, 0, 0, 64), 0, "below the area");
  // Plane B repeats sideways past its 512 pixels.
  ram[0xfbc0] = 1;
  put16(ram, 0x5800 + 0, 0x0042);
  put16(ram, 0x5800 + 8, 0x0043);
  ram[0x2800 + 256] = 1;
  assert.equal(cellEntry(ram, 1, 0, 0), 0x0043);
  assert.equal(cellEntry(ram, 1, 64, 0), 0x0043, "one area to the right");
  assert.equal(cellEntry(ram, 1, -64, 0), 0x0043, "one area to the left");
  put32(ram, LAYER[0] + 0x14, 0x00a000);
  assert.equal(recordSane(ram, 0), false, "a pointer outside work RAM");
});

test("the guard: the game's play state and a 64 x 32 plane", () => {
  const machine = new Genesis(new Uint8Array(0x10000), { render: drawWide });
  machine.ram.set(records());
  const reg = machine.vdp.reg;
  reg[12] = 0x81;
  reg[16] = 0x01;
  put16(machine.ram, MAIN_STATE, 0x8005);
  put16(machine.ram, VBLANK_HANDLER, 1);
  assert.equal(inPlay(machine), true);
  put16(machine.ram, MAIN_STATE, 0x0008);
  assert.equal(inPlay(machine), false, "the pause menu");
  put16(machine.ram, MAIN_STATE, 0x0002);
  assert.equal(inPlay(machine), false, "the plane's map");
  put16(machine.ram, MAIN_STATE, 0x0005);
  put16(machine.ram, VBLANK_HANDLER, 3);
  assert.equal(inPlay(machine), false, "another interrupt handler");
  put16(machine.ram, VBLANK_HANDLER, 1);
  reg[16] = 0x11;
  assert.equal(inPlay(machine), false, "another plane size");
});

const found = findGames().find((g) => g.known.game.id === "quackshot");

/** From power-on: Start through the title and on the plane's map (Duckburg), then walk right, jumping and firing. */
function buttonsAt(frame: number): number {
  if (frame >= 600 && frame < 1500 && (frame - 600) % 155 < 5) return buttonMask("Start");
  if (frame < 1700) return 0;
  const k = ["Right"];
  if (frame % 50 < 12) k.push("C");
  if (frame % 16 < 3) k.push("B");
  return buttonMask(k);
}

test("buttons from power-on: the console's picture until Duckburg, then wider with the console's middle and the same work RAM", {
  skip: found ? false : "no QuackShot ROM found",
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  const rules = wideView(wide);
  rules.viewWidth = 424;
  rules.viewHeight = 224;
  let grown = 0;
  let checked = 0;
  let far = 0;
  for (let f = 0; f < 2600; f++) {
    rules.beforeFrame();
    if (rules.extraCount > 0) far++;
    const mask = buttonsAt(f);
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    if (f % 100 === 0)
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${f}`,
      );
    if (f < 1400) assert.equal(r.left + r.right + r.top + r.bottom, 0, `grew at frame ${f}`);
    if (r.outWidth > 320) {
      grown++;
      assert.equal(r.outWidth, 424);
      if (f % 10 === 0 && r.mapDrawn) {
        checked++;
        for (let y = 0; y < 224; y += 4) {
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[y * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}, ${x},${y}`);
          }
        }
      }
    }
  }
  assert.ok(grown > 800, `the wide view was on for ${grown} frames`);
  assert.ok(checked > 80, `${checked} frames compared`);
  assert.ok(far > 400, `far pieces caught in ${far} frames`);
  assert.ok(wideRenderer(wide)!.mapDrawn, "the margins come from the map at the end");
});

// Check the first frame of the actual sprite builder on a plain machine.
// X and Y below are world coordinates, including on the way back in Mexico.
for (const [name, frames] of [
  ["duckburg", [[180, 261, 528, 176, 4]]],
  [
    "mexico",
    [
      [350, 394, 640, 160, 5],
      [790, 844, 320, 208, 5],
    ],
  ],
  ["transylvania", [[350, 383, 672, 80, 1]]],
] as const) {
  const path = localPath("states/quackshot/" + name + ".state");
  test(name + ": waiting enemies meet the live sprites without gaps or duplicates", { skip: !found || !existsSync(path) }, () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
    const state = decodeState(readFileSync(path)) as ReturnType<Genesis["snapshot"]>;
    const wide = new Genesis(rom, { sound: true, render: drawWide });
    const plain = new Genesis(rom, { sound: true, render: drawWide });
    wide.restore(state);
    plain.restore(state);
    const rules = wideView(wide);
    rules.viewWidth = 640;
    const live: number[][] = [];
    plain.onExec(DROP_AT, (m) => {
      const object = m.cpu.r[8] & 0xffff;
      if (object < 0x9000 || object >= 0x9c00) return;
      const at = (m.cpu.r[10] - 6) & 0xffff;
      live.push([
        s16(m.ram, object + 16),
        ((m.cpu.r[0] << 16) >> 16) - 128 + u16(m.ram, 0x8524),
        u16(m.ram, at) - 128 + u16(m.ram, 0x8520),
        m.ram[at + 2],
        s16(m.ram, at + 4),
      ]);
    });
    let preview: number[][] = [];
    // The right tile numbers would still draw garbage if the art changed at spawn.
    const tiles = () =>
      preview.map(([, , size, attr]) => {
        const at = (attr & 0x7ff) * 32;
        return wide.vdp.vram.slice(at, at + ((size >> 2) + 1) * ((size & 3) + 1) * 32);
      });
    let earlyTiles: Uint8Array[] = [];
    for (let f = 0; f <= frames.at(-1)![1]; f++) {
      rules.beforeFrame();
      const keys = buttonMask([f >= 750 ? "Left" : "Right", ...(f % 50 < 12 ? ["C"] : []), ...(f % 16 < 3 ? ["B"] : [])]);
      plain.setButtons(0, keys);
      wide.setButtons(0, keys);
      const r = wideRenderer(wide)!;
      const p = wideRenderer(plain)!;
      let old: Genesis | undefined;
      for (const [early, handoff, x, y, n] of frames) {
        if (f < early || f > handoff) continue;
        const pieces: number[][] = [];
        for (let i = 0; i < rules.extraCount * 4; i += 4) {
          const [sx, sy, size, attr] = rules.extraEntry.subarray(i, i + 4);
          const wx = sx + rules.originX[0];
          const wy = sy + rules.originY[0];
          if (Math.abs(wx - x) < 24 && wy >= y - 48 && wy < y) pieces.push([wx, wy, size, attr]);
        }
        assert.equal(pieces.length, n, "piece count at " + f);
        const original = live.filter(([ox]) => ox === x).map((a) => a.slice(1));
        if (f === early) {
          assert.ok(Math.abs(x - rules.originX[0] - 160) > 273);
          preview = pieces;
          earlyTiles = tiles();
          // Render the same frame with only the original clipped pieces.
          old = new Genesis(rom, { sound: true, render: drawWide });
          old.restore(wide.snapshot());
          const previous = wideRenderer(old)!;
          previous.map = rules;
          previous.around = "map";
          previous.setView(160, 160, 0, 0);
          rules.extraCount -= n;
          old.runFrame();
          rules.extraCount += n;
          assert.ok(previous.mapDrawn);
        }
        assert.deepEqual(pieces, preview);
        if (f === handoff) assert.deepEqual(tiles(), earlyTiles);
        assert.deepEqual(original, f === handoff ? preview : []);
      }
      live.length = 0;
      plain.runFrame();
      wide.runFrame();
      if (old) {
        const previous = wideRenderer(old)!;
        assert.ok(
          r.pixels.some((v, i) => v !== previous.pixels[i]),
          "new pixels in the margin",
        );
      }
      if (r.mapDrawn && (f % 10 === 0 || old)) {
        assert.deepEqual(wide.ram, plain.ram);
        for (let row = 0; row < 224; row++) {
          const i = row * 640 + 160;
          assert.deepEqual(r.pixels.subarray(i, i + 320), p.pixels.subarray(row * 320, row * 320 + 320));
        }
      }
    }
    // Loading the landing again must not keep the just-built list.
    wide.restore(state);
    rules.beforeFrame();
    assert.equal(rules.extraCount, 0);
  });
}

test("the placement list skips spent pickups, occupied slots and defeated enemies in active columns", { skip: !found }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const ram = new Uint8Array(65536);
  const out = new Int16Array(80 * 4);
  // One row of five cells, a single item in column 4.
  put16(ram, 0x8000, 10);
  ram[0x8002] = 5;
  ram[0x8003] = 1;
  ram[0x8008] = 1;
  put16(ram, 0x800a, 2);
  const entry = 0x800d;
  ram[entry] = 0x20;
  ram[entry + 1] = 0x68;
  ram[entry + 2] = 0x84;
  ram[entry + 4] = 1;
  put16(ram, entry + 5, 96);
  put16(ram, entry + 7, 528);
  put16(ram, 0x8524, 90);
  const count = () => waiting(rom, ram, 640, out, 0);
  assert.ok(count() > 0);
  ram[entry + 3] = 1;
  assert.equal(count(), 0);
  ram[entry + 3] = 0;
  ram[entry + 4] = 0;
  assert.equal(count(), 0);
  ram[entry] = 0;
  ram[entry + 1] = 3;
  ram[entry + 2] = 1;
  put16(ram, 0x8f34, 1);
  assert.equal(count(), 4);
  put16(ram, 0x8524, 129);
  put16(ram, 0x852c, 128);
  assert.equal(count(), 0);
});
