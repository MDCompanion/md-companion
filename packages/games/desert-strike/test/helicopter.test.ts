// The helicopter's arrow on the Strike games' level map (panels.ts readHelicopter and mapAngle,
// companion/draw.ts drawArrow). With invented memory: the place and the facing come from the
// helicopter's position record, and the arrow's angle follows the facing. With the ROMs in the library
// (found by library.ts, skipped without them), in flight reached by buttons from power-on and then
// flown round by the pad: the marked point is under the helicopter's shadow on every frame, while
// the picture's middle is as much as two squares from it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { DESERT_LEVEL } from "../module.ts";
import { JUNGLE_LEVEL } from "../../jungle-strike/module.ts";
import { JUNGLE_STATUS } from "../../jungle-strike/panels.ts";
import { signedWord, worldOrigin } from "../level.ts";
import type { StrikeFacts } from "../level.ts";
import { DESERT_STATUS, LevelBook, mapAngle, readHelicopter, strikeViews } from "../panels.ts";
import type { LevelView } from "../panels.ts";
import { arrowLength, drawLevel } from "../companion/draw.ts";
import { arrowPoints } from "../../shared/arrow.ts";

const put = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));
const putLong = (ram: Uint8Array, at: number, v: number) => (put(ram, at, (v >>> 16) & 0xffff), put(ram, at + 2, v & 0xffff));

/** Work RAM with a helicopter object at $FF8000 whose position record is at $FF9000. */
function invented(facts: StrikeFacts, x: number, y: number, facing: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const f = facts.helicopter!;
  putLong(ram, f.pointer, 0xff8000);
  putLong(ram, 0x8000 + f.record, 0xff9000);
  for (const [at, v] of [
    [0, x],
    [4, y],
    [8, 20],
    [12, facing],
  ])
    putLong(ram, 0x9000 + at, Math.round(v * 65536) >>> 0);
  return ram;
}

test("the helicopter's place and facing come from its position record, not from the camera", () => {
  for (const facts of [DESERT_LEVEL, JUNGLE_LEVEL]) {
    const ram = invented(facts, 2340.5, 919.25, 0);
    // A camera that looks somewhere else changes nothing.
    put(ram, facts.cameraX, 100);
    put(ram, facts.cameraY, 100);
    assert.deepEqual(readHelicopter(ram, facts), { x: 2340.5, y: 919.25, height: 20, facing: 0 });
    // No helicopter object yet (the pointer is 0 before the first flight), or no record in work RAM.
    assert.equal(readHelicopter(new Uint8Array(0x10000), facts), null);
    putLong(ram, 0x8000 + facts.helicopter!.record, 0x00012345);
    assert.equal(readHelicopter(ram, facts), null);
  }
  assert.equal(readHelicopter(new Uint8Array(0x10000), { ...DESERT_LEVEL, helicopter: undefined }), null);
});

test("the arrow's angle follows the facing value: 16 units a turn in Desert Strike, 256 in Jungle Strike, kept or not within one turn", () => {
  for (const facts of [DESERT_LEVEL, JUNGLE_LEVEL]) {
    const turn = facts.helicopter!.turn;
    const angle = (units: number) => mapAngle(readHelicopter(invented(facts, 500, 500, units), facts)!.facing);
    // East, south, west, north: a quarter turn each.
    assert.deepEqual([0, turn / 4, turn / 2, (turn * 3) / 4].map(angle), [0, 90, 180, 270]);
    // The game does not keep the number within one turn: it runs below 0 and past a whole turn.
    assert.equal(angle(-turn / 4), 270);
    assert.equal(angle(turn + turn / 4), 90);
    assert.equal(angle(-turn * 3), 0);
    // Between the four the map's angle is flatter than the facing: the ground is drawn half as high as wide.
    assert.deepEqual([turn / 8, (turn * 3) / 8, (turn * 5) / 8, (turn * 7) / 8].map(angle), [27, 153, 207, 333]);
    // It only ever grows with the facing over a whole turn.
    let last = -1;
    for (let i = 0; i < 64; i++) {
      const a = angle((turn * i) / 64);
      assert.ok(a > last, `facing ${i}/64 of a turn`);
      last = a;
    }
  }
});

test("the arrow is drawn with its tip on the helicopter, pointing along the angle, black with a light edge", () => {
  for (const angle of [0, 27, 90, 180, 270, 333]) {
    const [tip, left, notch, right] = arrowPoints(100, 50, angle, 20);
    assert.deepEqual(tip, [100, 50]);
    // The notch lies straight behind the tip; the barbs are as far back as the arrow is long, either side.
    const back = (Math.atan2(tip[1] - notch[1], tip[0] - notch[0]) * 180) / Math.PI;
    assert.equal((Math.round(back) + 360) % 360, angle);
    assert.ok(Math.abs(Math.hypot(tip[0] - notch[0], tip[1] - notch[1]) - 14) < 1e-9);
    const middle = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
    assert.ok(Math.abs(Math.hypot(tip[0] - middle[0], tip[1] - middle[1]) - 20) < 1e-9);
    assert.ok(Math.abs(Math.hypot(left[0] - right[0], left[1] - right[1]) - 15) < 1e-9);
  }
  assert.equal(arrowLength(2), 14, "never too small to read");
  assert.equal(arrowLength(10), 40);
  // On the map: one black shape filled at the helicopter's point, edged in a light colour.
  const v: LevelView = { on: true, campaign: 1, width: 4, height: 2, squares: "11113333", at: { x: 25, y: 10, angle: 90 } };
  const paths: { points: [number, number][]; fill: string; stroke: string }[] = [];
  let points: [number, number][] = [];
  const style: Record<string, unknown> = {};
  let stroked = "";
  const ctx = new Proxy(
    {},
    {
      get: (_t, key) =>
        key === "beginPath"
          ? () => (points = [])
          : key === "moveTo" || key === "lineTo"
            ? (x: number, y: number) => points.push([x, y])
            : key === "stroke"
              ? () => (stroked = String(style.strokeStyle))
              : key === "fill"
                ? () => paths.push({ points, fill: String(style.fillStyle), stroke: stroked })
                : key in style
                  ? style[key as string]
                  : () => {},
      set: (_t, key, value) => ((style[key as string] = value), true),
    },
  ) as unknown as CanvasRenderingContext2D;
  drawLevel(ctx, v, 10);
  assert.equal(paths.length, 1);
  assert.equal(paths[0].fill, "#000000");
  assert.equal(paths[0].stroke, "#f4f6fa");
  assert.deepEqual(paths[0].points[0], [25, 10], "the tip, at 2.5 squares across and 1 down");
  assert.ok(
    paths[0].points.slice(1).every(([, y]) => y < 10),
    "facing south, the rest of the arrow is north of the tip",
  );
  // No helicopter, no arrow.
  paths.length = 0;
  drawLevel(ctx, { ...v, at: null }, 10);
  assert.equal(paths.length, 0);
});

const FLIGHTS: [string, StrikeFacts, typeof DESERT_STATUS, [number, string][]][] = [
  [
    "desert-strike",
    DESERT_LEVEL,
    DESERT_STATUS,
    [
      [400, ""],
      [10, "Start"],
      [290, ""],
      [10, "Start"],
      [290, ""],
      [10, "Start"],
      [600, ""],
      [20, "Up"],
      [880, ""],
      [24, "Right"],
      [176, ""],
      [1000, "Up"],
      [500, ""],
    ],
  ],
  [
    "jungle-strike",
    JUNGLE_LEVEL,
    JUNGLE_STATUS,
    [
      [1500, ""],
      [10, "Start"],
      [600, ""],
      [10, "Start"],
      [600, ""],
      [10, "Start"],
      [600, ""],
      [10, "Start"],
      [1200, ""],
      [100, "Up"],
    ],
  ],
];

for (const [id, facts, status, flight] of FLIGHTS) {
  const found = findGames().find((g) => g.known.game.id === id);
  test(`${id}: flown round by the pad, the marked point is under the helicopter's shadow; the picture's middle is not`, {
    skip: found ? false : `no ${id} ROM found`,
  }, () => {
    const rom = new Uint8Array(readFileSync(found!.path));
    const m = new Genesis(rom);
    const press = (frames: number, button: string, each?: () => void) => {
      for (let i = 0; i < frames; i++) {
        m.setButtons(0, button ? buttonMask(button as Parameters<typeof buttonMask>[0]) : 0);
        m.runFrame();
        each?.();
      }
    };
    for (const [frames, button] of flight) press(frames, button);
    const views = strikeViews(rom, status, facts);
    const turnFrames = facts.helicopter!.turn === 16 ? 23 : 16;
    let frames = 0;
    let far = 0;
    let worst = 0;
    const angles = new Set<number>();
    const check = () => {
      const h = readHelicopter(m.ram, facts);
      assert.ok(h, "the helicopter is read");
      assert.equal(h.height, 20, "flying at its one height");
      // Where the game's picture shows that ground point.
      const o = worldOrigin(m, facts);
      const sx = h.x - o.x;
      const sy = h.y - o.y;
      // The game's sprite table: a shadow is a sprite behind the planes' high cells (priority bit clear).
      const vdp = m.vdp;
      const table = (vdp.reg[5] & 0x7e) << 9;
      let under = false;
      for (let i = 0, n = 0; n < 80; n++) {
        const at = table + i * 8;
        const y = (((vdp.vram[at] << 8) | vdp.vram[at + 1]) & 0x3ff) - 128;
        const x = (((vdp.vram[at + 6] << 8) | vdp.vram[at + 7]) & 0x1ff) - 128;
        const w = (((vdp.vram[at + 2] >> 2) & 3) + 1) * 8;
        const hgt = ((vdp.vram[at + 2] & 3) + 1) * 8;
        const low = (vdp.vram[at + 4] & 0x80) === 0;
        if (low && sx >= x - 8 && sx < x + w + 8 && sy >= y - 8 && sy < y + hgt + 8) under = true;
        i = vdp.vram[at + 3] & 0x7f;
        if (i === 0) break;
      }
      assert.ok(under, `frame ${frames}: a shadow at (${sx.toFixed(0)}, ${sy.toFixed(0)}) of the picture`);
      // The panel marks that point, to a tenth of a square, with the facing's angle.
      const at = views(m.ram).map.at;
      assert.deepEqual(at, { x: Math.round(h.x / 6.4), y: Math.round(h.y / 6.4), angle: mapAngle(h.facing) });
      angles.add(at!.angle);
      // The picture's middle, for comparison.
      const mx = signedWord(m.ram, facts.cameraX) + facts.offsetX + 160;
      const my = signedWord(m.ram, facts.cameraY) + facts.offsetY + 112;
      const d = Math.hypot(mx - h.x, my - h.y);
      worst = Math.max(worst, d);
      if (d > 64) far++;
      frames++;
    };
    // Nine legs: a turn to the left, then straight on, round more than a whole turn.
    for (let leg = 0; leg < 9; leg++) {
      press(turnFrames, "Left", check);
      press(60, "Up", check);
      press(20, "", check);
    }
    assert.ok(far > frames / 2, `the picture's middle was over a square from the helicopter on ${far} of ${frames} frames`);
    assert.ok(worst > 96 && worst < 160, `at worst ${worst.toFixed(0)} pixels`);
    assert.ok(angles.size > 16, `the arrow turned through ${angles.size} angles`);
  });
}

const desert = findGames().find((g) => g.known.game.id === "desert-strike");
test("desert-strike: the shore's land is land on the map, though it lies in the same pieces as the sea", {
  skip: desert ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(desert!.path));
  // Campaign 1 (the campaign word is 0); no helicopter, so no arrow.
  const map = new LevelBook(rom, DESERT_LEVEL).observe(new Uint8Array(0x10000));
  assert.equal(map.at, null);
  assert.equal(map.on, true);
  const count = (c: string) => map.squares.split(c).length - 1;
  assert.deepEqual([count("0"), count("1"), count("2"), count("3")], [0, 1146, 72, 3390]);
  const square = (x: number, y: number) => map.squares[y * map.width + x];
  // Along the flight from the ship to the first land: open sea, then land from the shore on. The
  // squares from (27, 23) to (31, 19) are in word-format pieces, as the sea is.
  assert.equal(square(20, 30), "1");
  assert.equal(square(25, 25), "1");
  for (const [x, y] of [
    [27, 23],
    [28, 22],
    [29, 21],
    [30, 20],
    [31, 19],
    [32, 18],
  ])
    assert.equal(square(x, y), "3", `square ${x}, ${y}`);
  // Each row is sea, then at most a few coast squares, then land: one shore line, no steps of whole pieces.
  for (let y = 0; y < map.height; y++) assert.match(map.squares.slice(y * map.width, (y + 1) * map.width), /^1*2{0,3}3+$/, `row ${y}`);
});

test("desert-strike: before take-off on the frigate, the sea-scroll drift is undone so the arrow stays still", () => {
  const p = DESERT_LEVEL.helicopter!.parked!;
  const ram = invented(DESERT_LEVEL, 713, 1896.5, 10);
  put(ram, p.stateAt, p.state);
  put(ram, p.timer, 0x28a); // 374 ticks into the 1024-tick cycle: (-187, -93.5) drift
  const parked = readHelicopter(ram, DESERT_LEVEL)!;
  assert.equal(parked.x, 900);
  assert.equal(parked.y, 1990);
  // While the ship sails away (state 10) the same undoing holds until the scroll wraps; after the
  // wrap, and in flight (state 14), the raw position record is returned unchanged.
  put(ram, p.stateAt, p.sailing!);
  assert.equal(readHelicopter(ram, DESERT_LEVEL)!.x, 900);
  assert.equal(readHelicopter(ram, DESERT_LEVEL, true)!.x, 713);
  put(ram, p.stateAt, 14);
  const flying = readHelicopter(ram, DESERT_LEVEL)!;
  assert.equal(flying.x, 713);
  assert.equal(flying.y, 1896.5);
});

test("desert-strike: pressing nothing on the frigate at campaign start keeps the map arrow still across a full wrap", {
  skip: desert ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(desert!.path));
  const m = new Genesis(rom, { render: false });
  const views = strikeViews(rom, DESERT_STATUS, DESERT_LEVEL);
  const start: [number, string][] = [
    [400, ""],
    [10, "Start"],
    [290, ""],
    [10, "Start"],
    [290, ""],
    [10, "Start"],
  ];
  for (const [n, b] of start) {
    for (let i = 0; i < n; i++) {
      m.setButtons(0, b ? buttonMask(b as Parameters<typeof buttonMask>[0]) : 0);
      m.runFrame();
    }
  }
  let first: { x: number; y: number; angle: number } | null = null;
  let checked = 0;
  // 1,200 idle frames covers the 1,024-tick sea-scroll cycle and its wrap back to the frigate.
  for (let i = 0; i < 1200; i++) {
    m.setButtons(0, 0);
    m.runFrame();
    const at = views(m.ram, i).map.at;
    if (!at) continue;
    if (!first) first = at;
    assert.deepEqual(at, first, `idle frame ${i}: arrow stayed on the frigate`);
    checked++;
  }
  assert.ok(checked > 1100, `checked ${checked} frames on the frigate`);
});
