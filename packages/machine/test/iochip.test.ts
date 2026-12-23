import { test } from "node:test";
import assert from "node:assert/strict";
import { ControlPad, IoChip, isSaveMemorySwitch, PAD_TIMEOUT_MCLK } from "../src/iochip.ts";

// App button bit positions: 0:Up, 1:Down, 2:Left, 3:Right, 4:B, 5:C, 6:A, 7:Start, 8:Z, 9:Y, 10:X, 11:Mode.
const UP = 1 << 0;
const DOWN = 1 << 1;
const LEFT = 1 << 2;
const RIGHT = 1 << 3;
const B = 1 << 4;
const C = 1 << 5;
const A = 1 << 6;
const START = 1 << 7;
const Z = 1 << 8;
const Y = 1 << 9;
const X = 1 << 10;
const MODE = 1 << 11;

test("3-button ControlPad maps every button active-low for TH high and low and never enters 6-button mode", () => {
  let mclk = 0;
  const pad = new ControlPad(false, () => mclk);

  // Idle (TH high by default, no buttons held): 0x7f.
  assert.equal(pad.pins(), 0x7f);
  pad.select(false);
  assert.equal(pad.pins(), 0x33); // TH=0, Start=1, A=1, bits 3..2 always 0, Down=1, Up=1

  // Individual buttons with TH high.
  pad.select(true);
  for (const [mask, bit] of [
    [UP, 0],
    [DOWN, 1],
    [LEFT, 2],
    [RIGHT, 3],
    [B, 4],
    [C, 5],
  ] as const) {
    pad.buttons = mask;
    assert.equal(pad.pins(), 0x7f & ~(1 << bit), `TH=1 button bit ${bit}`);
  }
  // A and Start do not appear when TH=1.
  pad.buttons = A | START;
  assert.equal(pad.pins(), 0x7f);

  // Individual buttons with TH low.
  pad.select(false);
  for (const [mask, bit] of [
    [UP, 0],
    [DOWN, 1],
    [A, 4],
    [START, 5],
  ] as const) {
    pad.buttons = mask;
    assert.equal(pad.pins(), 0x33 & ~(1 << bit), `TH=0 button bit ${bit}`);
  }
  // Left, Right, B, C do not appear when TH=0; bits 3..2 stay 0.
  pad.buttons = LEFT | RIGHT | B | C | X | Y | Z | MODE;
  assert.equal(pad.pins(), 0x33);

  // Rapidly toggling TH 4 times on a 3-button pad never outputs 0000 ID or extra buttons.
  pad.buttons = X | Y | Z | MODE;
  pad.select(true);
  for (let i = 0; i < 4; i++) {
    mclk += 200;
    pad.select(false);
    assert.equal(pad.pins() & 0x0f, 0x03, `3-button low cycle ${i + 1}`);
    mclk += 200;
    pad.select(true);
    assert.equal(pad.pins() & 0x0f, 0x0f, `3-button high cycle ${i + 1}`);
  }
});

test("6-button ControlPad follows the full 8-cycle TH sequence, extra buttons, and automatic wrap", () => {
  let mclk = 0;
  const pad = new ControlPad(true, () => mclk);
  pad.buttons = UP | B | A | X | MODE;

  // Cycle 1 (TH=1): C=1, B=0, Right=1, Left=1, Down=1, Up=0 -> 0b1101110 = 0x6e
  assert.equal(pad.pins(), 0x6e);

  // Cycle 2 (1st low): 0, Start=1, A=0, 0, 0, Down=1, Up=0 -> 0b0100010 = 0x22
  mclk += 200;
  pad.select(false);
  assert.equal(pad.pins(), 0x22);

  // Cycle 3 (2nd high): normal
  mclk += 200;
  pad.select(true);
  assert.equal(pad.pins(), 0x6e);

  // Cycle 4 (2nd low): normal
  mclk += 200;
  pad.select(false);
  assert.equal(pad.pins(), 0x22);

  // Cycle 5 (3rd high): normal
  mclk += 200;
  pad.select(true);
  assert.equal(pad.pins(), 0x6e);

  // Cycle 6 (3rd low): 6-button signature -> bits 3..0 all 0 (0, Start=1, A=0, 0,0,0,0 -> 0x20)
  mclk += 200;
  pad.select(false);
  assert.equal(pad.pins(), 0x20);
  assert.equal(pad.pins() & 0x0f, 0x00);

  // Cycle 7 (4th high): 1, C=1, B=0, Mode=0, X=0, Y=1, Z=1 -> 0b1100011 = 0x63
  mclk += 200;
  pad.select(true);
  assert.equal(pad.pins(), 0x63);

  // Check each extra button individually on Cycle 7.
  for (const [mask, bit] of [
    [Z, 0],
    [Y, 1],
    [X, 2],
    [MODE, 3],
    [B, 4],
    [C, 5],
  ] as const) {
    pad.buttons = mask;
    assert.equal(pad.pins(), 0x7f & ~(1 << bit), `Cycle 7 bit ${bit}`);
  }
  pad.buttons = UP | B | A | X | MODE;

  // Cycle 8 (4th low): 0, Start=1, A=0, 1,1,1,1 -> 0x2f
  mclk += 200;
  pad.select(false);
  assert.equal(pad.pins(), 0x2f);
  assert.equal(pad.pins() & 0x0f, 0x0f);

  // Cycle 9 (5th high without timeout): wraps automatically back to Cycle 1 (normal 3-button high).
  mclk += 200;
  pad.select(true);
  assert.equal(pad.pins(), 0x6e);

  // Next low is Cycle 2 again (0x22, not 0x20).
  mclk += 200;
  pad.select(false);
  assert.equal(pad.pins(), 0x22);
});

test("6-button ControlPad resets after ~1.5 ms idle and stays aligned whether idle at TH=1 or TH=0", () => {
  let mclk = 0;
  const pad = new ControlPad(true, () => mclk);
  pad.buttons = UP | Z;

  // Advance to Cycle 6 (3rd low -> 0000).
  for (let i = 0; i < 2; i++) {
    pad.select(false);
    mclk += 100;
    pad.select(true);
    mclk += 100;
  }
  pad.select(false);
  assert.equal(pad.pins() & 0x0f, 0x00, "at Cycle 6");

  // Still inside 1.5 ms window: raising TH still yields Cycle 7 (Z pressed -> bit 0 = 0).
  mclk += PAD_TIMEOUT_MCLK;
  pad.select(true);
  assert.equal(pad.pins() & 0x01, 0, "still within timeout at exact boundary");

  // Past 1.5 ms timeout: sequence resets back to Cycle 1 (Up pressed, Z no longer on bit 0).
  pad.buttons = Z;
  mclk += PAD_TIMEOUT_MCLK + 1;
  assert.equal(pad.pins(), 0x7f, "reset after > 1.5 ms idle");

  // Leaving TH low across a full frame (~896,040 mclk) then starting with TH=1 still hits 0000 on 3rd low.
  pad.select(false);
  mclk += 896_040;
  pad.select(true); // Step 1 (Cycle 1 HI)
  pad.select(false); // Step 2 (Cycle 2 LO)
  assert.equal(pad.pins() & 0x0f, 0x03);
  pad.select(true); // Step 3 (Cycle 3 HI)
  pad.select(false); // Step 4 (Cycle 4 LO)
  assert.equal(pad.pins() & 0x0f, 0x03);
  pad.select(true); // Step 5 (Cycle 5 HI)
  pad.select(false); // Step 6 (Cycle 6 LO -> 0000)
  assert.equal(pad.pins() & 0x0f, 0x00);
  pad.select(true); // Step 7 (Cycle 7 HI -> Z pressed)
  assert.equal(pad.pins() & 0x01, 0);

  // One pulse per frame for 40 frames never reaches Cycle 6 or 7.
  pad.buttons = UP;
  for (let f = 0; f < 40; f++) {
    mclk += 896_040;
    pad.select(false);
    mclk += 100;
    pad.select(true);
    assert.equal(pad.pins() & 0x01, 0, `frame ${f}: Up reads pressed`);
  }
});

test("6-button ControlPad Mode held at power-on reset locks 3-button compatibility mode", () => {
  let mclk = 0;
  const pad = new ControlPad(true, () => mclk);
  pad.buttons = MODE | X;
  pad.reset();

  for (let i = 0; i < 3; i++) {
    pad.select(false);
    mclk += 100;
    assert.equal(pad.pins() & 0x0f, 0x03, `compat low ${i}`);
    pad.select(true);
    mclk += 100;
    assert.equal(pad.pins(), 0x7f, `compat high ${i}`);
  }

  // Power-on reset without Mode restores full 6-button behavior.
  pad.buttons = X;
  pad.reset();
  for (let i = 0; i < 2; i++) {
    pad.select(false);
    pad.select(true);
  }
  pad.select(false);
  assert.equal(pad.pins() & 0x0f, 0x00);
  pad.select(true);
  assert.equal(pad.pins() & 0x04, 0);
});

test("ControlPad snapshot/restore round-trips v2 state and accepts legacy 4-number states", () => {
  let mclk = 10_000;
  const pad = new ControlPad(true, () => mclk);
  pad.buttons = X | C;

  // Stop at Cycle 6 (3rd low) and snapshot.
  pad.select(false);
  pad.select(true);
  pad.select(false);
  pad.select(true);
  pad.select(false);
  assert.equal(pad.pins() & 0x0f, 0x00);
  const snap = pad.snapshot();
  assert.equal(snap.length, 6);
  assert.equal(snap[0], 2);

  // Restore into a fresh pad and immediately raise TH -> must still deliver Cycle 7 (X and C pressed).
  const restored = new ControlPad(true, () => mclk);
  restored.restore(snap);
  assert.equal(restored.pins() & 0x0f, 0x00);
  mclk += 500;
  restored.select(true);
  assert.equal(restored.pins(), 0x7f & ~(1 << 5) & ~(1 << 2));

  // Legacy 4-element state [buttons, th (0x40 or 0), counter, last]: keeps buttons and TH, resets sequence to step 0.
  const legacyLow = new ControlPad(true, () => mclk);
  legacyLow.restore([A | UP, 0, 5, 9999]);
  assert.equal(legacyLow.buttons, A | UP);
  assert.equal(legacyLow.pins(), 0x22); // TH=0, Cycle 1/2 normal low (not 0000 or 1111)

  const legacyHigh = new ControlPad(true, () => mclk);
  legacyHigh.restore([RIGHT | B | X, 0x40, 6, 9999]);
  assert.equal(legacyHigh.buttons, RIGHT | B | X);
  assert.equal(legacyHigh.pins(), 0x7f & ~(1 << 3) & ~(1 << 4)); // TH=1 normal (not Cycle 7 extra buttons)
});

test("IoChip models all 16 registers, power-on values, direction mixing, bit 7 latch, and 16-byte snapshot", () => {
  const mclk = 0;
  const p1 = new ControlPad(true, () => mclk);
  const p2 = new ControlPad(false, () => mclk);
  const io = new IoChip(0xa0, [p1, p2]);

  // Power-on defaults across all 16 registers.
  assert.equal(io.read(0), 0xa0, "version");
  assert.equal(io.read(1), 0x7f, "data1 idle");
  assert.equal(io.read(2), 0x7f, "data2 idle");
  assert.equal(io.read(3), 0x7f, "dataExt idle");
  assert.equal(io.read(4), 0x00, "ctrl1");
  assert.equal(io.read(5), 0x00, "ctrl2");
  assert.equal(io.read(6), 0x00, "ctrlExt");
  assert.equal(io.read(7), 0xff, "tx1");
  assert.equal(io.read(8), 0x00, "rx1");
  assert.equal(io.read(9), 0x00, "sctrl1");
  assert.equal(io.read(10), 0xff, "tx2");
  assert.equal(io.read(11), 0x00, "rx2");
  assert.equal(io.read(12), 0x00, "sctrl2");
  assert.equal(io.read(13), 0xff, "txExt");
  assert.equal(io.read(14), 0x00, "rxExt");
  assert.equal(io.read(15), 0x00, "sctrlExt");

  // Version and RxData ignore writes.
  io.write(0, 0x00);
  assert.equal(io.read(0), 0xa0);
  for (const rx of [8, 11, 14]) {
    io.write(rx, 0xaa);
    assert.equal(io.read(rx), 0x00, `rx reg ${rx} is read-only`);
  }

  // TxData is 8-bit R/W; S-Ctrl keeps bits 7..3 and clears read-only status bits 2..0.
  for (const tx of [7, 10, 13]) {
    io.write(tx, 0x5a);
    assert.equal(io.read(tx), 0x5a);
  }
  for (const sc of [9, 12, 15]) {
    io.write(sc, 0xff);
    assert.equal(io.read(sc), 0xf8, `sctrl reg ${sc} masks status bits 2..0`);
  }

  // CTRL mixes output bits from DATA latch with input bits from device, and latches DATA bit 7.
  io.write(3, 0x85); // Ext DATA: bit 7=1, bits 2,0=1, bits 6,5,4,3,1=0
  io.write(6, 0x0f); // Ext CTRL: bits 3..0 output, bits 6..4 input (pulled high -> 0x70)
  assert.equal(io.read(3), 0xf5); // bit 7 latched (0x80) | inputs (0x70) | outputs (0x05)

  // Port 1 DATA/CTRL drives pad TH without counting a false pulse when DATA=$40 precedes CTRL=$40.
  p1.buttons = X;
  io.write(1, 0x40);
  io.write(4, 0x40);
  for (let i = 0; i < 2; i++) {
    io.write(1, 0x00);
    io.write(1, 0x40);
  }
  io.write(1, 0x00);
  assert.equal(io.read(1) & 0x0f, 0x00, "6-button ID through IoChip");
  io.write(1, 0x40);
  assert.equal(io.read(1) & 0x04, 0x00, "X pressed through IoChip");

  // Changing CTRL bit 6 from 1 back to 0 lets TH float high via pull-up.
  io.write(1, 0x00); // TH driven low
  assert.equal(io.read(1) & 0x40, 0x00);
  io.write(4, 0x00); // TH now input -> floats high
  assert.equal(io.read(1) & 0x40, 0x40);

  // Port 2 3-button pad read through IoChip (including TH-interrupt enable bit 7 on CTRL).
  p2.buttons = A | RIGHT | C;
  io.write(5, 0xc0); // bit 7 TH-int enable + bit 6 TH output
  assert.equal(io.read(5), 0xc0);
  io.write(2, 0x40);
  assert.equal(io.read(2) & 0x3f, 0x3f & ~0x28);
  io.write(2, 0x00);
  assert.equal(io.read(2) & 0x30, 0x20);

  // 16-byte snapshot and restore preserve register bytes identically.
  const snap = io.snapshot();
  assert.equal(snap.length, 16);
  const io2 = new IoChip(0x20, [new ControlPad(false, () => mclk), new ControlPad(false, () => mclk)]);
  io2.restore(snap);
  assert.deepEqual(io2.snapshot(), snap);
  assert.equal(io2.read(0), 0xa0);
  assert.equal(io2.read(5), 0xc0);
  assert.equal(io2.read(7), 0x5a);
});

test("isSaveMemorySwitch matches $A130F1 only (narrowest documented address)", () => {
  assert.equal(isSaveMemorySwitch(0xa130f1), true);
  assert.equal(isSaveMemorySwitch(0x00a130f1), true);
  assert.equal(isSaveMemorySwitch(0xffa130f1), true); // 24-bit Genesis address bus
  for (const addr of [0xa130f0, 0xa130f2, 0xa130f3, 0xa130ff, 0xa13060, 0xa13061, 0xa13000, 0xa13001, 0xa10001, 0x200001]) {
    assert.equal(isSaveMemorySwitch(addr), false, `should not match $${addr.toString(16)}`);
  }
});
