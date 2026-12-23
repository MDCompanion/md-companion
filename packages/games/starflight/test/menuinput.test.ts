// The mouse and number keys in the game's menus, as far as they are plain logic (menuinput.ts): where
// the pointer is, which presses move the highlight, and the driver that gives the game those presses
// while watching it. The game here is a stand-in that reads its controller the way the real one does
// (now and then, acting on new presses only); the same driver against the real game is in
// menus.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DRIVER_LIMITS, MenuDriver, entryAt, planPresses, stepHighlight } from "../menuinput.ts";
import type { GameView } from "../menuinput.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import type { GameMenu, MenuModel, MenuRect } from "../menus.ts";

const UP = buttonMask("Up");
const DOWN = buttonMask("Down");
const A = buttonMask("A");
const C = buttonMask("C");

test("a point is on the entry whose rectangle holds it, and on none between or beside them", () => {
  const rows: MenuRect[] = [0, 1, 2].map((i) => ({ x: 48, y: 72 + i * 8, w: 144, h: 8 }));
  assert.equal(entryAt(rows, 48, 72), 0);
  assert.equal(entryAt(rows, 191, 79), 0);
  assert.equal(entryAt(rows, 100, 80), 1);
  assert.equal(entryAt(rows, 100, 95), 2);
  assert.equal(entryAt(rows, 100, 96), -1);
  assert.equal(entryAt(rows, 47, 80), -1);
  assert.equal(entryAt(rows, 192, 80), -1);
  // Buttons with gaps between them.
  const buttons: MenuRect[] = [
    { x: 64, y: 184, w: 64, h: 16 },
    { x: 136, y: 184, w: 64, h: 16 },
  ];
  assert.equal(entryAt(buttons, 130, 190), -1);
  assert.equal(entryAt(buttons, 136, 199), 1);
  assert.equal(entryAt([], 0, 0), -1);
});

test("in a list the highlight is moved the short way, round the ends where the list is joined", () => {
  const joined: MenuModel = { kind: "list", wrap: true };
  const open: MenuModel = { kind: "list", wrap: false };
  assert.deepEqual(planPresses(joined, 5, 0, 0), []);
  assert.deepEqual(planPresses(joined, 5, 0, 2), ["Down", "Down"]);
  assert.deepEqual(planPresses(joined, 5, 0, 4), ["Up"]);
  assert.deepEqual(planPresses(joined, 5, 0, 3), ["Up", "Up"]);
  assert.deepEqual(planPresses(joined, 5, 4, 1), ["Down", "Down"]);
  assert.deepEqual(planPresses(joined, 7, 1, 5), ["Up", "Up", "Up"]);
  assert.deepEqual(planPresses(open, 5, 0, 4), ["Down", "Down", "Down", "Down"]);
  assert.deepEqual(planPresses(open, 5, 4, 1), ["Up", "Up", "Up"]);
  assert.equal(stepHighlight(open, 5, 0, "Up"), 0);
  assert.equal(stepHighlight(open, 5, 4, "Down"), 4);
  assert.equal(stepHighlight(joined, 5, 4, "Down"), 0);
  assert.equal(stepHighlight(joined, 5, 2, "Left"), 2);
  // One entry: it is there already. An entry that does not exist: no plan.
  assert.deepEqual(planPresses(joined, 1, 0, 0), []);
  assert.equal(planPresses(joined, 5, 0, 5), null);
  assert.equal(planPresses(joined, 5, -1, 2), null);
});

test("among the starport's buttons the highlight steps over those that cannot be chosen", () => {
  // Two rows of three; the first of each row cannot be chosen.
  const grid: MenuModel = { kind: "grid", cols: 3, vertical: false, disabled: [true, false, false, true, false, false] };
  assert.equal(stepHighlight(grid, 6, 1, "Right"), 2);
  assert.equal(stepHighlight(grid, 6, 2, "Right"), 4); // over button 3
  assert.equal(stepHighlight(grid, 6, 5, "Right"), 1); // round the end, over button 0
  assert.equal(stepHighlight(grid, 6, 1, "Left"), 5);
  assert.equal(stepHighlight(grid, 6, 1, "Down"), 4);
  assert.equal(stepHighlight(grid, 6, 4, "Up"), 1);
  assert.equal(stepHighlight(grid, 6, 4, "Down"), 4); // nothing below: it stays
  assert.equal(stepHighlight(grid, 6, 1, "Up"), 1);
  assert.deepEqual(planPresses(grid, 6, 1, 4), ["Down"]);
  assert.deepEqual(planPresses(grid, 6, 1, 5), ["Left"]);
  assert.deepEqual(planPresses(grid, 6, 2, 4), ["Right"]);
  assert.deepEqual(planPresses(grid, 6, 4, 2), ["Left"]);
  assert.equal(planPresses(grid, 6, 1, 0), null); // cannot be chosen
  assert.equal(planPresses(grid, 6, 1, 3), null);
  // Buttons one under the other: up and down walk them, left and right do nothing.
  const column: MenuModel = { kind: "grid", cols: 0, vertical: true, disabled: [false, false, true, false, false] };
  assert.equal(stepHighlight(column, 5, 1, "Down"), 3);
  assert.equal(stepHighlight(column, 5, 0, "Up"), 4);
  assert.equal(stepHighlight(column, 5, 1, "Right"), 1);
  assert.deepEqual(planPresses(column, 5, 0, 3), ["Down", "Down"]); // over the one that cannot be chosen; as short as going up
  assert.deepEqual(planPresses(column, 5, 0, 1), ["Down"]);
  // A single row (no rows to move between): up and down do nothing.
  const row: MenuModel = { kind: "grid", cols: 0, vertical: false, disabled: [false, false, false, false] };
  assert.equal(stepHighlight(row, 4, 1, "Down"), 1);
  assert.deepEqual(planPresses(row, 4, 0, 3), ["Left"]);
  assert.deepEqual(planPresses(row, 4, 0, 2), ["Right", "Right"]);
});

/**
 * A list menu that behaves as the game's do: it reads the controller once every `every` frames,
 * acts only on buttons that were not down at its previous read, and for `blindFor` frames after
 * its highlight moves the screen and the variables do not agree (so the menu cannot be read).
 */
class FakeGame {
  key = "fake:1";
  count: number;
  wrap: boolean;
  index = 0;
  top = 0;
  total: number;
  every = 1;
  blindFor = 0;
  /** Moves while a direction is held, after `repeat` reads, rather than once per press. */
  held = false;
  chooses = true;
  open = true;
  idle = false;
  seen = 0;
  /** The entries the choosing button was pressed on, and every new press the game saw. */
  chosen: number[] = [];
  presses: number[] = [];
  /** Called when the game sees a new press (to change the game under the driver's feet). */
  onPress: ((bit: number) => void) | null = null;
  private clock = 0;
  private blind = 0;
  private wait = 0;

  constructor(count: number, wrap: boolean, total = count) {
    this.count = count;
    this.wrap = wrap;
    this.total = total;
  }

  view(): GameView {
    const readable = this.open && this.blind === 0;
    const menu: GameMenu | null = readable
      ? {
          id: "fake",
          key: this.key,
          entries: Array.from({ length: this.count }, (_, i) => ({ x: 0, y: i * 8, w: 80, h: 8 })),
          index: this.index,
          position: this.top + this.index,
          model: { kind: "list", wrap: this.wrap },
          confirm: "A",
          cancel: "C",
          chooses: this.chooses,
        }
      : null;
    return { menu, seen: this.seen, flightIdle: this.idle };
  }

  frame(mask: number): void {
    if (this.blind > 0) this.blind--;
    if (++this.clock % this.every) return;
    const fresh = mask & ~this.seen;
    this.seen = mask;
    for (const bit of [UP, DOWN, A, C]) {
      if (fresh & bit) {
        this.presses.push(bit);
        if (this.onPress) this.onPress(bit);
      }
    }
    if (this.idle && fresh & C) {
      this.idle = false;
      this.open = true;
      return;
    }
    if (!this.open) return;
    let move = 0;
    if (this.held) {
      // The trade lists: a held direction moves at once, then again only after a few reads.
      const dir = mask & UP ? -1 : mask & DOWN ? 1 : 0;
      if (!dir) this.wait = 0;
      else if (this.wait > 0) this.wait--;
      else {
        move = dir;
        this.wait = 5;
      }
    } else move = fresh & UP ? -1 : fresh & DOWN ? 1 : 0;
    if (move) {
      const before = this.top + this.index;
      let next = this.index + move;
      if (next < 0) {
        if (this.wrap) next = this.count - 1;
        else {
          next = 0;
          if (this.top > 0) this.top--;
        }
      } else if (next >= this.count) {
        if (this.wrap) next = 0;
        else {
          next = this.count - 1;
          if (this.top + this.count < this.total) this.top++;
        }
      }
      this.index = next;
      if (this.top + this.index !== before) this.blind = this.blindFor;
    }
    if (fresh & A) {
      this.chosen.push(this.top + this.index);
      this.open = false;
    }
    if (fresh & C) this.open = false;
  }
}

/** Runs the driver against the stand-in until it has nothing left to do; returns the frames it took. */
function play(game: FakeGame, driver: MenuDriver, limit = 2000): number {
  let frames = 0;
  while (driver.busy && frames < limit) {
    game.frame(driver.frame(game.view()));
    frames++;
  }
  return frames;
}

test("the driver takes the highlight to the entry and chooses it, however slowly the game reads its controller", () => {
  for (const every of [1, 2, 3, 5]) {
    for (const blindFor of [0, 1, 3]) {
      for (let from = 0; from < 5; from++) {
        for (let to = 0; to < 5; to++) {
          const game = new FakeGame(5, true);
          game.every = every;
          game.blindFor = blindFor;
          game.index = from;
          const driver = new MenuDriver();
          assert.equal(driver.choose(game.view().menu!, to), true);
          play(game, driver);
          const label = `every ${every}, blind ${blindFor}, ${from} to ${to}`;
          assert.deepEqual(game.chosen, [to], label);
          assert.equal(driver.lastStop, "", label);
          // No press more than the short way needs, and the choosing button exactly once.
          const moves = Math.min(Math.abs(to - from), 5 - Math.abs(to - from));
          assert.equal(game.presses.length, moves + 1, label);
          assert.equal(game.presses.filter((bit) => bit === A).length, 1, label);
        }
      }
    }
  }
});

test("a list whose ends are not joined, and one that moves while a direction is held", () => {
  const open = new FakeGame(10, false, 25);
  open.every = 2;
  open.index = 9;
  open.top = 7; // scrolled: the rows shown are 7 to 16 of 25
  let driver = new MenuDriver();
  driver.choose(open.view().menu!, 2);
  play(open, driver);
  assert.deepEqual(open.chosen, [9]); // row 2 of the window is entry 9 of the whole list
  assert.equal(open.top, 7); // it did not scroll on the way

  const trade = new FakeGame(10, false);
  trade.every = 2;
  trade.held = true;
  driver = new MenuDriver();
  driver.choose(trade.view().menu!, 6);
  play(trade, driver);
  assert.deepEqual(trade.chosen, [6]);
  assert.equal(driver.lastStop, "");
});

test("where choosing would throw the entry away, the highlight is moved and nothing is chosen", () => {
  const game = new FakeGame(4, false);
  game.chooses = false;
  const driver = new MenuDriver();
  assert.equal(driver.choose(game.view().menu!, 3), true);
  play(game, driver);
  assert.equal(game.index, 3);
  assert.deepEqual(game.chosen, []);
  assert.equal(game.presses.includes(A), false);
  assert.equal(driver.lastStop, "");
  // Already there: nothing at all is pressed.
  driver.choose(game.view().menu!, 3);
  play(game, driver);
  assert.equal(game.presses.length, 3);
});

test("the driver stops without choosing when the game does anything it did not expect", () => {
  // Another menu takes the place of this one after the first move.
  let game = new FakeGame(5, true);
  game.onPress = () => {
    game.key = "fake:2";
  };
  let driver = new MenuDriver();
  driver.choose(game.view().menu!, 2);
  play(game, driver);
  assert.deepEqual(game.chosen, []);
  assert.equal(driver.lastStop, "another menu opened");

  // The menu closes under it.
  game = new FakeGame(5, true);
  game.onPress = () => {
    game.open = false;
  };
  driver = new MenuDriver();
  driver.choose(game.view().menu!, 2);
  const frames = play(game, driver);
  assert.deepEqual(game.chosen, []);
  assert.equal(driver.lastStop, "the menu went away");
  assert.ok(frames < DRIVER_LIMITS.blind + DRIVER_LIMITS.hold + 20);

  // The highlight jumps somewhere else than one step on.
  game = new FakeGame(6, true);
  game.onPress = (bit) => {
    if (bit === DOWN) game.index = 3;
  };
  driver = new MenuDriver();
  driver.choose(game.view().menu!, 2);
  play(game, driver);
  assert.deepEqual(game.chosen, []);
  assert.equal(driver.lastStop, "the highlight went somewhere unexpected");

  // The game sees the press but its highlight does not move.
  const stuck = new FakeGame(5, true);
  stuck.count = 1; // one row only: down wraps to itself
  stuck.index = 0;
  driver = new MenuDriver();
  // Planned against five rows, played against a game that will not move.
  driver.choose({ ...stuck.view().menu!, entries: new FakeGame(5, true).view().menu!.entries }, 2);
  play(stuck, driver);
  assert.deepEqual(stuck.chosen, []);
  assert.notEqual(driver.lastStop, "");

  // The game never reads its controller (a busy stretch): nothing is chosen, and the driver gives up.
  game = new FakeGame(5, true);
  game.every = 100000;
  driver = new MenuDriver();
  driver.choose(game.view().menu!, 1);
  assert.ok(play(game, driver) <= DRIVER_LIMITS.hold + DRIVER_LIMITS.clear + 5);
  assert.deepEqual(game.chosen, []);
  assert.equal(driver.lastStop, "the highlight did not move");
});

test("a press is a new press: the driver waits until the game has seen the button up", () => {
  // The game still sees Down held from before (the player has only just let go).
  const game = new FakeGame(5, true);
  game.every = 4;
  game.seen = DOWN;
  const driver = new MenuDriver();
  driver.choose(game.view().menu!, 1);
  play(game, driver);
  assert.deepEqual(game.chosen, [1]);
  assert.deepEqual(game.presses, [DOWN, A]);
});

test("single presses: the wheel's steps, and the way back", () => {
  const game = new FakeGame(6, true);
  game.every = 2;
  const driver = new MenuDriver();
  const menu = game.view().menu!;
  // Three notches down, quicker than the game takes them: each is one step.
  assert.equal(driver.tap("Down", menu), true);
  assert.equal(driver.tap("Down", menu), true);
  assert.equal(driver.tap("Down", menu), true);
  play(game, driver);
  assert.equal(game.index, 3);
  assert.deepEqual(game.presses, [DOWN, DOWN, DOWN]);
  // Only a few wait in line.
  for (let i = 0; i < 10; i++) driver.tap("Up", menu);
  play(game, driver);
  assert.equal(game.index, 5); // four steps up from 3, round the top
  // The way back: one press of the menu's own button; the menu closes.
  driver.tap("C", game.view().menu);
  play(game, driver);
  assert.equal(game.open, false);
  assert.equal(game.presses[game.presses.length - 1], C);
  // A step meant for a menu that has gone is not given.
  const before = game.presses.length;
  driver.tap("Down", menu);
  play(game, driver);
  assert.equal(game.presses.length, before);
  assert.equal(driver.lastStop, "the game left that screen");
  // Without a menu, a press goes to the game wherever it is (the general "back").
  driver.tap("C", null);
  play(game, driver);
  assert.equal(game.presses.length, before + 1);
  // Not a button: refused. While an entry is being chosen: refused.
  assert.equal(driver.tap("Select", null), false);
  const other = new FakeGame(5, true);
  driver.choose(other.view().menu!, 3);
  assert.equal(driver.tap("Down", other.view().menu), false);
  driver.cancel();
  assert.equal(driver.busy, false);
});

test("from flight a number key opens the list of stations and chooses one; not when the game is elsewhere", () => {
  const game = new FakeGame(5, true);
  game.every = 2;
  game.open = false;
  game.idle = true;
  const driver = new MenuDriver();
  driver.openAndChoose("C", "fake:1", 3);
  play(game, driver);
  assert.deepEqual(game.presses, [C, UP, UP, A]);
  assert.deepEqual(game.chosen, [3]);
  assert.equal(driver.lastStop, "");

  // Not in flight after all: the opening button is never pressed.
  const away = new FakeGame(5, true);
  away.open = false;
  away.idle = false;
  driver.openAndChoose("C", "fake:1", 3);
  play(away, driver);
  assert.deepEqual(away.presses, []);
  assert.equal(driver.lastStop, "the game left that screen");

  // The button is pressed but another menu than the expected one opens: nothing is chosen.
  const wrong = new FakeGame(5, true);
  wrong.open = false;
  wrong.idle = true;
  wrong.key = "fake:other";
  driver.openAndChoose("C", "fake:1", 3);
  play(wrong, driver);
  assert.deepEqual(wrong.presses, [C]);
  assert.deepEqual(wrong.chosen, []);
  assert.equal(driver.lastStop, "the menu did not open");
});

test("cancelling drops everything at once, and a new choice replaces the old", () => {
  const game = new FakeGame(8, false);
  game.every = 3;
  const driver = new MenuDriver();
  driver.choose(game.view().menu!, 7);
  for (let i = 0; i < 8; i++) game.frame(driver.frame(game.view()));
  driver.cancel("a key was pressed");
  assert.equal(driver.busy, false);
  assert.equal(driver.frame(game.view()), 0);
  assert.equal(driver.lastStop, "a key was pressed");
  // Let the game see the buttons up, then choose again from wherever the highlight got to.
  for (let i = 0; i < 6; i++) game.frame(0);
  driver.choose(game.view().menu!, 0);
  play(game, driver);
  assert.deepEqual(game.chosen, [0]);
});
