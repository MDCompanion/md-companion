// Desert Strike's object records (objects.ts): with a ROM in the library (found by library.ts, skipped
// without it), on the flight the panels' test uses, reached by buttons from power-on. The
// structures stamped from the records are what the game's own plane holds, cell for cell, over the
// console's picture; the map's key carries the game's own names with counts from the records.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { DESERT_LEVEL, wideView } from "../module.ts";
import { worldOrigin } from "../level.ts";
import { DESERT_OBJECTS, readMapList, readStructures, readThings, stamp, tileBase } from "../objects.ts";
import { DESERT_STATUS, strikeViews } from "../panels.ts";
import { drawLevel, legendRows, markLook } from "../companion/draw.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const FLIGHT: [number, string][] = [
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
];
const found = findGames().find((g) => g.known.game.id === "desert-strike");

test("without a level in play the records read as none", () => {
  const ram = new Uint8Array(0x10000);
  const rom = new Uint8Array(0x100000);
  assert.deepEqual(readStructures(ram, rom, DESERT_OBJECTS), []);
  assert.deepEqual(readThings(ram, rom, DESERT_OBJECTS), []);
  assert.deepEqual(readMapList(rom, DESERT_OBJECTS, 0), []);
  const v = strikeViews(rom, DESERT_STATUS, DESERT_LEVEL)(ram);
  assert.equal(v.map.legend, undefined);
});

test("in flight: the structures from the records are the game's own plane, and the key counts them", {
  skip: found ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide });
  const rules = wideView(m);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  for (const [frames, button] of FLIGHT)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button) : 0);
      m.runFrame();
    }
  const structures = readStructures(m.ram, rom, DESERT_OBJECTS);
  const things = readThings(m.ram, rom, DESERT_OBJECTS);
  assert.equal(structures.length, 142);
  assert.equal(things.length, 197);
  // Every cell of the console's picture, on each of 120 frames flying on: plane A against the stamps.
  let same = 0;
  let filled = 0;
  for (let f = 0; f < 120; f++) {
    rules.beforeFrame();
    m.setButtons(0, buttonMask("Up"));
    m.runFrame();
    const level = { width: 768, height: 384 };
    const cells = new Int32Array(level.width * level.height);
    for (const s of readStructures(m.ram, rom, DESERT_OBJECTS)) {
      const base = tileBase(m.ram, rom, DESERT_OBJECTS, s.piece);
      if (s.present && base >= 0) stamp(cells, level.width, level.height, rom, s, base);
    }
    const o = worldOrigin(m, DESERT_LEVEL);
    const plane = (m.vdp.reg[2] & 0x38) << 10;
    for (let sy = 1; sy < 27; sy++)
      for (let sx = 1; sx < 39; sx++) {
        const wx = (o.x + sx * 8) >> 3;
        const wy = (o.y + sy * 8) >> 3;
        let e = word(m.vdp.vram, plane + ((wy & 63) * 64 + (wx & 63)) * 2);
        if ((e & 0x7ff) === DESERT_OBJECTS.fixedBase) e = 0; // the game's blank
        assert.equal(cells[wy * level.width + wx], e, `cell ${wx},${wy} on frame ${m.frame}`);
        same++;
        if (e) filled++;
      }
  }
  assert.equal(same, 120 * 26 * 38);
  assert.ok(filled > 1000, `structures were on screen (${filled} cells)`);
  assert.equal(rules.scene, "flight");
  // The wide view gives those cells for the other plane, and the game's blank tile elsewhere (not tile 0).
  assert.equal(rules.tile(0, -1, -1), DESERT_OBJECTS.fixedBase);
  let stamped = 0;
  for (const s of structures) if (rules.tile(0, s.cellX + 4, s.cellY + 3) !== DESERT_OBJECTS.fixedBase) stamped++;
  assert.ok(stamped > 10, `structures near enough to have their tiles loaded (${stamped})`);

  // The key: the game's own list for campaign 1, with counts from the records.
  const v = strikeViews(rom, DESERT_STATUS, DESERT_LEVEL)(m.ram);
  const legend = v.map.legend!;
  assert.deepEqual(JSON.parse(JSON.stringify(v)), v, "JSON-safe");
  assert.deepEqual(
    legend.filter((l) => l.mission > 0).map((l) => l.mission),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual([legend[0].type, legend[0].total, legend[0].left], ["goal", 2, 2], "both radar sites stand");
  const by = (type: string) => legend.filter((l) => l.type === type).map((l) => l.total);
  assert.deepEqual(by("fuel"), [11]);
  assert.deepEqual(by("ammo"), [7]);
  assert.deepEqual(by("armour"), [3]);
  assert.deepEqual(by("people"), [15]);
  assert.deepEqual(by("landing"), [1]);
  assert.deepEqual(by("enemy"), [9, 10, 26]);
  assert.equal(
    v.map.marks!.length,
    legend.reduce((n, l) => n + l.total, 0),
  );
  for (const [line, x, y] of v.map.marks!)
    assert.ok(line < legend.length && x >= 0 && y >= 0 && x <= v.map.width * 10 && y <= v.map.height * 10);
  // Missions first in the list the panels show; every line has a look; the map draws into a stand-in.
  const rows = legendRows(v.map);
  assert.equal(rows.length, legend.length);
  assert.equal(rows[0].text.startsWith("1. "), true);
  assert.equal(rows[0].count, "2");
  // The game's own tags (pause.ts) name every mission's targets: the power station, the two air fields' 18 planes and buildings.
  assert.equal(rows[1].count, "1");
  assert.deepEqual(
    legend.filter((l) => l.mission > 0).map((l) => l.total),
    [2, 1, 18, 2, 2],
  );
  for (let i = 0; i < legend.length; i++) assert.ok(markLook(legend, i).colour);
  let drawn = 0;
  const ctx = new Proxy(
    {},
    { get: (_t, name) => (name === "fill" || name === "fillRect" ? () => void drawn++ : () => {}), set: () => true },
  ) as unknown as CanvasRenderingContext2D;
  drawLevel(ctx, v.map, 4);
  assert.ok(drawn > v.map.squares.length + 100, "squares and marks drawn");
});

test("the take-off: the picture is wide from the flight's first frame, and the ship sailing off on its own plane is whole in the margins", {
  skip: found ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide });
  const rules = wideView(m);
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  const state = () => word(m.ram, 0x1a20);
  let narrow = 0;
  let apart = 0;
  let cells = 0;
  // To the frigate, the lift-off, and the ship sailing out of the picture.
  for (const [frames, button] of [...FLIGHT.slice(0, 8), [600, ""] as [number, ""]])
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      m.setButtons(0, button ? buttonMask(button) : 0);
      m.runFrame();
      if (state() === 0) continue;
      if (!rules.ready()) narrow++;
      if (rules.originX[0] === rules.originX[1] && rules.originY[0] === rules.originY[1]) continue;
      apart++;
      if (m.frame % 20) continue;
      // Plane A as the console shows it against what the margins are drawn from, at that plane's own place.
      const plane = (m.vdp.reg[2] & 0x38) << 10;
      for (let sy = 1; sy < 27; sy++)
        for (let sx = 1; sx < 39; sx++) {
          const wx = (rules.originX[0] + sx * 8) >> 3;
          const wy = (rules.originY[0] + sy * 8) >> 3;
          const e = word(m.vdp.vram, plane + ((wy & 63) * 64 + (wx & 63)) * 2);
          if ((e & 0x7ff) === DESERT_OBJECTS.fixedBase) continue;
          assert.equal(rules.tile(0, wx, wy), e, `cell ${wx},${wy} on frame ${m.frame}`);
          cells++;
        }
    }
  assert.ok(narrow <= 2, `${narrow} frames of flight at the console's width`);
  assert.ok(apart > 600, `the ship's plane moved by itself for ${apart} frames`);
  assert.ok(cells > 2000, `the ship's cells were compared (${cells})`);
});
