// The serial EEPROM (X24C01), spoken to the way the two cartridges do. A cartridge of our own.

import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeState, encodeState, Genesis } from "../src/index.ts";
import type { MachineState } from "../src/index.ts";
import { readCartridge } from "../src/cartridge.ts";
import { SerialEeprom } from "../src/eeprom.ts";
import type { EepromLines } from "../src/eeprom.ts";

function machine(lines: EepromLines): Genesis {
  const rom = new Uint8Array(0x200);
  rom[0] = 0x00;
  return new Genesis(rom, { cartridge: readCartridge(rom, { save: null, eeprom: { lines } }), battery: true });
}

/** Clock one bit, then the acknowledge clock. `bits` is sent highest bit first. */
function send(m: Genesis, bits: number, width: number, scl: number, sda: number): void {
  for (let i = width - 1; i >= 0; i--) clock(m, (bits >> i) & 1, scl, sda);
  clock(m, 1, scl, sda);
}

function clock(m: Genesis, bit: number, scl: number, sda: number): void {
  m.write8(0x200001, bit << sda);
  m.write8(0x200001, (1 << scl) | (bit << sda));
  m.write8(0x200001, bit << sda);
}

function start(m: Genesis, scl: number, sda: number): void {
  m.write8(0x200001, (1 << scl) | (1 << sda));
  m.write8(0x200001, 1 << scl);
}

function stop(m: Genesis, scl: number, sda: number): void {
  m.write8(0x200001, 1 << scl);
  m.write8(0x200001, (1 << scl) | (1 << sda));
}

test("a byte written on the Sega wires reads back, and the EA wires use the other bits", () => {
  for (const [lines, scl, sda] of [
    ["sega", 1, 0],
    ["ea", 6, 7],
  ] as const) {
    const m = machine(lines);
    start(m, scl, sda);
    send(m, 0x0a, 8, scl, sda);
    send(m, 0x3c, 8, scl, sda);
    stop(m, scl, sda);
    assert.equal(m.battery![0x0a >> 1], 0x3c, lines);

    start(m, scl, sda);
    send(m, 0x0b, 8, scl, sda); // address in bits 6..0 is 5, and the low bit is read
    const bits: number[] = [];
    for (let i = 0; i < 8; i++) {
      bits.push((m.read8(0x200001) >> sda) & 1);
      m.write8(0x200001, 1 << scl);
      m.write8(0x200001, 0);
    }
    stop(m, scl, sda);
    assert.equal(parseInt(bits.join(""), 2), 0x3c, `${lines} read`);
  }
});

test("a byte read of the EEPROM's word gives the same byte as the word read (the cartridge sees no A0)", () => {
  for (const lines of ["sega", "ea"] as const) {
    const m = machine(lines);
    const word = m.read16(0x200000);
    assert.equal(m.read8(0x200000), word >> 8, `${lines} even byte`);
    assert.equal(m.read8(0x200001), word & 0xff, `${lines} odd byte`);
  }
});

test("a cartridge with no EEPROM does not answer at $200000", () => {
  const rom = new Uint8Array(0x200);
  rom[1] = 0x42;
  const plain = new Genesis(rom);
  plain.write8(0x200001, 0xff);
  assert.equal(plain.battery, null);
  assert.equal(plain.read8(0x200001), 0x42);
  assert.equal("eeprom" in plain.snapshot(), false);
});

/** Reads one byte from the EEPROM on Sega/EA wires, then clocks master ACK (0) or NACK (1). */
function readByte(m: Genesis, scl: number, sda: number, ack: 0 | 1): number {
  let value = 0;
  for (let i = 0; i < 8; i++) {
    m.write8(0x200001, (1 << scl) | (1 << sda));
    value = (value << 1) | ((m.read8(0x200001) >> sda) & 1);
    m.write8(0x200001, 1 << sda);
  }
  clock(m, ack, scl, sda);
  return value;
}

test("4-byte page write wraps within the page, acknowledges each byte, and commits only on STOP", () => {
  const m = machine("sega");
  const scl = 1;
  const sda = 0;

  // Send address 6 (page 4..7, offset 2) for write and check chip ACK (SDA = 0) on the 9th clock.
  start(m, scl, sda);
  for (let i = 7; i >= 0; i--) clock(m, ((6 << 1) >> i) & 1, scl, sda);
  m.write8(0x200001, (1 << scl) | (1 << sda));
  assert.equal((m.read8(0x200001) >> sda) & 1, 0, "chip acknowledges address byte");
  m.write8(0x200001, 1 << sda);

  // Send 5 bytes starting at address 6 -> slots 2(6), 3(7), 0(4), 1(5), then wraps to overwrite slot 2(6).
  for (const b of [0x11, 0x22, 0x33, 0x44, 0x55]) {
    for (let i = 7; i >= 0; i--) clock(m, (b >> i) & 1, scl, sda);
    m.write8(0x200001, (1 << scl) | (1 << sda));
    assert.equal((m.read8(0x200001) >> sda) & 1, 0, `chip acknowledges data byte ${b.toString(16)}`);
    m.write8(0x200001, 1 << sda);
  }
  // Not yet committed until STOP.
  assert.equal(m.battery![6], 0xff);
  assert.equal(m.batteryDirty, false);

  stop(m, scl, sda);
  assert.equal(m.batteryDirty, true);
  assert.deepEqual([...m.battery!.slice(3, 9)], [0xff, 0x33, 0x44, 0x55, 0x22, 0xff]);
});

test("sequential read streams across bytes and rolls over from address 127 to 0", () => {
  const m = machine("ea");
  const scl = 6;
  const sda = 7;
  m.battery![126] = 0xa1;
  m.battery![127] = 0xb2;
  m.battery![0] = 0xc3;
  m.battery![1] = 0xd4;

  // Dummy write + repeated START + sequential read starting at 126.
  start(m, scl, sda);
  send(m, 126 << 1, 8, scl, sda);
  start(m, scl, sda);
  send(m, (126 << 1) | 1, 8, scl, sda);

  const got = [readByte(m, scl, sda, 0), readByte(m, scl, sda, 0), readByte(m, scl, sda, 0), readByte(m, scl, sda, 1)];
  stop(m, scl, sda);
  assert.deepEqual(got, [0xa1, 0xb2, 0xc3, 0xd4]);
});

test("snapshot/restore preserves mid-transaction state and accepts legacy pre-rewrite snapshots", () => {
  const m = machine("sega");
  const scl = 1;
  const sda = 0;
  m.battery![9] = 0x5a;

  // Snapshot mid-read after reading 3 bits of byte at address 9.
  start(m, scl, sda);
  send(m, (9 << 1) | 1, 8, scl, sda);
  const firstBits: number[] = [];
  for (let i = 0; i < 3; i++) {
    firstBits.push((m.read8(0x200001) >> sda) & 1);
    m.write8(0x200001, 1 << scl);
    m.write8(0x200001, 0);
  }
  const encoded = encodeState(m.snapshot());

  // Restore into a fresh machine and finish reading the remaining 5 bits.
  const restored = machine("sega");
  restored.restore(decodeState(encoded) as MachineState);
  const restBits: number[] = [];
  for (let i = 0; i < 5; i++) {
    restBits.push((restored.read8(0x200001) >> sda) & 1);
    restored.write8(0x200001, 1 << scl);
    restored.write8(0x200001, 0);
  }
  stop(restored, scl, sda);
  assert.equal(parseInt([...firstBits, ...restBits].join(""), 2), 0x5a);

  // An older snapshot: enters standby with given lines and keeps stored bytes.
  const chip = new SerialEeprom("sega");
  chip.bytes[12] = 0x9e;
  chip.restore({ scl: 1, sda: 1, oldScl: 1, oldSda: 1, cycles: 9, rw: 1, address: 63, buffer: 0, state: 0 });
  assert.equal(chip.bytes[12], 0x9e);
  assert.equal(chip.output(), 1);
  assert.equal(chip.snapshot().phase, "standby");
  assert.equal(chip.snapshot().clockLine, 1);
  assert.equal(chip.snapshot().dataLine, 1);

  // After legacy restore, a new read transaction works immediately from the given idle lines.
  assert.equal(chip.shift(0b10), false); // START (SCL=1, SDA 1->0)
  for (let i = 7; i >= 0; i--) {
    const bit = (((12 << 1) | 1) >> i) & 1;
    chip.shift(bit);
    chip.shift(0b10 | bit);
    chip.shift(bit);
  }
  chip.shift(0b11); // ACK clock high
  assert.equal(chip.output(), 0);
  chip.shift(0b01); // ACK clock low -> MSB presented
  let out = 0;
  for (let i = 0; i < 8; i++) {
    out = (out << 1) | chip.output();
    chip.shift(0b10);
    chip.shift(0b00);
  }
  assert.equal(out, 0x9e);
});
