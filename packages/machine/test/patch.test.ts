// Patches to the machine's copy of the ROM (patch.ts, genesis.ts `applyPatch`). The cartridge is
// invented: a header and a two-instruction program that writes one byte to work RAM forever.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis } from "../src/genesis.ts";
import type { MachineState } from "../src/genesis.ts";
import { patchFits, patchOn, patchValid } from "../src/patch.ts";
import type { RomPatch } from "../src/patch.ts";
import { decodeState, encodeState } from "../src/state.ts";

/** 64 KB: stack at $FFFF00, program at $200: `move.b #$AA,$FF0000` then `bra.s` back. */
function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  for (let i = 0x300; i < rom.length; i++) rom[i] = (i * 13 + (i >> 8)) & 0xff;
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
  };
  put(0x100, "SEGA GENESIS    ");
  put(0x180, "GM T-000000-00");
  rom.set([0x00, 0xff, 0xff, 0x00, 0x00, 0x00, 0x02, 0x00], 0);
  rom.set([0x13, 0xfc, 0x00, 0xaa, 0x00, 0xff, 0x00, 0x00, 0x60, 0xf6], 0x200);
  return rom;
}

/** Changes the byte the program writes from $AA to $BB. */
const VALUE: RomPatch = { id: "value", edits: [{ at: 0x202, expect: [0x00, 0xaa], put: [0x00, 0xbb] }] };
/** Two places at once, one of them far from the program. */
const TWO: RomPatch = { id: "two", edits: [{ at: 0x5000, expect: [], put: [] }] };

function run(m: Genesis, frames: number): void {
  for (let i = 0; i < frames; i++) m.runFrame();
}

test("a patch goes on only where the ROM holds the expected bytes, on the machine's own copy", () => {
  const rom = cart();
  const before = rom.slice();
  const m = new Genesis(rom);
  run(m, 2);
  assert.equal(m.ram[0], 0xaa);
  assert.equal(m.applyPatch(VALUE), "done");
  assert.equal(m.hasPatch("value"), true);
  assert.deepEqual(m.patchIds(), ["value"]);
  run(m, 2);
  assert.equal(m.ram[0], 0xbb);
  assert.notEqual(m.rom, rom, "the machine copied the ROM");
  assert.deepEqual(rom, before, "the caller's array is untouched");
  assert.equal(patchOn(m.rom, VALUE), true);
  assert.equal(m.applyPatch(VALUE), "already");
});

test("a patch whose expected bytes are not there is refused and changes nothing", () => {
  const rom = cart();
  const m = new Genesis(rom);
  const other: RomPatch = { id: "other", edits: [{ at: 0x202, expect: [0x00, 0xab], put: [0x00, 0xbb] }] };
  assert.equal(patchFits(rom, other), false);
  assert.equal(m.applyPatch(other), "mismatch");
  assert.equal(m.hasPatch("other"), false);
  assert.equal(m.rom, rom, "no copy was made");
  run(m, 2);
  assert.equal(m.ram[0], 0xaa);
  // A malformed patch (no bytes, unequal lengths, past the end) is refused too.
  assert.equal(patchValid(TWO, rom.length), false);
  assert.equal(m.applyPatch(TWO), "invalid");
  assert.equal(m.applyPatch({ id: "uneven", edits: [{ at: 0x202, expect: [0x00, 0xaa], put: [0x01] }] }), "invalid");
  assert.equal(m.applyPatch({ id: "past", edits: [{ at: rom.length - 1, expect: [0, 0], put: [1, 1] }] }), "invalid");
});

test("taking a patch off restores every byte, and a patch that touches the same bytes is refused while it is on", () => {
  const rom = cart();
  const m = new Genesis(rom);
  const far: RomPatch = {
    id: "far",
    edits: [
      { at: 0x5000, expect: [rom[0x5000], rom[0x5001]], put: [0xff, 0xff] },
      { at: 0x8000, expect: [rom[0x8000]], put: [0x00] },
    ],
  };
  assert.equal(m.applyPatch(VALUE), "done");
  assert.equal(m.applyPatch(far), "done");
  const same: RomPatch = { id: "same", edits: [{ at: 0x203, expect: [0xbb], put: [0xcc] }] };
  assert.equal(m.applyPatch(same), "overlap");
  assert.equal(m.removePatch("value"), "done");
  assert.equal(m.removePatch("far"), "done");
  assert.equal(m.removePatch("far"), "already");
  assert.deepEqual(m.rom, rom, "the copy is byte for byte the ROM again");
  assert.deepEqual(m.patchIds(), []);
  run(m, 2);
  assert.equal(m.ram[0], 0xaa);
});

test("a patch stays on through a saved state, and loading a state does not put one on", () => {
  const rom = cart();
  const m = new Genesis(rom);
  run(m, 1);
  const plain = decodeState(encodeState(m.snapshot())) as MachineState;
  assert.equal(m.applyPatch(VALUE), "done");
  run(m, 1);
  const patched = decodeState(encodeState(m.snapshot())) as MachineState;
  m.restore(plain);
  assert.equal(m.hasPatch("value"), true, "the patch belongs to the machine, not to the state");
  run(m, 1);
  assert.equal(m.ram[0], 0xbb);
  // A fresh machine given the patched moment runs the ROM as it came.
  const fresh = new Genesis(rom);
  fresh.restore(patched);
  fresh.ram[0] = 0;
  run(fresh, 1);
  assert.equal(fresh.ram[0], 0xaa);
});

test("a patch is not changed while the processor is inside it or about to return into it", () => {
  const rom = cart();
  const m = new Genesis(rom);
  run(m, 1);
  // The whole program: the next instruction is always in it.
  const whole: RomPatch = {
    id: "whole",
    edits: [
      { at: 0x200, expect: [...rom.subarray(0x200, 0x20a)], put: [...rom.subarray(0x200, 0x20a)].map((b, i) => (i === 3 ? 0xbb : b)) },
    ],
  };
  assert.equal(m.applyPatch(whole), "busy");
  assert.equal(m.hasPatch("whole"), false);
  // A return address into the patch on the stack: busy as well, until it is gone.
  const far: RomPatch = { id: "far", edits: [{ at: 0x5000, expect: [rom[0x5000], rom[0x5001]], put: [0x4e, 0x75] }] };
  const sp = m.cpu.r[15] & 0xffff;
  m.ram.set([0x00, 0x00, 0x50, 0x00], sp + 8);
  assert.equal(m.applyPatch(far), "busy");
  m.ram.fill(0, sp + 8, sp + 12);
  assert.equal(m.applyPatch(far), "done");
  m.ram.set([0x00, 0x00, 0x50, 0x01], sp + 4);
  assert.equal(m.removePatch("far"), "busy");
  assert.equal(m.hasPatch("far"), true);
  m.ram.fill(0, sp + 4, sp + 8);
  assert.equal(m.removePatch("far"), "done");
  assert.deepEqual(m.rom, rom);
});
