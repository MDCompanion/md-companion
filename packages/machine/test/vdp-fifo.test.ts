import { test } from "node:test";
import assert from "node:assert/strict";
import { Vdp } from "../src/vdp.ts";
import type { VdpHost } from "../src/vdp.ts";

function makeVdp(dmaMem: Uint16Array) {
  let mclk = 0;
  const host: VdpHost = {
    dmaRead16(addr) {
      return dmaMem[(addr >>> 1) & (dmaMem.length - 1)] ?? 0;
    },
    cpuMclk: () => mclk,
    setCpuMclk: (t) => {
      mclk = t;
    },
    setIrq: () => {},
    openBus: () => 0,
    count: () => {},
  };
  const vdp = new Vdp(host);
  vdp.writeControl(0x8154); // DISP=1, DMA enable=1, Mode 5=1
  vdp.writeControl(0x8f02); // auto-increment = 2
  return vdp;
}

test("68000-bus DMA words enter the 4-word Write FIFO ring buffer", () => {
  const dmaMem = new Uint16Array([0xabcd, 0x1234, 0x5678, 0x9ef0]);
  const vdp = makeVdp(dmaMem);

  // Set CRAM[0] = 0x0246 via Data Port first (overwritten in FIFO by the 4-word DMA below).
  vdp.writeControl(0xc000);
  vdp.writeControl(0x0000);
  vdp.writeData(0x0246);

  // 4-word 68000-bus DMA from source word 0 to VRAM 0x0000.
  vdp.writeControl(0x9304); // length low = 4
  vdp.writeControl(0x9400); // length high = 0
  vdp.writeControl(0x9500); // source low = 0
  vdp.writeControl(0x9600); // source mid = 0
  vdp.writeControl(0x9700); // source high = 0, mode = 68k->VDP
  vdp.writeControl(0x4000); // VRAM write @ 0x0000
  vdp.writeControl(0x0080); // CD5=1 (DMA)

  // Read CRAM[0]: unused bits (0xF111) come from the oldest of the 4 DMA words (0xABCD).
  vdp.writeControl(0x0000);
  vdp.writeControl(0x0020); // CRAM read @ 0x0000
  assert.equal(vdp.readData(), (0x0246 & 0x0eee) | (0xabcd & 0xf111));
});

test("CRAM and VSRAM DMA fill write the oldest queued FIFO word", () => {
  const vdp = makeVdp(new Uint16Array(4));

  // Push 3 words into VRAM so the 4-word FIFO ring holds [0x0222, 0x0444, 0x0666, 0x0000].
  // After the triggering Data Port write (4th write: 0x0888), the ring holds
  // [0x0222, 0x0444, 0x0666, 0x0888] and the next/oldest slot is 0x0222.
  vdp.writeControl(0x4000);
  vdp.writeControl(0x0000);
  vdp.writeData(0x0222);
  vdp.writeData(0x0444);
  vdp.writeData(0x0666);

  // Arm CRAM DMA fill of length 2 at CRAM[0].
  vdp.writeControl(0x9302);
  vdp.writeControl(0x9400);
  vdp.writeControl(0x9780); // DMD = 10 (fill)
  vdp.writeControl(0xc000); // CRAM write @ 0
  vdp.writeControl(0x0080); // CD5 = 1
  vdp.writeData(0x0888); // initial write to CRAM[0], then fill writes CRAM[1..2]

  assert.equal(vdp.cram[0], 0x0888 & 0x0eee);
  assert.equal(vdp.cram[1], 0x0222 & 0x0eee);
  assert.equal(vdp.cram[2], 0x0222 & 0x0eee);

  // Now arm VSRAM DMA fill of length 2 at VSRAM[0]; ring currently has
  // [0x0222, 0x0444, 0x0666, 0x0888] with next index at 0 (0x0222).
  // The triggering write 0x0555 overwrites index 0, leaving index 1 (0x0444) as oldest.
  vdp.writeControl(0x9302);
  vdp.writeControl(0x9400);
  vdp.writeControl(0x9780);
  vdp.writeControl(0x4000); // VSRAM write @ 0
  vdp.writeControl(0x0090); // CD5=1, CD2=1 (VSRAM)
  vdp.writeData(0x0555);

  assert.equal(vdp.vsram[0], 0x0555 & 0x07ff);
  assert.equal(vdp.vsram[1], 0x0444 & 0x07ff);
  assert.equal(vdp.vsram[2], 0x0444 & 0x07ff);
});
