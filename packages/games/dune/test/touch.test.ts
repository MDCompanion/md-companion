// Dune's taps beyond the battlefield (menuinput.ts). With a ROM in the library and the saved state at
// the start of mission 1 (skipped without them): a tap on a picture of the yard's menu moves the
// highlight there and presses A with the pad alone (no memory written), and the yard starts
// building it; a tap on the battlefield while a finished building waits to be placed puts it down
// with its top left corner at the squares' corner nearest the tap.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { MENU_CELL_H, MENU_CELL_W, MENU_LEFT, MENU_TOP, menuOpen, menuPlaceAt } from "../build.ts";
import { type DuneTapSession, menuInput } from "../menuinput.ts";
import { playLayout } from "../wideview.ts";
import { COPY_X, COPY_Y, cameraFor, cameraLimits } from "../jump.ts";
import { radarPlace } from "../tapselect.ts";
import { frontScreen } from "../frontend.ts";
import { u16 as w16 } from "../../shared/bytes.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");
const skip = found && existsSync(STATE) ? false : "no Dune ROM or no saved state";

const YARD = 0x4eb8;
const LINK = YARD + 3;
const MAKING = YARD + 0x52;

function run(m: Genesis, frames: number, button = ""): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, button ? buttonMask(button) : 0);
    m.runFrame();
  }
}

/** Frames as the player runs them; with `pressesOnly` the session must not write memory. The buttons it gave. */
function play(m: Genesis, s: DuneTapSession, frames: number, pressesOnly: boolean): number[] {
  const pressed: number[] = [];
  for (let i = 0; i < frames; i++) {
    const before = pressesOnly ? m.ram.slice() : null;
    const buttons = s.pad(m, { buttons: 0, any: false }, null);
    if (before) assert.deepEqual(m.ram, before, "the menu is worked by presses alone");
    if (buttons) pressed.push(buttons);
    m.setButtons(0, buttons);
    m.runFrame();
  }
  return pressed;
}

/** The middle of menu place `p` on the console's picture. */
const placeMiddle = (p: number) => ({
  x: MENU_LEFT + (p % 3) * MENU_CELL_W + MENU_CELL_W / 2,
  y: MENU_TOP + Math.floor(p / 3) * MENU_CELL_H + MENU_CELL_H / 2,
});

test("the menu's places on the picture", () => {
  assert.equal(menuPlaceAt(40, 60), 0);
  assert.equal(menuPlaceAt(80, 84), 4);
  assert.equal(menuPlaceAt(127, 191), 17);
  assert.equal(menuPlaceAt(31, 60), -1);
  assert.equal(menuPlaceAt(128, 60), -1);
  assert.equal(menuPlaceAt(40, 192), -1);
});

test("a tap on a picture of the yard's menu chooses it with the pad, and the yard builds it", { skip }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  const s = menuInput.open(m.rom) as DuneTapSession;
  run(m, 30);
  run(m, 1, "A"); // the cursor starts on the yard
  run(m, 60);
  assert.ok(menuOpen(m.ram) && !playLayout(m), "the yard's menu is open");
  assert.equal(m.ram[0xbf8e + 4], 9, "a windtrap in the second row's middle");
  assert.equal(m.ram[LINK], 0xff, "nothing is being built yet");
  const { x, y } = placeMiddle(4);
  assert.equal(s.tap(m, x, y, null), true);
  const pressed = play(m, s, 200, true);
  assert.deepEqual(pressed, [buttonMask("Down"), buttonMask("Right"), buttonMask("A")]);
  assert.deepEqual(s.takeNotes(), []);
  assert.notEqual(m.ram[LINK], 0xff, "the yard is building");
  assert.equal(m.ram[MAKING + 1], 9, "a windtrap");
});

test("with a finished building waiting, a tap on the ground places it there", { skip }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  const s = menuInput.open(m.rom) as DuneTapSession;
  // Concrete from the yard's menu by taps, built, then chosen again: the game waits for its place.
  run(m, 30);
  run(m, 1, "A");
  run(m, 60);
  assert.ok(s.tap(m, placeMiddle(3).x, placeMiddle(3).y, null));
  play(m, s, 60, true);
  assert.equal(m.ram[MAKING + 1], 1, "concrete is being built");
  run(m, 2400);
  run(m, 1, "A");
  run(m, 60);
  assert.ok(menuOpen(m.ram) && !playLayout(m), "the yard's menu is open again");
  assert.ok(s.tap(m, placeMiddle(3).x, placeMiddle(3).y, null));
  play(m, s, 140, true);
  assert.ok(playLayout(m), "back on the battlefield to place it");
  assert.notEqual(m.ram[LINK], 0xff, "still waiting to be placed");
  // Left of the yard, on open sand. The game puts the building's top left on the squares' corner
  // nearest the cursor: the square right of and below that corner (world pixels from the camera shown).
  const sq = 0x7d9c + (((w16(m.ram, COPY_Y) + 110 + 16) >> 5) * 64 + ((w16(m.ram, COPY_X) + 80 + 16) >> 5)) * 4;
  const ground = w16(m.ram, sq) & 0x1ff;
  assert.ok(s.tap(m, 80, 110, null));
  play(m, s, 60, false);
  assert.deepEqual(s.takeNotes(), []);
  assert.equal(m.ram[LINK], 0xff, "placed: the yard is free");
  assert.notEqual(w16(m.ram, sq) & 0x1ff, ground, "concrete there");
});

test("a tap on the radar box moves the view to that place and selects nothing", { skip }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  const s = menuInput.open(m.rom) as DuneTapSession;
  run(m, 30);
  const selected = m.ram.slice(0xc25c, 0xc260);
  const place = radarPlace(m.ram, 292, 200)!;
  assert.ok(place, "the box stands for a place of the battlefield");
  const want = cameraFor(cameraLimits(m.ram)!, place.x, place.y);
  assert.ok(s.tap(m, 292, 200, null));
  const pressed = play(m, s, 3, false);
  assert.deepEqual(pressed, [], "no button pressed");
  assert.deepEqual(s.takeNotes(), []);
  assert.equal(s.jumper.made, 1);
  assert.deepEqual({ x: w16(m.ram, COPY_X), y: w16(m.ram, COPY_Y) }, want);
  assert.deepEqual(m.ram.slice(0xc25c, 0xc260), selected, "the selection is unchanged");
  // The box's corners stand for the range's corners.
  const lim = cameraLimits(m.ram)!;
  assert.ok(Math.abs(radarPlace(m.ram, 240, 144)!.x - lim.minX) <= 8);
  assert.ok(Math.abs(radarPlace(m.ram, 303, 207)!.y - (lim.maxY + 224)) <= 8);
  assert.equal(radarPlace(m.ram, 239, 150), null);
});

/** Taps (x, y) and runs `frames` as the player would; the presses given, each counted once. */
function tapAndPlay(m: Genesis, s: DuneTapSession, x: number, y: number, frames: number): number[] {
  assert.ok(s.tap(m, x, y, null), `tap at ${x}, ${y} taken on the ${frontScreen(m)?.kind ?? "unknown"} screen`);
  const pressed: number[] = [];
  let last = 0;
  for (let i = 0; i < frames; i++) {
    const before = m.ram.slice();
    const buttons = s.pad(m, { buttons: 0, any: false }, null);
    assert.deepEqual(m.ram, before, "the screens are worked by presses alone");
    if (buttons && !last) pressed.push(buttons);
    last = buttons;
    m.setButtons(0, buttons);
    m.runFrame();
  }
  assert.deepEqual(s.takeNotes(), []);
  return pressed;
}

const [DOWN, LEFT, RIGHT, A] = ["Down", "Left", "Right", "A"].map(buttonMask);

test("from power-on, taps alone choose on the title, the houses and the mentat's questions, into mission 1", { skip }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  const s = menuInput.open(m.rom) as DuneTapSession;
  run(m, 400);
  run(m, 8, "Start");
  run(m, 600);
  run(m, 8, "A");
  run(m, 180);
  assert.equal(frontScreen(m)?.kind, "title");
  assert.equal(s.tap(m, 10, 10, null), false, "off the title's lines");
  assert.match(s.takeNotes().join(" "), /title's lines/);
  assert.deepEqual(tapAndPlay(m, s, 150, 162, 200), [A], "START GAME");
  assert.equal(frontScreen(m)?.kind, "house");
  assert.deepEqual(tapAndPlay(m, s, 160, 100, 200), [RIGHT, A], "Ordos");
  const talkUntil = (kind: string) => {
    for (let k = 0; k < 14 && frontScreen(m)?.kind !== kind; k++) {
      assert.equal(frontScreen(m)?.kind, "talk");
      assert.deepEqual(tapAndPlay(m, s, 10, 10, 150), [A]);
    }
    assert.equal(frontScreen(m)?.kind, kind);
  };
  talkUntil("question");
  assert.deepEqual(tapAndPlay(m, s, 230, 200, 200), [DOWN, A], "NO: back to the houses");
  talkUntil("house");
  assert.equal(frontScreen(m)?.at, 1, "Ordos still framed");
  assert.deepEqual(tapAndPlay(m, s, 60, 100, 200), [LEFT, A], "Atreides");
  talkUntil("question");
  assert.deepEqual(tapAndPlay(m, s, 230, 175, 200), [A], "YES");
  talkUntil("question");
  assert.deepEqual(tapAndPlay(m, s, 230, 200, 200), [DOWN, A], "ADVICE");
  talkUntil("question");
  assert.deepEqual(tapAndPlay(m, s, 230, 175, 200), [A], "PROCEED (the question comes back on it)");
  let f = 0;
  while (!playLayout(m) && f++ < 1000) run(m, 1);
  assert.ok(playLayout(m), "mission 1's battlefield");
});

test("in play, Start's options answer taps: a setting changes, RESTART MISSION asks, NO goes back", { skip }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  const s = menuInput.open(m.rom) as DuneTapSession;
  run(m, 30);
  run(m, 4, "Start");
  run(m, 90);
  assert.deepEqual({ kind: frontScreen(m)?.kind, at: frontScreen(m)?.at }, { kind: "options", at: 0 });
  const music = m.ram[0xdc50];
  assert.deepEqual(tapAndPlay(m, s, 100, 44, 100), [A], "MUSIC IS");
  assert.notEqual(m.ram[0xdc50], music, "the music setting changed");
  assert.deepEqual(tapAndPlay(m, s, 100, 152, 300), [DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, A], "RESTART MISSION");
  assert.deepEqual({ kind: frontScreen(m)?.kind, at: frontScreen(m)?.at }, { kind: "sure", at: 0 });
  assert.deepEqual(tapAndPlay(m, s, 190, 135, 200), [RIGHT, A], "NO");
  assert.deepEqual({ kind: frontScreen(m)?.kind, at: frontScreen(m)?.at }, { kind: "options", at: 6 });
});
