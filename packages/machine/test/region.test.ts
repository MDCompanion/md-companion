// The console's region as the version register tells it. Cartridges of our own only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, encodeState } from "../src/index.ts";
import { regionFromHeader, resolveConsole, versionRegister } from "../src/game.ts";
import type { ConsoleRegion } from "../src/game.ts";
import { Vdp } from "../src/vdp.ts";
import type { VdpHost } from "../src/vdp.ts";
import { MCLK_PER_LINE } from "../src/vdp.ts";
import { WideRenderer } from "../../wideview/render.ts";

/**
 * A 64 KB cartridge of our own: copies the version register to $FF0000 at once, then counts
 * vertical interrupts at $FF8000 and keeps a running sum of the register in d7 for ever.
 */
function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const put = (a: number, words: number[]) =>
    words.forEach((w, i) => {
      rom[a + i * 2] = w >> 8;
      rom[a + i * 2 + 1] = w & 0xff;
    });
  put(0, [0xffff, 0xff00, 0x0000, 0x0200]);
  for (let v = 2; v < 64; v++) put(v * 4, [0x0000, v === 30 ? 0x0300 : 0x01f0]);
  put(0x1f0, [0x60fe]);
  put(0x200, [
    0x13f9,
    0x00a1,
    0x0001,
    0x00ff,
    0x0000, // move.b $A10001,$FF0000
    0x33fc,
    0x8164,
    0x00c0,
    0x0004, // move.w #$8164,$C00004 (vertical interrupt on)
    0x46fc,
    0x2000, // move #$2000,sr
    0x1239,
    0x00a1,
    0x0001, // loop: move.b $A10001,d1
    0xde81, // add.l d1,d7
    0x60f8, // bra.s loop
  ]);
  put(0x300, [0x5278, 0x8000, 0x4e73]); // addq.w #1,$FF8000 ; rte
  return rom;
}

test("the version register answers each region's value", () => {
  const cases: [ConsoleRegion | undefined, number][] = [
    [undefined, 0xa0],
    ["overseas", 0xa0],
    ["japan", 0x20],
    ["europe", 0xe0],
  ];
  for (const [region, value] of cases) {
    assert.equal(versionRegister(region), value, String(region));
    const m = new Genesis(cart(), { version: versionRegister(region) });
    m.runFrame();
    assert.equal(m.ram[0], value, `the game read ${String(region)}`);
    assert.equal(m.read8(0xa10001), value);
  }
});

test("a machine given no region runs bit-identically to one with no version register set", () => {
  const before = new Genesis(cart(), { sound: true });
  const now = new Genesis(cart(), { sound: true, version: versionRegister(undefined) });
  for (let f = 0; f < 120; f++) {
    before.runFrame();
    now.runFrame();
  }
  assert.ok((before.ram[0x8000] << 8) | before.ram[0x8001], "the interrupts ran");
  assert.deepEqual(encodeState(now.snapshot()), encodeState(before.snapshot()));
  // And a region does change what the game sees, so the comparison above can fail.
  const europe = new Genesis(cart(), { sound: true, version: versionRegister("europe") });
  for (let f = 0; f < 120; f++) europe.runFrame();
  assert.notDeepEqual(encodeState(europe.snapshot()), encodeState(before.snapshot()));
});

test("a Europe-only header is PAL, and a US or Japanese header is not", () => {
  assert.equal(regionFromHeader("E"), "europe");
  assert.equal(regionFromHeader("8"), "europe");
  assert.equal(regionFromHeader("U"), undefined);
  assert.equal(regionFromHeader("J"), undefined);
  assert.equal(regionFromHeader("JUE"), undefined);
  assert.equal(regionFromHeader("UE"), undefined);
  assert.equal(regionFromHeader("JE"), undefined);
  assert.equal(resolveConsole("japan", "E", "auto"), "japan");
  assert.equal(resolveConsole(undefined, "E", "auto"), "europe");
  assert.equal(resolveConsole("europe", "E", "60"), "overseas");
  assert.equal(resolveConsole(undefined, "U", "50"), "europe");
  assert.equal(resolveConsole(undefined, "U", undefined), undefined);
});

/** A host whose clock reads as `mclk`, so the beam position can be checked at one moment. */
function hostAt(mclk: number): VdpHost {
  return {
    dmaRead16: () => 0,
    cpuMclk: () => mclk,
    setCpuMclk: () => undefined,
    setIrq: () => undefined,
    openBus: () => 0,
    count: () => undefined,
  };
}

test("PAL runs 313 lines at the PAL pitch, and Japan stays on the 60 Hz frame", () => {
  const ntsc = new Vdp(hostAt(0));
  const pal = new Vdp(hostAt(0), true);
  assert.equal(ntsc.linesPerFrame, 262);
  assert.equal(pal.linesPerFrame, 313);
  assert.equal(ntsc.readStatus() & 1, 0);
  assert.equal(pal.readStatus() & 1, 1);
  assert.equal(ntsc.readHV() >> 8, 0xe0);
  assert.equal(pal.readHV() >> 8, 0xe0);
  assert.equal(new Vdp(hostAt(11 * MCLK_PER_LINE)).readHV() >> 8, 0xe5);
  assert.equal(new Vdp(hostAt(32 * MCLK_PER_LINE), true).readHV() >> 8, 0x00);
  assert.equal(new Vdp(hostAt(35 * MCLK_PER_LINE), true).readHV() >> 8, 0xca);
  assert.equal(new Vdp(hostAt(88 * MCLK_PER_LINE), true).readHV() >> 8, 0xff);

  const rate = (version: number) => {
    const m = new Genesis(cart(), { sound: { sampleRate: 48000 }, version });
    for (let i = 0; i < 5; i++) m.runFrame();
    const start = m.sound!.stats.samples;
    const cycles = m.cpu.cycles;
    for (let i = 0; i < 10; i++) m.runFrame();
    return { samples: (m.sound!.stats.samples - start) / 10, cycles: m.cpu.cycles - cycles };
  };
  const overseas = rate(0xa0);
  const japan = rate(0x20);
  const europe = rate(0xe0);
  assert.equal(japan.cycles, overseas.cycles);
  assert.equal(japan.samples, overseas.samples);
  assert.ok(Math.abs(overseas.samples - 800.9) < 2, `ntsc samples ${overseas.samples}`);
  assert.ok(Math.abs(europe.samples - 965.8) < 2, `pal samples ${europe.samples}`);
  const ratio = europe.cycles / overseas.cycles;
  assert.ok(ratio > 1.15 && ratio < 1.24, `frame length ratio ${ratio}`);
});

/** Same as `cart`, but register 1 bit 3 is set: the taller picture, which only PAL draws. */
function tallCart(): Uint8Array {
  const rom = cart();
  // The second instruction is move.w #$8164,$C00004. Bit 3 of the value asks for 240 lines.
  rom[0x20c] = 0x81;
  rom[0x20d] = 0x6c;
  return rom;
}

test("a PAL picture is 240 lines when the game asks, and an NTSC picture stays 224", () => {
  const pal = new Vdp(hostAt(0), true);
  pal.reg[1] = 0x08;
  assert.equal(pal.beginFrame(), 240);
  assert.equal(pal.readHV() >> 8, 0xf0);
  const ntsc = new Vdp(hostAt(0));
  ntsc.reg[1] = 0x08;
  assert.equal(ntsc.beginFrame(), 224);
  assert.equal(ntsc.readHV() >> 8, 0xe0);
  assert.equal(new Vdp(hostAt(0), true).beginFrame(), 224);

  const chip = new Vdp(hostAt(0), true);
  chip.reg[1] = 0x08;
  chip.reg[7] = 0x00;
  chip.cram[0] = 0x000e;
  chip.beginFrame();
  const picture = new WideRenderer(chip, { top: 8, bottom: 8 });
  for (let y = 0; y < chip.pictureLines; y++) picture.renderLine(y);
  assert.equal(picture.pictureHeight, 240);
  assert.equal(picture.outHeight, 256);
  const row = (y: number) => picture.pixels[(8 + y) * picture.outWidth];
  assert.equal(row(230), row(0));
  assert.notEqual(row(230), picture.pixels[0]);

  const europe = new Genesis(tallCart(), { version: 0xe0, render: true });
  const overseas = new Genesis(tallCart(), { version: 0xa0, render: true });
  for (let i = 0; i < 3; i++) {
    europe.runFrame();
    overseas.runFrame();
  }
  assert.equal(europe.vdp.pictureLines, 240);
  assert.equal(europe.renderer!.outHeight, 240);
  assert.equal(overseas.vdp.pictureLines, 224);
  assert.equal(overseas.renderer!.outHeight, 224);
  assert.equal((europe.ram[0x8000] << 8) | europe.ram[0x8001], 3);
});
