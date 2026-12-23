// Dune's taps and camera jump on later missions, where the game's work
// runs past every frame's end and so never sits in its wait loop there: the writes are made inside
// the frame at the main loop's pacer instead. With a ROM in the library and each saved state
// (each skipped without them): the safe moment is open on most frames; the jump is made, writing
// only the camera's eight words, the game sends the new scroll and keeps both planes equal to the
// grid for 120 frames; a tap on one of the player's units selects it, writing only the cursor; and
// a saved state made right after a jump loads and runs on in step.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { CameraJumper, JUMP_PATIENCE, PACER, atNextPass, cameraFor, cameraLimits, waitingForFrame } from "../jump.ts";
import { type DuneTapSession, menuInput } from "../menuinput.ts";
import { SELECTED } from "../tapselect.ts";
import { unitSprites } from "../sprites.ts";
import { contradictions } from "../wideview.ts";
import { u16 as w16, u32 as l32 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const STATES = process.env.DUNE_STATES ?? localPath("states/dune");
const LATE = ["atreides-mission5", "ordos-mission5", "harkonnen-mission9"];

const bytesOf = (...words: number[]) => new Set(words.flatMap((a) => [a, a + 1]));
const CURSOR = bytesOf(0xbf12, 0xbf14);
const CAMERA = bytesOf(0xe3ec, 0xe3ee, 0xe3be, 0xe3c0, 0xe3b6, 0xe3b8, 0xe3ba, 0xe3bc);
const hex = (s: Set<number>) => [...s].map((a) => a.toString(16)).join(" ");

function fromState(rom: Uint8Array, file: string): Genesis {
  const m = new Genesis(rom, { render: drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(file))) as MachineState);
  return m;
}

/**
 * Frames as the player runs them, `between` first; every write the feature makes, between frames or
 * at the pacer inside one, is noted (work RAM before and after, around the feature's own hook).
 */
function play(m: Genesis, between: () => number, frames: number, writes: Set<number>[]): void {
  let before: Uint8Array | null = null;
  const take = (a: Uint8Array) => {
    const changed = new Set<number>();
    for (let i = 0; i < 0x10000; i++) if (a[i] !== m.ram[i]) changed.add(i);
    if (changed.size) writes.push(changed);
  };
  const spyBefore = () => {
    before = m.ram.slice();
  };
  const spyAfter = () => take(before!);
  for (let i = 0; i < frames; i++) {
    atNextPass(m, spyBefore);
    const was = m.ram.slice();
    const buttons = between();
    take(was);
    atNextPass(m, spyAfter);
    m.setButtons(0, buttons);
    m.runFrame();
  }
}

function eachLate(name: string, fn: (rom: Uint8Array, file: string) => void): void {
  for (const state of LATE) {
    const file = join(STATES, `${state}.state`);
    test(`${state}: ${name}`, { skip: found && existsSync(file) ? false : "no Dune ROM or no saved state" }, () =>
      fn(new Uint8Array(readFileSync(found!.path)), file),
    );
  }
}

eachLate("the safe moment is open on most frames, though the wait loop is not", (rom, file) => {
  const m = fromState(rom, file);
  let pass = false;
  m.onExec(PACER, () => {
    pass = true;
  });
  let open = 0,
    waits = 0;
  for (let i = 0; i < 300; i++) {
    pass = false;
    m.runFrame();
    if (waitingForFrame(m)) waits++;
    if (pass || waitingForFrame(m)) open++;
  }
  assert.ok(open >= 150, `open on ${open} of 300 frames (in the wait loop at ${waits})`);
});

eachLate("the jump writes only the camera, and the game runs on in step", (rom, file) => {
  const m = fromState(rom, file);
  m.runFrame();
  const jumper = new CameraJumper();
  const lim = cameraLimits(m.ram)!;
  // The far corner from where the camera stands.
  const tx = w16(m.ram, 0xe3be) > (lim.minX + lim.maxX) / 2 ? lim.minX : lim.maxX + 320;
  const ty = w16(m.ram, 0xe3c0) > (lim.minY + lim.maxY) / 2 ? lim.minY : lim.maxY + 224;
  const want = cameraFor(lim, tx, ty);
  jumper.ask(tx, ty);
  const writes: Set<number>[] = [];
  let frames = 0;
  while (jumper.waiting && frames++ <= JUMP_PATIENCE)
    play(
      m,
      () => {
        jumper.between(m);
        return 0;
      },
      1,
      writes,
    );
  assert.equal(jumper.made, 1, jumper.note);
  assert.ok(
    writes.length > 0 && writes.every((w) => [...w].every((a) => CAMERA.has(a))),
    `work RAM written: ${writes.map(hex).join(" | ")}`,
  );
  m.runFrame();
  assert.deepEqual([w16(m.ram, 0xe3be), w16(m.ram, 0xe3c0)], [want.x, want.y], "the game's copy holds the new place");
  const table = (m.vdp.reg[13] & 0x3f) << 10;
  assert.equal(w16(m.vdp.vram, table) & 0x3ff, (0x400 - want.x) & 0x3ff, "the game sent the new scroll");
  assert.equal(m.vdp.vsram[0] & 0x3ff, want.y & 0x3ff);

  const n = new Genesis(rom, { render: drawWide });
  n.restore(decodeState(encodeState(m.snapshot())) as MachineState);
  for (const g of [m, n]) {
    let worst = 0;
    for (let i = 0; i < 120; i++) {
      g.runFrame();
      worst = Math.max(worst, contradictions(g, w16(g.ram, 0xe3be), w16(g.ram, 0xe3c0)));
      assert.equal(g.cpu.halted, false);
    }
    assert.equal(worst, 0, g === m ? "planes equal to the grid" : "and from the saved state made after the jump");
  }
});

eachLate("a tap on one of the player's units selects it, writing only the cursor", (rom, file) => {
  const m = fromState(rom, file);
  m.runFrame();
  const s = menuInput.open(rom) as DuneTapSession;
  const cam = { x: w16(m.ram, 0xe3be), y: w16(m.ram, 0xe3c0) };
  const unit = unitSprites(rom, m.ram).find(
    (u) => u.own && u.x - cam.x >= 32 && u.x - cam.x < 240 && u.y - cam.y >= 32 && u.y - cam.y < 200 && Math.abs(u.x - cam.x - 160) > 30,
  );
  assert.ok(unit, "one of the player's units on the picture, away from the cursor");
  assert.equal(s.tap(m, unit.x - cam.x, unit.y - cam.y, null), true, s.takeNotes().join(" "));
  const writes: Set<number>[] = [];
  play(m, () => s.pad(m, { buttons: 0, any: false }, null), JUMP_PATIENCE, writes);
  assert.equal(s.selector.made, 1, s.takeNotes().join(" "));
  assert.equal(writes.length, 1);
  assert.ok(
    [...writes[0]].every((a) => CURSOR.has(a)),
    `work RAM written: ${hex(writes[0])}`,
  );
  assert.equal(l32(m.ram, SELECTED), (0xff0000 + 0x1000 + unit.unit * 0x8c) >>> 0, "the unit is selected");
});
