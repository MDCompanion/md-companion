// Might and Magic II: the place index, the world map's layout, the skills check, the place notes'
// reveal levels and the calendar. Made-up memory only: no ROM and no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Automap, PARTY, RECORD_BYTES, areaOf, calendarOf, routeTo, walkableGround } from "../panels.ts";
import {
  PLACES,
  PLACE_NOTES,
  SECTOR_GRID,
  WORLD_SKILLS,
  isSector,
  notesLevel,
  placeName,
  placeNotes,
  sectorAt,
  sectorNeighbour,
} from "../places.ts";
import { calendarView, drawWorld, hereView, skillsCheck, worldPixel, worldView } from "../world.ts";

/** A made-up snapshot: the party at x, y of an area, every square the same byte, two members. */
function ram(
  area: number,
  x: number,
  y: number,
  cell = 0x00,
  skills: number[][] = [
    [0, 0],
    [0, 0],
  ],
  ages = [18, 18],
): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0xf3a2] = area;
  r[0xf3a4] = x;
  r[0xf3a6] = y;
  r[0xf3b4] = "N".charCodeAt(0);
  r.fill(cell || 0x55, 0xf422, 0xf422 + 256);
  ["Ann", "Bob"].forEach((name, i) => {
    const base = PARTY + i * RECORD_BYTES;
    r[base] = name.length;
    for (let k = 0; k < name.length; k++) r[base + 1 + k] = name.charCodeAt(k);
    r[base + 0x26] = ages[i];
    // A member's two skills are the two halves of +$55, the first learned in the low half.
    r[base + 0x55] = skills[i][0] | (skills[i][1] << 4);
  });
  // The calendar: era 9, day 3 of the year 900.
  r[0xfea5] = 9;
  r[0xfe7c + 19] = 3;
  r[0xfe90 + 18] = 0x03;
  r[0xfe90 + 19] = 0x84;
  return r;
}

test("the place index names all 60 areas", () => {
  assert.equal(PLACES.length, 60);
  assert.equal(placeName(0), "Middlegate");
  assert.equal(placeName(11), "Sector C2");
  assert.equal(placeName(7), "Sector C1");
  assert.equal(placeName(10), "Sector B2");
  assert.equal(placeName(17), "Cavern under Middlegate");
  assert.equal(placeName(59), "Castle Xabran");
  assert.equal(placeName(77), "Area 77");
  assert.equal(PLACES.filter((p) => p.kind === "town").length, 5);
  assert.equal(PLACES.filter((p) => p.kind === "sector").length, 20);
  assert.equal(PLACES.filter((p) => p.kind === "cavern").length, 16);
  assert.equal(new Set(PLACES.map((p) => p.name)).size, 60, "no name twice");
  // The area is a byte: the byte after it is not part of the number.
  const r = ram(11, 7, 3);
  r[0xf3a3] = 0x7f;
  assert.equal(areaOf(r), 11);
});

test("the 20 sectors lie five wide and four deep, A1 in the north-west", () => {
  assert.equal(SECTOR_GRID.flat().length, 20);
  assert.equal(new Set(SECTOR_GRID.flat()).size, 20);
  for (const area of SECTOR_GRID.flat()) assert.equal(isSector(area), true);
  assert.deepEqual(sectorAt(5), { col: 0, row: 0, label: "A1" });
  assert.deepEqual(sectorAt(11), { col: 2, row: 1, label: "C2" });
  assert.deepEqual(sectorAt(40), { col: 4, row: 3, label: "E4" });
  assert.equal(sectorAt(0), null);
  for (const area of SECTOR_GRID.flat()) assert.equal(placeName(area), `Sector ${sectorAt(area)!.label}`);
  // As walked: north of C2 is C1, west of it B2. The wrap is from public notes.
  assert.equal(sectorNeighbour(11, "N"), 7);
  assert.equal(sectorNeighbour(11, "W"), 10);
  assert.equal(sectorNeighbour(11, "S"), 14);
  assert.equal(sectorNeighbour(11, "E"), 34);
  assert.equal(sectorNeighbour(5, "W"), 33);
  assert.equal(sectorNeighbour(5, "N"), 15);
});

test("the world map draws each sector from the squares stood on, the party marked", () => {
  const map = new Automap();
  map.observe(ram(11, 7, 3, 0x1a));
  map.observe(ram(11, 7, 4, 0x1a));
  map.observe(ram(7, 3, 0, 0x8a));
  assert.equal(worldView(map, "with", "off").on, false, "no Cartographer, no map, as the original game");
  assert.equal(worldView(map, "off", "off").on, false);
  const v = worldView(map, "always", "off");
  assert.equal(v.on, true);
  assert.equal(v.sectors.length, 20);
  assert.deepEqual(v.sectors.map((s) => s.label).slice(0, 6), ["A1", "B1", "C1", "D1", "E1", "A2"]);
  const c2 = v.sectors.find((s) => s.label === "C2")!;
  assert.equal(c2.cells.filter((c) => c >= 0).length, 2);
  assert.equal(c2.cells[3 * 16 + 7], 0x1a);
  assert.deepEqual(v.party, { area: 7, x: 3, y: 0, facing: "N" });
  assert.equal(v.where, "Sector C1");
  // Ways in show once the party has stood on or next to them: Middlegate at C2 7,3.
  assert.deepEqual(
    v.marks.map((m) => [m.area, m.x, m.y, m.mark]),
    [[11, 7, 3, "town"]],
  );
  assert.ok(worldView(map, "always", "full").marks.length > 10, "Full shows every way in");
  // The picture: 80 by 64 squares, north up. C1 3,0 is the bottom row of the top band; C2 7,3 below it.
  const p = drawWorld(v, 4);
  assert.equal(p.width, 320);
  assert.equal(p.height, 256);
  assert.deepEqual(worldPixel(2, 0, 3, 0, 4), { left: 140, top: 60 });
  assert.deepEqual(worldPixel(2, 1, 7, 3, 4), { left: 156, top: 112 });
  const at = (left: number, top: number) => Array.from(p.rgba.subarray((top * 320 + left) * 4, (top * 320 + left) * 4 + 3));
  assert.deepEqual(at(141, 61), [255, 255, 255], "the party's square is white");
  assert.deepEqual(at(157, 113), [0xff, 0xe0, 0x66], "the town's way in is yellow");
  assert.deepEqual(at(158, 110), [0xc2, 0xa8, 0x6c], "C2 7,4 is road");
  assert.deepEqual(at(20, 20), [0x0e, 0x11, 0x18], "a square never stood on is dark");
  // In a town the party is shown at the way in, when the notes have one.
  map.observe(ram(0, 5, 6));
  const inTown = worldView(map, "always", "off");
  assert.deepEqual(inTown.party, { area: 11, x: 7, y: 3, facing: null });
  assert.equal(inTown.where, "Middlegate, in sector C2");
});

test("outdoors the game's Auto-Map record is not copied, and a square is closed by its ground", () => {
  const map = new Automap();
  const r = ram(11, 7, 3, 0x00);
  r[0xf642] = 0xff; // the last town's record, still in memory
  map.observe(r);
  assert.equal(map.areas.get(11)!.game.includes("1"), false);
  const view = map.view("always");
  assert.equal(view.outdoor, true);
  assert.equal(view.title, "Sector C2");
  assert.equal(walkableGround(0x64), false);
  assert.equal(walkableGround(0x8a), false);
  assert.equal(walkableGround(0x43), true);
  const cells = new Array(256).fill(0x00);
  cells[1] = 0x64;
  assert.deepEqual(routeTo(cells, { x: 0, y: 0 }, { x: 2, y: 0 }, true)?.length, 4, "round the dense forest");
  // A record kept under the word 2816 comes back as area 11.
  const old = new Automap();
  old.load({ "2816": map.save()["11"] });
  assert.equal(old.areas.has(11), true);
});

test("the skills check counts who has what against what the world asks for", () => {
  assert.equal(WORLD_SKILLS.length, 15);
  assert.equal(new Set(WORLD_SKILLS.map((s) => s.number)).size, 15);
  // 13 is Pathfinder in the game's own list of skill names (12 in the public list's order).
  const lines = skillsCheck(
    ram(0, 0, 0, 0, [
      [3, 11],
      [13, 11],
    ]),
  );
  const of = (name: string) => lines.find((l) => l.name === name)!;
  assert.deepEqual([of("Cartographer").have, of("Cartographer").ok, of("Cartographer").who], [1, true, ["Ann"]]);
  assert.deepEqual([of("Mountaineer").have, of("Mountaineer").need, of("Mountaineer").ok], [2, 2, true]);
  assert.deepEqual([of("Pathfinder").have, of("Pathfinder").need, of("Pathfinder").ok], [1, 2, false], "one Pathfinder is not enough");
  assert.deepEqual([of("Navigator").have, of("Navigator").ok], [0, false]);
  for (const l of lines) assert.ok(l.matters.length > 0);
  assert.equal(of("Navigator").taught, "", "where it is taught is a hint");
  assert.match(skillsCheck(ram(0, 0, 0), "hints").find((l) => l.name === "Navigator")!.taught, /Tundara/);
});

test("place notes: off by default, then Seen, Hints and Full", () => {
  assert.equal(notesLevel(null), "off");
  assert.equal(notesLevel("nonsense"), "off");
  const none = () => false;
  assert.deepEqual(
    placeNotes(0, "off", () => true),
    [],
  );
  assert.deepEqual(placeNotes(0, "seen", none), [], "nothing stood next to, nothing shown");
  const nearGate = (x: number, y: number) => x === 5 && y === 15;
  const seen = placeNotes(0, "seen", nearGate);
  assert.equal(seen.length, 1);
  assert.deepEqual([seen[0].x, seen[0].y, seen[0].seen], [5, 15, true]);
  const hints = placeNotes(0, "hints", nearGate);
  assert.ok(hints.length > seen.length);
  assert.equal(
    hints.filter((l) => !l.seen).every((l) => l.x === undefined),
    true,
    "a hint names no square",
  );
  const full = placeNotes(0, "full", none);
  assert.equal(full.length, PLACE_NOTES.filter((n) => n.area === 0).length);
  // Every town and every sector has a note.
  for (const area of [0, 1, 2, 3, 4, ...SECTOR_GRID.flat()]) assert.ok(placeNotes(area, "full", none).length > 0, placeName(area));
  for (const n of PLACE_NOTES) assert.ok(n.x === undefined || (n.x >= 0 && n.x < 16 && n.y! >= 0 && n.y! < 16));
  // The panel's view: the party's own area, squares stood on or beside.
  const map = new Automap();
  map.observe(ram(0, 5, 14));
  assert.deepEqual(hereView(map, "off").lines, []);
  const here = hereView(map, "seen");
  assert.equal(here.title, "Middlegate");
  assert.deepEqual(
    here.lines.map((l) => [l.x, l.y]),
    [[5, 15]],
  );
});

test("the calendar is read by era, and old members are warned about", () => {
  assert.deepEqual(calendarOf(ram(0, 0, 0)), { day: 3, year: 900 });
  const young = calendarView(ram(0, 0, 0));
  assert.equal(young.text, "Day 3, year 900");
  assert.deepEqual(young.warnings, []);
  const old = calendarView(
    ram(
      0,
      0,
      0,
      0,
      [
        [0, 0],
        [0, 0],
      ],
      [72, 81],
    ),
  );
  assert.equal(old.warnings.length, 2);
  assert.match(old.warnings[0], /^Bob is 81/);
  assert.match(old.warnings[1], /^Ann is 72/);
  const blank = new Uint8Array(0x10000);
  blank[0xfea5] = 200;
  assert.equal(calendarOf(blank), null);
});
