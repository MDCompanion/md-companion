// The save-memory switch of cartridges whose ROM covers their save memory's addresses
// (genesis.ts, `saveSwitch`). Every cartridge here is invented: a header and a byte pattern.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis } from "../src/genesis.ts";
import type { MachineState } from "../src/genesis.ts";
import { decodeState, encodeState } from "../src/state.ts";

const SWITCH = 0xa130f1;

/** A cartridge of `size` bytes declaring 8 KB of battery save memory on the odd bytes of $200001-$203FFF. */
function cart(size: number): Uint8Array {
  const rom = new Uint8Array(size);
  for (let i = 0x200; i < size; i++) rom[i] = (i * 7 + (i >> 8)) & 0xff;
  // Keep the pattern away from the two values the tests use for "blank" and "written".
  for (let i = 0x200000; i < Math.min(size, 0x220000); i++) if (rom[i] === 0xff || rom[i] === 0x12 || rom[i] === 0x34) rom[i] = 0x55;
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
  };
  put(0x100, "SEGA GENESIS    ");
  put(0x180, "GM T-000000-00");
  rom.set([0x52, 0x41, 0xf8, 0x20, 0x00, 0x20, 0x00, 0x01, 0x00, 0x20, 0x3f, 0xff], 0x1b0);
  // Reset vector: stack at the top of RAM, program at $200 (never run here).
  rom.set([0x00, 0xff, 0xff, 0x00, 0x00, 0x00, 0x02, 0x00], 0);
  return rom;
}

test("a cartridge whose ROM covers its save memory starts with the ROM in place", () => {
  const rom = cart(0x300000);
  const m = new Genesis(rom);
  assert.equal(m.saveSwitch, true);
  assert.ok(m.battery);
  assert.equal(m.battery!.length, 0x2000);
  assert.ok(m.battery!.every((b) => b === 0xff));
  assert.equal(m.read8(0x200001), rom[0x200001]);
  assert.equal(m.read16(0x200000), (rom[0x200000] << 8) | rom[0x200001]);
  // A write while the ROM is in place goes nowhere.
  m.write8(0x200001, 0x12);
  assert.equal(m.battery![0], 0xff);
  assert.equal(m.batteryDirty, false);
  assert.equal(m.read8(0x200001), rom[0x200001]);
});

test("bit 0 of the switch puts save memory in place of the ROM, and taking it away brings the ROM back", () => {
  const rom = cart(0x300000);
  const m = new Genesis(rom);
  m.write8(SWITCH, 1);
  assert.equal(m.read8(0x200001), 0xff);
  m.write8(0x200001, 0x12);
  m.write8(0x203fff, 0x34);
  assert.equal(m.read8(0x200001), 0x12);
  assert.equal(m.read8(0x203fff), 0x34);
  assert.equal(m.battery![0], 0x12);
  assert.equal(m.battery![0x1fff], 0x34);
  assert.equal(m.batteryDirty, true);
  // The chip answers on odd bytes only: even bytes read $FF and take no write.
  m.write8(0x200002, 0x12);
  assert.equal(m.read8(0x200002), 0xff);
  assert.equal(m.read16(0x200000), 0xff12);
  // The rest of the 64 KB page reads $FF; the next page is still the ROM.
  assert.equal(m.read8(0x204001), 0xff);
  assert.equal(m.read8(0x20ffff), 0xff);
  assert.equal(m.read8(0x210001), rom[0x210001]);
  assert.equal(m.read8(0x1fffff), rom[0x1fffff]);
  m.write8(SWITCH, 0);
  assert.equal(m.read8(0x200001), rom[0x200001]);
  assert.equal(m.read8(0x204001), rom[0x204001]);
  assert.equal(m.battery![0], 0x12);
  // A word write to the register's word does the same as a byte write to its odd byte.
  m.write16(0xa130f0, 0x0001);
  assert.equal(m.read8(0x200001), 0x12);
});

test("bit 1 of the switch protects save memory from writes", () => {
  const m = new Genesis(cart(0x300000));
  m.write8(SWITCH, 1);
  m.write8(0x200001, 0x12);
  m.write8(SWITCH, 3);
  m.write8(0x200001, 0x34);
  assert.equal(m.read8(0x200001), 0x12);
  assert.equal(m.counts.get("save memory: write while protected by the switch (dropped)"), 1);
  m.write8(SWITCH, 1);
  m.write8(0x200001, 0x34);
  assert.equal(m.read8(0x200001), 0x34);
});

test("a saved state carries the switch, and one without it has the ROM in place", () => {
  const rom = cart(0x300000);
  const a = new Genesis(rom);
  a.write8(SWITCH, 1);
  a.write8(0x200001, 0x12);
  const bytes = encodeState(a.snapshot());
  const b = new Genesis(rom);
  b.restore(decodeState(bytes) as MachineState);
  assert.equal(b.saveSwitchBits, 1);
  assert.equal(b.read8(0x200001), 0x12);
  // Back to a moment with the ROM in place.
  const c = new Genesis(rom);
  const plain = c.snapshot();
  c.write8(SWITCH, 1);
  c.restore(plain);
  assert.equal(c.read8(0x200001), rom[0x200001]);
  // A state from before the switch existed.
  const old = a.snapshot();
  delete old.saveSwitch;
  b.restore(old);
  assert.equal(b.read8(0x200001), rom[0x200001]);
});

test("a cartridge whose ROM ends before its save memory has no switch: save memory is always in place", () => {
  const m = new Genesis(cart(0x200000));
  assert.equal(m.saveSwitch, false);
  assert.equal(m.read8(0x200001), 0xff);
  m.write8(0x200001, 0x12);
  assert.equal(m.read8(0x200001), 0x12);
  m.write8(SWITCH, 0);
  assert.equal(m.read8(0x200001), 0x12);
  assert.equal(m.snapshot().saveSwitch, undefined);
});
