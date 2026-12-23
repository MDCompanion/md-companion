// Bus and MC68000 timing checks. The § numbers are the sections of timing.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUSREQ_GRANT_MCLK,
  E_CLOCK_PERIOD_68K,
  INT_ACK_BASE_68K,
  INT_ACK_BASE_MCLK,
  INT_ACK_MAX_MCLK,
  INT_ACK_MIN_MCLK,
  MCLK_PER_68K,
  MCLK_PER_LINE,
  MCLK_PER_Z80,
  POWER_ON_MCLK,
  PREFETCH_MCLK,
  REFRESH_PERIOD_68K,
  REFRESH_PERIOD_MCLK,
  REFRESH_STALL_68K,
  REFRESH_STALL_MCLK,
  RESET_MCLK,
  RESET_SEQUENCE_68K,
  RESET_SEQUENCE_MCLK,
  VPA_MAX_WAIT_68K,
  VPA_MIN_WAIT_68K,
  interruptAckClocks,
  interruptDelayAfterEnable,
  readZ80BusReqByte,
  readZ80BusReqWord,
  readsBeforeWrite,
  refreshStall,
  statusReadOffset,
  z80BusGranted,
} from "../src/timing.ts";

test("clock constants and §1 autovector interrupt acknowledge range (350..413 MCLK)", () => {
  assert.equal(MCLK_PER_68K, 7);
  assert.equal(MCLK_PER_Z80, 15);
  assert.equal(MCLK_PER_LINE, 3420);

  // Base M68000UM 44(5/3) = 308 MCLK; /VPA E-clock adds 6..15 68k clocks -> 50..59 (350..413 MCLK).
  assert.equal(INT_ACK_BASE_68K, 44);
  assert.equal(INT_ACK_BASE_MCLK, 308);
  assert.equal(E_CLOCK_PERIOD_68K, 10);
  assert.equal(VPA_MIN_WAIT_68K, 6);
  assert.equal(VPA_MAX_WAIT_68K, 15);
  assert.equal(INT_ACK_MIN_MCLK, 350);
  assert.equal(INT_ACK_MAX_MCLK, 413);

  // Phase 0 = E falling edge (Best Case, Figure B-2: 50 clocks = 350 MCLK).
  // Phase 1 = just missed E falling edge (Worst Case, Figure B-3: 59 clocks = 413 MCLK).
  // Phases 2..9 decrease by 1 clock per step toward the next E falling edge (58..51 clocks).
  assert.equal(interruptAckClocks(), 350);
  assert.equal(interruptAckClocks(0), 350);
  assert.equal(interruptAckClocks(1), 413);
  for (let p = 1; p < 10; p++) {
    assert.equal(interruptAckClocks(p), (50 + (10 - p)) * 7);
  }
  // Wraps modulo 10 (including full 68000 clock counts and negative inputs).
  assert.equal(interruptAckClocks(10), 350);
  assert.equal(interruptAckClocks(11), 413);
  assert.equal(interruptAckClocks(19), 357);
  assert.equal(interruptAckClocks(-1), 357);
});

test("§2 interrupt enable latency: 1 instruction for VDP register, 0 for SR", () => {
  assert.equal(interruptDelayAfterEnable("vdp-register"), 1);
  assert.equal(interruptDelayAfterEnable("status-register"), 0);
});

test("§3 power-on and reset sequence constants (40 68k clocks = 280 MCLK)", () => {
  assert.equal(RESET_SEQUENCE_68K, 40);
  assert.equal(RESET_SEQUENCE_MCLK, 280);
  assert.equal(POWER_ON_MCLK, 280);
  assert.equal(RESET_MCLK, 280);
});

test("§4 DRAM refresh stall: 2 of 128 68k clocks (14 of 896 MCLK), only on bus", () => {
  assert.equal(REFRESH_PERIOD_68K, 128);
  assert.equal(REFRESH_PERIOD_MCLK, 896);
  assert.equal(REFRESH_STALL_68K, 2);
  assert.equal(REFRESH_STALL_MCLK, 14);

  // No crossing inside a single 896-MCLK window.
  assert.equal(refreshStall(0, 895, true), 0);
  // Crossing 1 boundary at 896 MCLK stalls 14 MCLK.
  assert.equal(refreshStall(0, 896, true), 14);
  assert.equal(refreshStall(880, 910, true), 14);
  // Crossing 3 boundaries across a 3,420-MCLK scanline (896, 1792, 2688).
  assert.equal(refreshStall(0, MCLK_PER_LINE, true), 3 * 14);

  // Internal CPU cycles (onBus = false) lose 0 MCLK even across multiple refresh ticks.
  assert.equal(refreshStall(0, MCLK_PER_LINE, false), 0);
  assert.equal(refreshStall(880, 910, false), 0);

  // Empty or reversed spans return 0.
  assert.equal(refreshStall(896, 896, true), 0);
  assert.equal(refreshStall(1000, 500, true), 0);
});

test("§5 readsBeforeWrite detects dummy-read and true RMW memory opcodes and excludes non-RMW", () => {
  // Dummy read-before-write instructions (memory destinations).
  assert.equal(readsBeforeWrite(0x4250), true); // CLR.W (A0)
  assert.equal(readsBeforeWrite(0x42b9), true); // CLR.L (xxx).L
  assert.equal(readsBeforeWrite(0x4210), true); // CLR.B (A0)
  assert.equal(readsBeforeWrite(0x50d0), true); // ST (A0) (Scc)
  assert.equal(readsBeforeWrite(0x57f9), true); // SEQ (xxx).L (Scc)
  assert.equal(readsBeforeWrite(0x40d0), true); // MOVE SR, (A0)
  assert.equal(readsBeforeWrite(0x40f8), true); // MOVE SR, (xxx).W

  // True RMW unary and special memory instructions.
  assert.equal(readsBeforeWrite(0x4050), true); // NEGX.W (A0)
  assert.equal(readsBeforeWrite(0x4450), true); // NEG.W (A0)
  assert.equal(readsBeforeWrite(0x4650), true); // NOT.W (A0)
  assert.equal(readsBeforeWrite(0x4810), true); // NBCD (A0)
  assert.equal(readsBeforeWrite(0x4ad0), true); // TAS (A0)

  // Memory shifts/rotates, bit ops, immediate/quick/reg-to-mem ALU, predecrement BCD/X.
  assert.equal(readsBeforeWrite(0xe0d0), true); // ASR (A0)
  assert.equal(readsBeforeWrite(0xe7d9), true); // ROL (A1)+
  assert.equal(readsBeforeWrite(0x08d0), true); // BSET #imm, (A0)
  assert.equal(readsBeforeWrite(0x0190), true); // BCLR D0, (A0)
  assert.equal(readsBeforeWrite(0x0150), true); // BCHG D0, (A0)
  assert.equal(readsBeforeWrite(0x0050), true); // ORI.W #imm, (A0)
  assert.equal(readsBeforeWrite(0x0690), true); // ADDI.L #imm, (A0)
  assert.equal(readsBeforeWrite(0x5250), true); // ADDQ.W #1, (A0)
  assert.equal(readsBeforeWrite(0x5350), true); // SUBQ.W #1, (A0)
  assert.equal(readsBeforeWrite(0xd150), true); // ADD.W D0, (A0)
  assert.equal(readsBeforeWrite(0xb150), true); // EOR.W D0, (A0)
  assert.equal(readsBeforeWrite(0xc108), true); // ABCD -(A0), -(A0)
  assert.equal(readsBeforeWrite(0x8108), true); // SBCD -(A0), -(A0)
  assert.equal(readsBeforeWrite(0xd148), true); // ADDX.W -(A0), -(A0)
  assert.equal(readsBeforeWrite(0x9188), true); // SUBX.L -(A0), -(A0)

  // Register-direct targets do NOT perform a memory bus read-before-write.
  assert.equal(readsBeforeWrite(0x4240), false); // CLR.W D0
  assert.equal(readsBeforeWrite(0x50c0), false); // ST D0
  assert.equal(readsBeforeWrite(0x40c0), false); // MOVE SR, D0
  assert.equal(readsBeforeWrite(0x4440), false); // NEG.W D0
  assert.equal(readsBeforeWrite(0x4640), false); // NOT.W D0
  assert.equal(readsBeforeWrite(0x51c8), false); // DBF D0, label (DBcc, not Scc)
  assert.equal(readsBeforeWrite(0x4840), false); // SWAP D0 (not NBCD)
  assert.equal(readsBeforeWrite(0xc100), false); // ABCD D0, D0 (register form)
  assert.equal(readsBeforeWrite(0xd140), false); // ADDX.W D0, D0 (register form)
  assert.equal(readsBeforeWrite(0xc140), false); // EXG D0, D0

  // Read-only, pure-write, and control instructions return false.
  assert.equal(readsBeforeWrite(0x4a50), false); // TST.W (A0)
  assert.equal(readsBeforeWrite(0x4afc), false); // ILLEGAL
  assert.equal(readsBeforeWrite(0x0810), false); // BTST #imm, (A0)
  assert.equal(readsBeforeWrite(0x0110), false); // BTST D0, (A0)
  assert.equal(readsBeforeWrite(0x0c50), false); // CMPI.W #imm, (A0)
  assert.equal(readsBeforeWrite(0x007c), false); // ORI #imm, SR
  assert.equal(readsBeforeWrite(0x3080), false); // MOVE.W D0, (A0)
  assert.equal(readsBeforeWrite(0x3010), false); // MOVE.W (A0), D0
  assert.equal(readsBeforeWrite(0x4e71), false); // NOP
  assert.equal(readsBeforeWrite(0x4e75), false); // RTS
  assert.equal(readsBeforeWrite(0x46fc), false); // MOVE #imm, SR
});

test("§6 Z80 $A11100 bus request/reset states and BUSREQ_GRANT_MCLK", () => {
  assert.equal(BUSREQ_GRANT_MCLK, 90);

  // Only (requested=true, reset=false, granted=true) grants the bus (bit 8 = 0).
  const granted = { requested: true, reset: false, granted: true };
  assert.equal(z80BusGranted(granted), true);
  assert.equal(z80BusGranted(granted), true);
  assert.equal(readZ80BusReqWord(granted), 0x0000);
  assert.equal(readZ80BusReqByte(granted), 0x00);
  // Open-bus bits are preserved outside bit 8 (word) / bit 0 (byte).
  assert.equal(readZ80BusReqWord(granted, 0xa5ff), 0xa4ff);
  assert.equal(readZ80BusReqByte(granted, 0xa5), 0xa4);

  // All other 7 combinations return bit 8 = 1 (byte bit 0 = 1).
  const deniedStates = [
    { requested: false, reset: false, granted: false },
    { requested: false, reset: false, granted: true },
    { requested: false, reset: true, granted: false },
    { requested: false, reset: true, granted: true },
    { requested: true, reset: false, granted: false },
    { requested: true, reset: true, granted: false },
    { requested: true, reset: true, granted: true }, // Z80 held in reset forces /BUSACK inactive
  ];
  for (const s of deniedStates) {
    assert.equal(z80BusGranted(s), false);
    assert.equal(readZ80BusReqWord(s), 0x0100);
    assert.equal(readZ80BusReqByte(s), 0x01);
    assert.equal(readZ80BusReqWord(s, 0x4e71), 0x4f71);
    assert.equal(readZ80BusReqByte(s, 0x4e), 0x4f);
  }
});

test("§7 VDP status read offset samples before trailing 4-clock (28 MCLK) prefetch", () => {
  assert.equal(PREFETCH_MCLK, 28);
  // MOVE.W (A0), D0 = 8 68k clocks = 56 MCLK -> read finishes at 28 MCLK.
  assert.equal(statusReadOffset(56), 28);
  // MOVE.W ($C00004).W, D0 = 12 68k clocks = 84 MCLK -> read finishes at 56 MCLK.
  assert.equal(statusReadOffset(84), 56);
  // MOVE.W ($C00004).L, D0 = 16 68k clocks = 112 MCLK -> read finishes at 84 MCLK.
  assert.equal(statusReadOffset(112), 84);
  // BTST #3, ($C00005).L = 20 68k clocks = 140 MCLK -> read finishes at 112 MCLK.
  assert.equal(statusReadOffset(140), 112);
  // Clamps at 0 for degenerate inputs <= 28 MCLK.
  assert.equal(statusReadOffset(28), 0);
  assert.equal(statusReadOffset(14), 0);
});
