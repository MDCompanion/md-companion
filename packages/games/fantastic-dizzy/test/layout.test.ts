// Fantastic Dizzy's area layouts from the ROM (layout.ts). With a ROM in the library (skipped without
// it): every area record but 44 unpacks, and every cell number in a layout names a cell the area
// has. With the saved positions as well (skipped without them; looked for in
// $DIZZY_STATES, local/states/fantastic-dizzy and local/runtime/dev): the part of plane A on
// screen equals the layout decoded from the ROM at the game's camera, cell for cell, in the
// treehouse village (area 1) and Dizzy's house (area 21), still and while Dizzy walks right.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { AREA } from "../companion.ts";
import { AREA_COUNT, AREA_ROWS, areaLayout, areaRecord, areaTiles, explode, tileWord } from "../layout.ts";
import type { AreaLayout } from "../layout.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as r16 } from "../../shared/bytes.ts";

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
const STATE_DIRS = [process.env.DIZZY_STATES, localPath("states/fantastic-dizzy"), localPath("runtime/dev")].filter(
  (d): d is string => !!d,
);
const stateFile = (name: string) => STATE_DIRS.map((d) => join(d, name)).find((p) => existsSync(p));
const POSITIONS = ["dizzy_village.state", "dizzy_house_key.state", "dizzy_area1_f2152.state", "dizzy_area21_f935.state"];
const havePositions = POSITIONS.every((n) => stateFile(n));

/** Work RAM: the camera's x in the area, and the width of the area loaded, in cells. */
const CAMERA_X = 0x8044;
const WIDTH = 0x8048;
const PLANE_A = 0xc000;

test("an Imploder block that is not there gives null; an area past the table has no record", () => {
  assert.equal(explode(new Uint8Array(64), 0), null);
  assert.equal(areaRecord(new Uint8Array(0x20000), AREA_COUNT), null);
  assert.equal(areaRecord(new Uint8Array(0x20000), -1), null);
});

test("every area's layout unpacks from the ROM and names only cells the area has", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const missing: number[] = [];
  for (let area = 0; area < AREA_COUNT; area++) {
    const l = areaLayout(rom, area);
    if (!l) {
      missing.push(area);
      continue;
    }
    assert.equal(l.cells.length, l.width * AREA_ROWS);
    assert.equal(l.otherLayers.length, 2);
    const cellCount = l.cellWords.length / 16;
    for (const c of l.cells) assert.ok(c < cellCount, `area ${area}: cell ${c} of ${cellCount}`);
    const t = areaTiles(l);
    assert.deepEqual([t.width, t.height], [l.width * 4, 24]);
  }
  assert.deepEqual(missing, [44]);
  const village = areaLayout(rom, 1)!;
  const house = areaLayout(rom, 21)!;
  assert.deepEqual([village.width, house.width], [78, 15]);
});

/** Plane A cells on screen that equal the decoded layout at the game's camera, of all on screen. */
function onScreen(m: Genesis, layout: AreaLayout): { same: number; all: number } {
  const cam = r16(m.ram, CAMERA_X);
  let same = 0;
  let all = 0;
  for (let tx = cam >> 3; tx <= (cam + 319) >> 3; tx++) {
    for (let ty = 0; ty < AREA_ROWS * 4; ty++) {
      const want = tileWord(layout, tx, ty);
      if (want === null) continue;
      all++;
      if (r16(m.vdp.vram, PLANE_A + ty * 128 + (tx & 63) * 2) === want) same++;
    }
  }
  return { same, all };
}

test("plane A on screen equals the layout decoded from the ROM, in two areas from four saved positions", {
  skip: (!found && "no ROM") || (!havePositions && "no saved positions"),
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const layouts = new Map<number, AreaLayout>();
  const seen = new Set<number>();
  for (const name of POSITIONS) {
    const m = new Genesis(rom, { sound: false });
    m.restore(decodeState(new Uint8Array(readFileSync(stateFile(name)!))) as MachineState);
    // Two of the positions were saved while the area was still loading: wait for its width.
    let settle = 0;
    for (; settle < 240; settle++) {
      const rec = areaRecord(rom, r16(m.ram, AREA));
      if (rec && r16(m.ram, WIDTH) === rec.width) break;
      m.runFrame();
    }
    for (let i = 0; i < 10; i++) m.runFrame();
    const area = r16(m.ram, AREA);
    if (!layouts.has(area)) layouts.set(area, areaLayout(rom, area)!);
    seen.add(area);
    const layout = layouts.get(area)!;
    const still = onScreen(m, layout);
    assert.equal(still.same, still.all, `${name}, area ${area}: ${still.same} of ${still.all} tiles`);
    // Walking right scrolls new columns in; they too come from the layout.
    for (let step = 0; step < 4; step++) {
      for (let i = 0; i < 40; i++) {
        m.setButtons(0, buttonMask("Right"));
        m.runFrame();
      }
      if (r16(m.ram, AREA) !== area) break;
      const moved = onScreen(m, layout);
      assert.equal(moved.same, moved.all, `${name} walking, area ${area}, camera ${r16(m.ram, CAMERA_X)}: ${moved.same} of ${moved.all}`);
    }
  }
  assert.deepEqual(
    [...seen].sort((a, b) => a - b),
    [1, 21],
  );
});
