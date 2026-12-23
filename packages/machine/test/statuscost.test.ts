// The status read is timed from the cost of the instruction doing it (genesis.ts `instructionCost`).
// The cartridge is invented: a header and nothing else.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis, MCLK_PER_CPU_CYCLE } from "../src/genesis.ts";
import { statusReadOffset } from "../src/timing.ts";

test("a status read by an instruction in work RAM is timed from that instruction", () => {
  const rom = new Uint8Array(0x10000);
  rom.set([0x00, 0xff, 0xff, 0x00, 0x00, 0x00, 0x02, 0x00], 0);
  const m = new Genesis(rom);
  // move.w $00C00004,d0 (absolute long source: 16 cycles), placed in work RAM.
  m.ram.set([0x30, 0x39, 0x00, 0xc0, 0x00, 0x04]);
  m.cpu.pc = 0xff0000;
  m.cpu.step();
  assert.equal(m.vdp.statusReadDelay, statusReadOffset(16 * MCLK_PER_CPU_CYCLE));
});
