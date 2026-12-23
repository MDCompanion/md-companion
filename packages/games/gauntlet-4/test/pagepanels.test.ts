// Gauntlet IV's Map panel: registered for the page host, the whole maze from the layout in work RAM
// with walls, exits, keys, doors and the players' squares (invented work RAM), and (with a ROM in
// the library, found by library.ts, skipped without it) the module test's buttons reach a maze
// where the panel shows it with player 1 on a floor square.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { G4PanelObserver } from "../artmap.ts";
import { MAZE, MAZE_SIDE } from "../maze.ts";
import { MAZE_KIND, MAZE_OFF, PLAYERS, kindOfByte, mazeView } from "../panels.ts";
import type { MazeView } from "../panels.ts";
import { statusView } from "../status.ts";
import { playerLines } from "../companion/pagepanels.ts";
import { CAMERA_X, CAMERA_Y, MODE } from "../wideview.ts";

const word = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

function mazeRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[MODE] = 6;
  for (let c = 0; c < MAZE_SIDE; c++) ram[MAZE + c] = 9;
  ram[MAZE + 5 * MAZE_SIDE + 6] = 0x1b;
  ram[MAZE + 31 * MAZE_SIDE + 31] = 4;
  ram[MAZE + 7 * MAZE_SIDE + 2] = 7;
  ram[MAZE + 8 * MAZE_SIDE + 3] = 0x22;
  // Player 1's record at $FF0040: x 100, y 60 is square 6, 4 by the game's rule ((x + 7) & $1F0).
  ram.set([0x00, 0xff, 0x00, 0x40], PLAYERS);
  word(ram, 0x40 + 2, 100);
  word(ram, 0x40 + 4, 60);
  word(ram, CAMERA_X, 64);
  word(ram, CAMERA_Y, 0xfff0);
  return ram;
}

test("Gauntlet IV has two page panels, the Map and Status, fed by its observer (work RAM and the art map's pictures)", () => {
  const known = GAMES.find((g) => g.game.id === "gauntlet-4")!;
  assert.ok(known.pagePanels?.observe);
  assert.deepEqual(
    known.pagePanels.panels.map((p) => [p.id, p.title]),
    [
      ["maze", "Map"],
      ["status", "Status"],
    ],
  );
  assert.ok(known.game.watch, "the module builds the art map");
});

test("the maze: walls, a key, an exit, a door, a thing; player 1's square; the picture wraps; off outside a maze", () => {
  const observer = new G4PanelObserver();
  observer.take(4, mazeRam(), []);
  const v: MazeView = observer.views().maze;
  assert.equal(observer.views().art.on, false, "no picture built yet");
  assert.deepEqual(JSON.parse(JSON.stringify(v)), v);
  assert.equal(v.on, true);
  assert.equal(v.side, 32);
  const at = (c: number, r: number) => Number(v.squares[r * MAZE_SIDE + c]);
  assert.equal(at(0, 0), MAZE_KIND.wall);
  assert.equal(at(6, 5), MAZE_KIND.key);
  assert.equal(at(31, 31), MAZE_KIND.exit);
  assert.equal(at(2, 7), MAZE_KIND.door);
  assert.equal(at(3, 8), MAZE_KIND.thing);
  assert.equal(at(10, 10), MAZE_KIND.floor);
  assert.deepEqual(v.players, [{ col: 6, row: 4 }]);
  assert.deepEqual(v.view, { x: 4, y: 31, width: 13.5, height: 14 }, "camera y -16 is the last row");
  assert.equal(kindOfByte(0x12), MAZE_KIND.wall);
  assert.equal(kindOfByte(0x19), MAZE_KIND.exit);
  assert.equal(kindOfByte(0x15), MAZE_KIND.fixed);
  const outside = mazeRam();
  outside[MODE] = 0;
  assert.deepEqual(mazeView(outside), MAZE_OFF);
  const empty = new Uint8Array(0x10000);
  empty[MODE] = 6;
  assert.deepEqual(mazeView(empty), MAZE_OFF, "no walls, no maze");
});

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");
const OPENING: [number, string][] = [[1500, ""]];
for (let k = 0; k < 6; k++) OPENING.push([5, "Start"], [195, ""]);
OPENING.push([5, "C"], [100, ""], [5, "Start"], [300, ""], [5, "Start"], [100, ""], [120, "Right"], [60, "Down"]);

test("buttons reach a maze: the panel shows it, with player 1 on a floor square inside the picture", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  for (const [frames, button] of OPENING)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button) : 0);
      m.runFrame();
    }
  const v = mazeView(m.ram);
  assert.equal(v.on, true);
  assert.equal(v.players.length, 1);
  const p = v.players[0];
  assert.equal(v.squares[p.row * MAZE_SIDE + p.col], String(MAZE_KIND.floor));
  assert.ok(v.view);
  const dx = (((p.col - v.view.x) % 32) + 32) % 32;
  const dy = (((p.row - v.view.y) % 32) + 32) % 32;
  assert.ok(dx < v.view.width && dy < v.view.height, `player ${JSON.stringify(p)} inside the picture ${JSON.stringify(v.view)}`);
  assert.ok(v.squares.includes(String(MAZE_KIND.exit)) && v.squares.includes(String(MAZE_KIND.key)));
  const s = statusView(m.ram);
  assert.equal(s?.level, 1);
  assert.equal(s?.players.length, 1);
  assert.equal(s?.players[0].hero, 0, "the Warrior");
  assert.ok(s!.players[0].health > 0);
});

test("the Status panel: each player in pointer order with hero, health, score, keys and potions; off outside a maze", () => {
  const ram = mazeRam();
  const long = (at: number, v: number) => (word(ram, at, Math.floor(v / 65536)), word(ram, at + 2, v & 0xffff));
  ram.set([0x00, 0xff, 0x03, 0x04], PLAYERS + 4);
  word(ram, 0xe758, 4);
  long(0x40 + 0xb6, 5402);
  long(0x40 + 0xc6, 1380);
  word(ram, 0x40 + 0xcc, 1);
  word(ram, 0x40 + 0xce, 2);
  word(ram, 0x304 + 0xb4, 1);
  long(0x304 + 0xb6, 70000);
  const s = statusView(ram)!;
  assert.equal(s.level, 4);
  assert.deepEqual(s.players, [
    { hero: 0, health: 5402, score: 1380, keys: 1, potions: 2 },
    { hero: 1, health: 70000, score: 0, keys: 0, potions: 0 },
  ]);
  assert.deepEqual(playerLines(s.players[0]), { hero: "Warrior", health: "5402", score: "Score 1380", held: "Keys 1 · Potions 2" });
  assert.equal(playerLines(s.players[1]).hero, "Valkyrie");
  ram[MODE] = 0;
  assert.equal(statusView(ram), null);
});
