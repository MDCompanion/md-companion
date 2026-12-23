// Invented video memory: horizontal scroll mode 1 repeats the first eight lines, and a sprite is
// drawn from the chip's latched table with nine bits of Y.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../src/index.ts";
import type { Renderer } from "../src/render.ts";
import { drawWide } from "../../wideview/render.ts";
import type { WideRenderer } from "../../wideview/render.ts";

function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  const w32 = (a: number, v: number) => {
    w16(a, v >>> 16);
    w16(a + 2, v & 0xffff);
  };
  w32(0, 0xffffff00);
  w32(4, 0x200);
  w16(0x1f0, 0x60fe);
  for (let v = 2; v < 64; v++) w32(v * 4, 0x1f0);
  w16(0x200, 0x60fe);
  return rom;
}

function machine(wide = false): { m: Genesis; r: Renderer } {
  const m = new Genesis(cart(), { render: wide ? drawWide : true });
  const r = m.renderer as Renderer;
  const ctl = (w: number) => m.write16(0xc00004, w);
  const at = (addr: number, code: number) => {
    ctl(code | (addr & 0x3fff));
    ctl(addr >> 14);
  };
  for (const w of [0x8004, 0x8144, 0x8c81, 0x8f02, 0x8230, 0x8407, 0x857c, 0x8d3f, 0x9001, 0x8700]) ctl(w);
  at(0x0002, 0xc000);
  m.write16(0xc00000, 0x000e);
  at(32, 0x4000);
  for (let i = 0; i < 16; i++) m.write16(0xc00000, 0x1111);
  at(0xc000, 0x4000);
  m.write16(0xc00000, 0x0001);
  return { m, r };
}

function red(r: Renderer, x: number, y: number): boolean {
  return (r.pixels[y * r.outWidth + x] & 0xff) === 238;
}

function scroll(m: Genesis, line: number, value: number): void {
  const ctl = (w: number) => m.write16(0xc00004, w);
  const addr = 0xfc00 + line * 4;
  ctl(0x4000 | (addr & 0x3fff));
  ctl(addr >> 14);
  m.write16(0xc00000, value);
}

test("scroll mode 1 uses the first eight lines, and modes 2 and 3 keep their own rows", () => {
  const { m, r } = machine();
  const ctl = (w: number) => m.write16(0xc00004, w);
  scroll(m, 0, 0);
  scroll(m, 1, 8);
  ctl(0x8b01);
  r.renderLine(0);
  r.renderLine(1);
  assert.equal(red(r, 0, 0), true);
  assert.equal(red(r, 0, 1), false);
  ctl(0x8b02);
  r.renderLine(1);
  assert.equal(red(r, 0, 1), true);
  scroll(m, 8, 8);
  r.renderLine(8);
  assert.equal(red(r, 0, 8), false);
  ctl(0x8b03);
  r.renderLine(1);
  assert.equal(red(r, 0, 1), false);
});

test("the wide picture's plane uses the same scroll row", () => {
  const made = machine(true);
  const m = made.m;
  const r = made.r as WideRenderer;
  r.setView(16, 16, 16, 16);
  r.around = "playfield";
  r.panelsAtEdges = false;
  scroll(m, 0, 0);
  scroll(m, 1, 496);
  m.write16(0xc00004, 0x8b01);
  r.renderLine(0);
  r.renderLine(1);
  assert.equal(red(r, 0, r.top), false);
  assert.equal(red(r, 0, r.top + 1), true);
});

function sprite(m: Genesis, yWord: number): Renderer {
  const r = m.renderer as Renderer;
  const ctl = (w: number) => m.write16(0xc00004, w);
  ctl(0x4000 | (0xf800 & 0x3fff));
  ctl(0xf800 >> 14);
  for (const w of [yWord, 0x0000, 0x2001, 128 + 16]) m.write16(0xc00000, w);
  atPalette(m);
  return r;
}

function atPalette(m: Genesis): void {
  const ctl = (w: number) => m.write16(0xc00004, w);
  ctl(0xc000 | 0x0022);
  ctl(0);
  m.write16(0xc00000, 0x0e00);
}

function blue(r: Renderer, x: number, y: number): boolean {
  const v = r.pixels[y * r.outWidth + x];
  return ((v >> 16) & 0xff) === 238 && (v & 0xff) === 0;
}

test("a sprite keeps nine bits of Y from the latched table", () => {
  const high = machine();
  const r1 = sprite(high.m, 0x0280);
  r1.renderLine(0);
  assert.equal(blue(r1, 17, 0), true);
  const moved = machine();
  const r2 = sprite(moved.m, 128);
  moved.m.vdp.vram[0xf800] = 0x01;
  moved.m.vdp.vram[0xf801] = 0x90;
  r2.renderLine(0);
  assert.equal(blue(r2, 17, 0), true);
});
