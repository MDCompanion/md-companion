// Gauntlet IV's art map (artmap.ts) and the simple map's zoom (companion/pagepanels.ts simplePlan):
// what the builder is told about the maze, checked against the console's own plane.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { G4PanelObserver, MAZE_PIXELS, gauntletArtMapFacts, layoutStamp, watch } from "../artmap.ts";
import { simplePlan } from "../companion/pagepanels.ts";
import { artMarks } from "../companion/draw.ts";
import { MAZE, MAZE_SIDE, cellName, floorGroup, planeName } from "../maze.ts";
import { MAZE_OFF } from "../panels.ts";

test("the stamp changes with a wall or a door, not with a key or a thing picked up", () => {
  const ram = new Uint8Array(0x10000);
  for (let c = 0; c < MAZE_SIDE; c++) ram[MAZE + c] = 9;
  ram[MAZE + 100] = 0x1b;
  ram[MAZE + 101] = 0x22;
  ram[MAZE + 102] = 7;
  const before = layoutStamp(ram);
  ram[MAZE + 100] = 0;
  ram[MAZE + 101] = 0;
  assert.equal(layoutStamp(ram), before, "key and thing gone: same picture");
  ram[MAZE + 102] = 0;
  assert.notEqual(layoutStamp(ram), before, "door opened: a new picture");
});

test("the simple map: whole maze at the fit, a zoom window inside the maze round player 1, Centre", () => {
  const room = { width: 640, height: 640 };
  const whole = simplePlan(32, 20, room, { col: 3, row: 30 }, null);
  assert.deepEqual(whole.win, { x: 0, y: 0, width: 32, height: 32 });
  assert.equal(whole.zoomed, false);
  const near = simplePlan(32, 20, room, { col: 3, row: 30 }, { cell: 80, centre: null });
  assert.deepEqual(near.win, { x: 0, y: 24, width: 8, height: 8 }, "held inside the maze's corner");
  assert.equal(near.zoomed, true);
  const moved = simplePlan(32, 20, room, { col: 3, row: 30 }, { cell: 80, centre: { x: 16, y: 16 } });
  assert.deepEqual(moved.win, { x: 12, y: 12, width: 8, height: 8 });
});

test("marks over the art: keys, things and players at their squares' middles, the screen in pixels", () => {
  const squares = "0".repeat(32 * 32).split("");
  squares[2 * 32 + 1] = "3";
  squares[4 * 32 + 5] = "5";
  const m = artMarks(
    { on: true, side: 32, squares: squares.join(""), players: [{ col: 6, row: 7 }], view: { x: 1, y: 2, width: 13.5, height: 14 } },
    16,
  );
  assert.deepEqual(m.keys, [{ x: 24, y: 40 }]);
  assert.deepEqual(m.things, [{ x: 88, y: 72 }]);
  assert.deepEqual(m.players, [{ x: 104, y: 120 }]);
  assert.deepEqual(m.screen, { x: 16, y: 32, width: 216, height: 224 });
  assert.equal(artMarks(MAZE_OFF, 16).players.length, 0);
});

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");
const OPENING: [number, string][] = [[1500, ""]];
for (let k = 0; k < 6; k++) OPENING.push([5, "Start"], [195, ""]);
OPENING.push([5, "C"], [100, ""], [5, "Start"], [300, ""], [5, "Start"], [100, ""], [120, "Right"], [60, "Down"]);

test("buttons reach a maze: the plane holds the whole maze, the builder's cells are the plane's, and a picture of 512 x 512 reaches the observer", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  for (const [frames, button] of OPENING)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button) : 0);
      m.runFrame();
    }
  // Every cell of the plane is the maze's own painter's, with the floor group the plane shows.
  let same = 0;
  for (let row = 0; row < MAZE_SIDE; row++)
    for (let col = 0; col < MAZE_SIDE; col++) {
      const group = floorGroup(m.rom, m.ram, col, row, (c, r) => planeName(m, c, r));
      for (let d = 0; d < 4; d++)
        if (
          cellName(m.rom, m.ram, col * 2 + (d & 1), row * 2 + (d >> 1), Math.max(0, group)) ===
          planeName(m, col * 2 + (d & 1), row * 2 + (d >> 1))
        )
          same++;
    }
  assert.equal(same, 64 * 64);
  const facts = gauntletArtMapFacts();
  assert.equal(facts.inPlay(m), true);
  assert.deepEqual(facts.areaSize(m.rom, m.ram), [MAZE_PIXELS, MAZE_PIXELS]);
  assert.equal(facts.cell(m.rom, m.ram, 0, 10, 20), planeName(m, 10, 20));
  const events: { kind: string; fields: Record<string, string>; data: Uint8Array }[] = [];
  const w = watch(m, {
    push: (kind: string, fields: Record<string, string>, data?: Uint8Array) =>
      events.push({ kind, fields, data: data ?? new Uint8Array(0) }),
  } as never);
  for (let i = 0; i < 60; i++) {
    m.runFrame();
    w.afterFrame();
  }
  const built = events.filter((e) => e.kind === "art_map");
  assert.equal(built.length, 1, "one picture for the maze");
  const pic = decodeArtMap(built[0].data)!;
  assert.equal(pic.width, 512);
  assert.equal(pic.height, 512);
  const observer = new G4PanelObserver();
  observer.take(m.frame, m.ram, events as never);
  const views = observer.views();
  assert.equal(views.art.on, true);
  assert.equal(views.maze.on, true);
});
