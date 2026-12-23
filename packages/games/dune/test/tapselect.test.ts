// Dune's tap to select and command. With a ROM in the library and the saved
// state at the start of mission 1 (skipped without them): a tap on one of the player's units
// selects it ($C25C names its record) and writes only the cursor's two words; a second tap on open
// ground orders it there (it moves toward that square); a tap in the wide view's margin jumps the
// camera, then selects; a tap on an empty place of a building's menu or on the side panel writes nothing; a saved
// state made after a tap-select loads and runs on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import type { MenuPicture } from "../../../machine/src/game.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { JUMP_PATIENCE, setCamera, waitingForFrame } from "../jump.ts";
import { type DuneTapSession, menuInput } from "../menuinput.ts";
import { SELECTED, onSidePanel } from "../tapselect.ts";
import { unitSprites } from "../sprites.ts";
import { contradictions } from "../wideview.ts";
import { u16 as w16, u32 as l32 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");
const skip = found && existsSync(STATE) ? false : "no Dune ROM or no saved state";

const bytesOf = (...words: number[]) => new Set(words.flatMap((a) => [a, a + 1]));
const CURSOR = bytesOf(0xbf12, 0xbf14);
const CAMERA = bytesOf(0xe3ec, 0xe3ee, 0xe3be, 0xe3c0, 0xe3b6, 0xe3b8, 0xe3ba, 0xe3bc);

function fromState(rom: Uint8Array): Genesis {
  const m = new Genesis(rom, { render: drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  return m;
}

function run(m: Genesis, frames: number, button = ""): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, button ? buttonMask(button) : 0);
    m.runFrame();
  }
}

/** Frames as the player runs them: the session's pad between frames. Each write's work-RAM changes are noted. */
function play(m: Genesis, s: DuneTapSession, frames: number, writes: Set<number>[] = [], picture: MenuPicture | null = null): void {
  for (let i = 0; i < frames; i++) {
    const before = s.selector.waiting ? m.ram.slice() : null;
    const buttons = s.pad(m, { buttons: 0, any: false }, picture);
    if (before) {
      const changed = new Set<number>();
      for (let a = 0; a < 0x10000; a++) if (before[a] !== m.ram[a]) changed.add(a);
      if (changed.size) {
        assert.ok(waitingForFrame(m), "written only in the game's wait for the next frame");
        writes.push(changed);
      }
    }
    m.setButtons(0, buttons);
    m.runFrame();
  }
}

const camera = (m: Genesis) => ({ x: w16(m.ram, 0xe3be), y: w16(m.ram, 0xe3c0) });
const recordOf = (unit: number) => (0xff0000 + 0x1000 + unit * 0x8c) >>> 0;
const within = (changed: Set<number>, allowed: Set<number>) => [...changed].every((a) => allowed.has(a));
const hex = (s: Set<number>) => [...s].map((a) => a.toString(16)).join(" ");

test("the option is offered only on the known cartridge, and a tap on the side panel is not taken", () => {
  assert.equal(menuInput.open(new Uint8Array(0x10000)), null);
  assert.ok(onSidePanel(280, 50) && onSidePanel(260, 180));
  assert.ok(!onSidePanel(160, 112) && !onSidePanel(-50, 50) && !onSidePanel(400, 50));
});

test("a tap on a unit selects it, writing only the cursor; a tap on open ground orders it there", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const s = menuInput.open(rom) as DuneTapSession;
  assert.ok(s);
  assert.equal(l32(m.ram, SELECTED), 0, "nothing selected at first");
  const cam = camera(m);
  const unit = unitSprites(rom, m.ram).find((u) => u.own && Math.abs(u.x - cam.x - 160) > 30)!;
  assert.ok(unit, "one of the player's units away from the cursor");
  const writes: Set<number>[] = [];
  assert.equal(s.tap(m, unit.x - cam.x, unit.y - cam.y, null), true, s.takeNotes().join(" "));
  play(m, s, 12, writes);
  assert.equal(s.selector.made, 1);
  assert.equal(writes.length, 1);
  assert.ok(within(writes[0], CURSOR), `work RAM written: ${hex(writes[0])}`);
  assert.equal(l32(m.ram, SELECTED), recordOf(unit.unit), "the unit is selected");

  // Open ground up and to the right of it.
  play(m, s, 20);
  const c2 = camera(m);
  const gx = unit.x + 80,
    gy = unit.y - 22;
  const square = ((gy >> 5) << 6) + (gx >> 5);
  assert.equal(m.ram[0x7d9c + square * 4 + 2] & 0x30, 0, "no unit or building on the square tapped");
  assert.equal(s.tap(m, gx - c2.x, gy - c2.y, null), true, s.takeNotes().join(" "));
  play(m, s, 1, writes);
  assert.equal(s.selector.made, 2);
  assert.ok(within(writes[1], CURSOR), `work RAM written: ${hex(writes[1])}`);
  const start = Math.hypot(gx - unit.x, gy - unit.y);
  play(m, s, 300);
  const now = unitSprites(rom, m.ram).find((u) => u.unit === unit.unit)!;
  assert.equal(l32(m.ram, SELECTED), 0, "the order lets the unit go");
  assert.ok(
    Math.hypot(gx - now.x, gy - now.y) < start / 3,
    `it moved toward the square: from ${unit.x},${unit.y} to ${now.x},${now.y}, aim ${gx},${gy}`,
  );
});

test("a tap in the wide view's margin jumps the camera there, then selects", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const units = unitSprites(rom, m.ram).filter((u) => u.own);
  // The view moved away to the right, so the units are left of the console's picture.
  const far = units.reduce((a, b) => (b.x > a.x ? b : a));
  for (let i = 0; i < JUMP_PATIENCE && !waitingForFrame(m); i++) run(m, 1);
  setCamera(m, far.x + 120, w16(m.ram, 0xe3ee));
  run(m, 60);
  const cam = camera(m);
  const unit = units.find((u) => u.x - cam.x < -16)!;
  assert.ok(unit, "a unit in the margin");
  assert.equal(contradictions(m, cam.x, cam.y), 0);
  // The player's picture with a margin of 100 pixels left and 20 above the console's.
  const picture = { left: 100, top: 20, moving: false, cellGroup: [], groupDx: [], groupDy: [] };
  const s = menuInput.open(rom) as DuneTapSession;
  assert.equal(s.tap(m, unit.x - cam.x + 100, unit.y - cam.y + 20, picture), true, s.takeNotes().join(" "));
  const writes: Set<number>[] = [];
  play(m, s, 12, writes, picture);
  assert.equal(s.selector.jumps, 1);
  assert.equal(s.selector.made, 1);
  assert.equal(writes.length, 2);
  assert.ok(within(writes[0], CAMERA), `the jump wrote: ${hex(writes[0])}`);
  assert.ok(within(writes[1], CURSOR), `then the cursor: ${hex(writes[1])}`);
  assert.equal(l32(m.ram, SELECTED), recordOf(unit.unit), "the unit in the margin is selected");
  let worst = 0;
  for (let i = 0; i < 60; i++) {
    play(m, s, 1);
    worst = Math.max(worst, contradictions(m, w16(m.ram, 0xe3be), w16(m.ram, 0xe3c0)));
  }
  assert.equal(worst, 0, "both planes equal to the grid after");
});

test("a tap on an empty place of a building's menu or on the side panel writes nothing, with a note", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const s = menuInput.open(rom) as DuneTapSession;
  let ram = m.ram.slice();
  assert.equal(s.tap(m, 280, 60, null), false);
  assert.match(s.takeNotes().join(" "), /side panel/);
  play(m, s, 1);
  // The cursor starts on the yard: A opens its menu.
  run(m, 8, "A");
  run(m, 200);
  assert.ok(
    m.ram.subarray(0xbf8e, 0xbfa0).some((b) => b !== 0),
    "the yard's menu is open",
  );
  ram = m.ram.slice();
  const vram = m.vdp.vram.slice();
  assert.equal(s.tap(m, 100, 100, null), false);
  // An empty place of the menu (a picture there is chosen: test/touch.test.ts).
  assert.match(s.takeNotes().join(" "), /menu.s pictures/);
  assert.equal(s.selector.waiting, false);
  assert.equal(s.pad(m, { buttons: 0, any: false }, null), 0);
  assert.deepEqual(m.ram, ram);
  assert.deepEqual(m.vdp.vram, vram);
});

test("a saved state made after a tap-select loads and the game runs on", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const s = menuInput.open(rom) as DuneTapSession;
  const cam = camera(m);
  const unit = unitSprites(rom, m.ram).find((u) => u.own && Math.abs(u.x - cam.x - 160) > 30)!;
  s.tap(m, unit.x - cam.x, unit.y - cam.y, null);
  play(m, s, 12);
  assert.equal(l32(m.ram, SELECTED), recordOf(unit.unit));
  const n = new Genesis(rom, { render: drawWide });
  n.restore(decodeState(encodeState(m.snapshot())) as MachineState);
  assert.equal(l32(n.ram, SELECTED), recordOf(unit.unit), "the selection is in the state");
  let worst = 0;
  for (const [button, frames] of [
    ["", 60],
    ["Left", 60],
    ["Up", 60],
  ] as const) {
    for (let i = 0; i < frames; i++) {
      n.setButtons(0, button ? buttonMask(button) : 0);
      n.runFrame();
      assert.equal(n.cpu.halted, false);
      worst = Math.max(worst, contradictions(n, w16(n.ram, 0xe3be), w16(n.ram, 0xe3c0)));
    }
  }
  assert.equal(worst, 0);
});
