// Shadowrun's area map: the rectangles and the picture are read from the ROM and a snapshot, the
// tracker shows only what the console's picture has been over, the plan draws whole pixels, and
// hired runners join the party list. The first tests use made-up memory. The rest need a
// ROM in the library (found by library.ts) and saved positions (local/states/shadowrun, or
// $SHADOWRUN_STATES); skipped without them. Buttons only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { GRAPHICS, RECTS, areaCells, areaPicture, areaRects, areaStamp, markKind, pictureBytes } from "../areamap.ts";
import { AREA, BLOCKS_GROUND, BLOCKS_UPPER, CAMERA_MAX_X, CAMERA_MAX_Y, CAMERA_X, CAMERA_Y, GRID_GROUND, ROW_BYTES } from "../map.ts";
import { AreaTracker, NAME, RECORD, partyViews, seenCells, seenRuns } from "../panels.ts";
import { MARGIN, UNSEEN, ZOOM_MAX_CELL, mapName, mapPixels, mapPlan, mapTitle, stepZoom } from "../companion/draw.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

const put16 = (b: Uint8Array, at: number, v: number) => {
  b[at] = (v >> 8) & 0xff;
  b[at + 1] = v & 0xff;
};
const put32 = (b: Uint8Array, at: number, v: number) => {
  put16(b, at, v >>> 16);
  put16(b, at + 2, v & 0xffff);
};
const name = (ram: Uint8Array, member: number, text: string) => {
  for (let k = 0; k < 10; k++) ram[RECORD + member * 0x100 + NAME + k] = text.padEnd(10).charCodeAt(k);
};

/**
 * A made-up area 16 blocks by 12 (512 x 384 pixels, 64 x 48 cells): every block of the ground is
 * block 1, whose 16 cells are tile 2 in colour line 0; tile 2 is colour 3 all over; colour 3 is
 * full red. Three rectangles: a solid one, a way in at (96..127, 64..95) and a terminal at
 * (448..479, 320..351). The camera is at (0, 0).
 */
function madeUp(): { rom: Uint8Array; ram: Uint8Array } {
  const rom = new Uint8Array(0xd0000);
  const ram = new Uint8Array(0x10000);
  name(ram, 0, "Tester");
  put16(ram, AREA, 7);
  put16(ram, CAMERA_X, 0);
  put16(ram, CAMERA_Y, 0);
  put16(ram, CAMERA_MAX_X, (512 - 272) * 16);
  put16(ram, CAMERA_MAX_Y, (384 - 224) * 16);
  put32(ram, BLOCKS_GROUND, 0x1000);
  put32(ram, BLOCKS_UPPER, 0x1000);
  put16(ram, ROW_BYTES, 32);
  for (let i = 0; i < 16 * 12; i++) put16(ram, GRID_GROUND + i * 2, 1);
  for (let i = 0; i < 16; i++) put16(rom, 0x1000 + 32 + i * 2, 0x0002);
  put32(ram, RECTS, 0x2000);
  [
    [0, 31, 0, 31, 0x7f],
    [96, 127, 64, 95, 0xc2],
    [448, 479, 320, 351, 0xdf],
  ].forEach((r, n) => {
    r.forEach((v, k) => {
      put16(rom, 0x2000 + n * 10 + k * 2, v);
    });
  });
  put16(rom, 0x2000 + 30, 0xffff);
  put32(ram, GRAPHICS, 0x3000);
  put32(rom, 0x3004, 0x3100);
  put16(rom, 0x3100 + 3 * 2, 0x000e);
  put32(rom, 0x3010, 0x3200);
  put32(rom, 0x3014, 2 * 32);
  put32(rom, 0x3018, 32);
  rom.fill(0x33, 0x3200, 0x3220);
  return { rom, ram };
}

test("the rectangles are read up to the end mark; ways in and terminals are told from solid things", () => {
  const { rom, ram } = madeUp();
  const list = areaRects(rom, ram);
  assert.deepEqual(
    list.map((r) => r.kind),
    [0x7f, 0xc2, 0xdf],
  );
  assert.deepEqual(list[1], { left: 96, right: 127, top: 64, bottom: 95, kind: 0xc2 });
  assert.deepEqual(
    list.map((r) => markKind(r.kind)),
    ["", "door", "terminal"],
  );
  assert.equal(markKind(3), "");
  assert.equal(markKind(0x80), "door"); // the way out of a building
  assert.equal(markKind(0x7e), "");
  // A record that points nowhere gives nothing.
  put32(ram, RECTS, 0);
  assert.deepEqual(areaRects(rom, ram), []);
});

test("the picture is the area's tiles in the area's colours, two samples a cell", () => {
  const { rom, ram } = madeUp();
  assert.deepEqual(areaCells(ram), { width: 64, height: 48 });
  const p = areaPicture(rom, ram);
  assert.equal(p.width, 128);
  assert.equal(p.height, 96);
  assert.equal(p.text.length, 128 * 96 * 2);
  const bytes = pictureBytes(p.text, p.width, p.height);
  assert.deepEqual(Array.from(bytes.subarray(0, 4)), [255, 0, 0, 255]);
  assert.deepEqual(Array.from(bytes.subarray(bytes.length - 4)), [255, 0, 0, 255]);
  // A changed block changes the stamp; the camera does not.
  const stamp = areaStamp(ram);
  put16(ram, CAMERA_X, 16 * 16);
  assert.equal(areaStamp(ram), stamp);
  put16(ram, GRID_GROUND + 6, 0);
  assert.notEqual(areaStamp(ram), stamp);
  // The cell with no block is black now.
  const again = pictureBytes(areaPicture(rom, ram).text, 128, 96);
  assert.deepEqual(Array.from(again.subarray(3 * 4 * 2 * 4, 3 * 4 * 2 * 4 + 3)), [0, 0, 0]);
});

test("seen cells go to runs and back", () => {
  const cells = new Uint8Array([0, 0, 1, 1, 1, 0, 1]);
  assert.equal(seenRuns(cells), "2,3,1,1");
  assert.equal(seenRuns(new Uint8Array([1, 0, 0])), "0,1", "a trailing unseen run is left out");
  assert.deepEqual(Array.from(seenCells("0,1", 3)), [1, 0, 0]);
  assert.deepEqual(Array.from(seenCells("2,3,1,1", 7)), Array.from(cells));
  assert.equal(seenRuns(new Uint8Array([1, 1])), "0,2");
  assert.deepEqual(Array.from(seenCells("0,2", 2)), [1, 1]);
  assert.deepEqual(Array.from(seenCells("junk", 3)), [0, 0, 0]);
});

test("the tracker shows what the console's picture has been over, and marks only there", () => {
  const { rom, ram } = madeUp();
  put16(ram, RECORD, 100 * 16);
  put16(ram, RECORD + 4, 80 * 16);
  const tracker = new AreaTracker(rom);
  let v = tracker.observe(ram);
  assert.equal(v.on, true);
  assert.equal(v.area, 7);
  // 272 x 224 pixels from (0, 0): 34 x 28 cells.
  assert.equal(v.seenCount, 34 * 28);
  const seen = seenCells(v.seen, v.width * v.height);
  assert.equal(seen[0], 1);
  assert.equal(seen[33], 1);
  assert.equal(seen[34], 0);
  assert.equal(seen[28 * 64], 0);
  assert.deepEqual(v.party, [{ x: 100, y: 80 }]);
  // The way in is in the picture; the terminal is not yet.
  assert.deepEqual(v.marks, [{ x: 112, y: 80, kind: "door", name: "" }]);
  assert.equal(v.picture.length, 128 * 96 * 2);
  // The camera moves to the far corner: the terminal shows, and what was seen stays.
  put16(ram, CAMERA_X, 240 * 16);
  put16(ram, CAMERA_Y, 160 * 16);
  v = tracker.observe(ram);
  assert.deepEqual(
    v.marks.map((m) => m.kind),
    ["door", "terminal"],
  );
  assert.ok(v.seenCount > 34 * 28);
  // Kept and read again in another session.
  const next = new AreaTracker(rom, tracker.record());
  assert.equal(next.observe(ram).seenCount, v.seenCount);
  // New map: only what the picture shows now.
  tracker.forget();
  assert.equal(tracker.observe(ram).seenCount, 34 * 28);
  // No game under way, or no area in memory: nothing.
  assert.equal(tracker.observe(new Uint8Array(0x10000)).on, false);
  assert.equal(tracker.observe(new Uint8Array(0)).on, false);
});

test("a hired runner's record joins the party list and the map only while it is in use", () => {
  const { rom, ram } = madeUp();
  assert.deepEqual(
    partyViews(ram).map((m) => m.name),
    ["Tester"],
  );
  name(ram, 1, "Runner");
  ram[RECORD + 0x100 + 0x4c] = 8;
  assert.equal(partyViews(ram).length, 1); // not in use
  ram[RECORD + 0x100 + 0x10] = 0x05;
  put16(ram, RECORD + 0x100, 60 * 16);
  put16(ram, RECORD + 0x104, 40 * 16);
  const party = partyViews(ram);
  assert.deepEqual(
    party.map((m) => m.name),
    ["Tester", "Runner"],
  );
  assert.equal(party[1].physical, 8);
  assert.deepEqual(new AreaTracker(rom).observe(ram).party, [
    { x: 0, y: 0 },
    { x: 60, y: 40 },
  ]);
  assert.deepEqual(partyViews(new Uint8Array(0x10000)), []);
});

test("the map is cut to what has been seen and drawn with whole pixels; too big for the room, it follows the player", () => {
  const { rom, ram } = madeUp();
  const v = new AreaTracker(rom).observe(ram);
  const seen = seenCells(v.seen, v.width * v.height);
  // Seen: 34 x 28 cells from the corner, and a margin right and below.
  let plan = mapPlan(v, seen, 800, 600);
  assert.deepEqual({ x0: plan.x0, y0: plan.y0, w: plan.w, h: plan.h }, { x0: 0, y0: 0, w: 34 + MARGIN, h: 28 + MARGIN });
  assert.equal(plan.samples, 2);
  assert.equal(plan.scale, Math.floor(Math.min(800 / (37 * 2), 600 / (31 * 2))));
  const pixels = mapPixels(v, seen, pictureBytes(v.picture, v.width * 2, v.height * 2), plan);
  assert.equal(pixels.length, 37 * 2 * 31 * 2 * 4);
  assert.deepEqual(Array.from(pixels.subarray(0, 3)), [255, 0, 0]);
  // The margin is not seen.
  assert.deepEqual(Array.from(pixels.subarray(34 * 2 * 4, 34 * 2 * 4 + 3)), UNSEEN);
  // A room too small for two samples a cell: one sample a cell.
  plan = mapPlan(v, seen, 60, 60);
  assert.equal(plan.samples, 1);
  assert.equal(plan.scale, 1);
  assert.deepEqual(Array.from(mapPixels(v, seen, pictureBytes(v.picture, v.width * 2, v.height * 2), plan).subarray(0, 3)), [255, 0, 0]);
  // Too small even for that: a window of the room's size.
  plan = mapPlan(v, seen, 20, 16);
  assert.deepEqual({ w: plan.w, h: plan.h, samples: plan.samples, scale: plan.scale }, { w: 20, h: 16, samples: 1, scale: 1 });
  assert.equal(mapName(v), "Area 7");
  assert.match(mapTitle(v), /^31% seen/);
});

test("the map zooms in round the player character, a drag's centre is kept inside what is seen, and zooming out returns to the fit", () => {
  const { rom, ram } = madeUp();
  const v = new AreaTracker(rom).observe(ram);
  const seen = seenCells(v.seen, v.width * v.height);
  const fit = mapPlan(v, seen, 800, 600);
  assert.equal(fit.zoomed, false);
  const fitCell = fit.samples * fit.scale;
  let zoom = stepZoom(v, seen, 800, 600, null, true);
  assert.ok(zoom && zoom.cell === fitCell * 2 && zoom.centre === null);
  let plan = mapPlan(v, seen, 800, 600, zoom);
  assert.equal(plan.zoomed, true);
  assert.equal(plan.samples * plan.scale, fitCell * 2);
  assert.ok(plan.w * plan.samples * plan.scale <= 800 && plan.h * plan.samples * plan.scale <= 600);
  // Round the player character, inside what is seen.
  const me = { x: v.party[0].x >> 3, y: v.party[0].y >> 3 };
  assert.ok(plan.x0 <= me.x && plan.x0 + plan.w > me.x && plan.y0 <= me.y && plan.y0 + plan.h > me.y);
  // A centre dragged far off is kept inside the box.
  plan = mapPlan(v, seen, 800, 600, { cell: zoom!.cell, centre: { x: 500, y: 500 } });
  assert.equal(plan.x0 + plan.w, 34 + MARGIN);
  assert.equal(plan.y0 + plan.h, 28 + MARGIN);
  // Bigger is capped; out again twice is the fit.
  zoom = stepZoom(v, seen, 800, 600, { cell: 1000, centre: null }, true);
  assert.ok(mapPlan(v, seen, 800, 600, zoom).samples * mapPlan(v, seen, 800, 600, zoom).scale <= ZOOM_MAX_CELL);
  zoom = stepZoom(v, seen, 800, 600, { cell: fitCell * 2, centre: null }, false);
  assert.equal(zoom, null);
});

test("the page's panels: the map first, kept between sessions, and New map empties it", () => {
  const { rom, ram } = madeUp();
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["map", "goals", "status", "taxi", "log", "notebook", "shops", "runners"],
  );
  const kept: Record<string, unknown> = {};
  const logic = pagePanels.open!({ rom, kept: {}, keep: (n, v) => void (kept[n] = v) });
  for (let i = 0; i < 8; i++) {
    put16(ram, CAMERA_X, i * 8 * 16);
    logic.observe(ram);
  }
  assert.equal(typeof kept["seen.json"], "string");
  const again = pagePanels.open!({ rom, kept, keep: () => {} });
  put16(ram, CAMERA_X, 240 * 16);
  assert.ok(again.observe(ram).map.seenCount > 34 * 28);
  again.act!({ forget: true });
  assert.equal(again.observe(ram).map.seenCount, 34 * 28);
});

const found = findGames().find((g) => g.known.game.id === "shadowrun");
const stateFile = (file: string) =>
  [process.env.SHADOWRUN_STATES, localPath("states/shadowrun")]
    .filter((d): d is string => !!d)
    .map((d) => join(d, file))
    .find((f) => existsSync(f));
const STREET = stateFile("sr_o2.state");
const INSIDE = stateFile("sr_ghouls.state");

function start(file: string): Genesis {
  const machine = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: drawWide, sound: false, battery: true });
  machine.restore(decodeState(new Uint8Array(readFileSync(file))) as MachineState);
  return machine;
}

for (const [what, file] of [
  ["the first area", STREET],
  ["a building", INSIDE],
] as const) {
  test(`in ${what} the picture made from the ROM is the one video memory gives, and the wide view fits`, {
    skip: !found ? "no ROM found" : !file ? "no saved state" : false,
    timeout: 120000,
  }, () => {
    const machine = start(file!);
    const rules = game.wideView!(machine);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    let area = 0;
    for (let i = 0; i < 120; i++) {
      machine.setButtons(0, i >= 60 ? buttonMask(i < 90 ? "Left" : "Down") : 0);
      rules.beforeFrame();
      machine.runFrame();
      if (rules.scene === "area") area++;
    }
    // The bigger picture came on within the wait and stayed on while walking.
    assert.ok(area >= 80, `wide view on for ${area} of 120 frames`);
    const fromRom = areaPicture(machine.rom, machine.ram);
    const colours = new Uint16Array(64);
    for (let i = 0; i < 64; i++) colours[i] = machine.vdp.cram[i] & 0x0eee;
    const fromVideo = areaPicture(machine.rom, machine.ram, machine.vdp.vram, colours);
    assert.ok(fromRom.width > 0);
    assert.equal(fromRom.text, fromVideo.text);
    // The game's list of rectangles ends where expected and holds solid things.
    const rects = areaRects(machine.rom, machine.ram);
    assert.ok(rects.length > 10 && rects.length < 400);
    assert.ok(rects.some((r) => r.kind === 0x7f));
    // The tracker: the player character stands inside what is seen.
    const v = new AreaTracker(machine.rom).observe(machine.ram);
    assert.equal(v.on, true);
    const seen = seenCells(v.seen, v.width * v.height);
    assert.equal(seen[(v.party[0].y >> 3) * v.width + (v.party[0].x >> 3)], 1);
  });
}

test("walking into a way in leaves the area's layout, with the walker inside its rectangle", {
  skip: !found ? "no ROM found" : !STREET ? "no saved state" : false,
  timeout: 120000,
}, () => {
  const machine = start(STREET!);
  const y = () => ((machine.ram[RECORD + 4] << 8) | machine.ram[RECORD + 5]) >> 4;
  const x = () => ((machine.ram[RECORD] << 8) | machine.ram[RECORD + 1]) >> 4;
  const rects = areaRects(machine.rom, machine.ram);
  // The way in above the start: walking up reaches it and the area's layout goes (a talk screen).
  const door = rects.find((r) => markKind(r.kind) === "door" && r.left <= x() && r.right >= x() && r.bottom < y());
  assert.ok(door, "a way in above the start");
  for (let i = 0; i < 300 && machine.vdp.reg[17] === 0x91; i++) {
    machine.setButtons(0, buttonMask("Up"));
    machine.runFrame();
  }
  assert.notEqual(machine.vdp.reg[17], 0x91);
  assert.ok(y() >= door!.top && y() <= door!.bottom + 9, `stopped at y ${y()}`);
});
