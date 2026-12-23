import { test } from "node:test";
import assert from "node:assert/strict";
import { readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { CRACK_STYLE } from "../gamestyle.ts";

test("The lower counter box gives the mixed-case lettering and excludes the icon tiles", () => {
  const vram = new Uint8Array(65536),
    reg = new Uint8Array(24),
    cram = new Uint16Array(64);
  reg[3] = 0x3c;
  reg[18] = 11;
  reg[12] = 0x81;
  for (let tile = 1; tile <= 0x44; tile++) {
    vram.fill(0xff, 32 * tile, 32 * tile + 32);
    vram[32 * tile] = 0xef;
  }
  cram[62] = 0xccc;
  const cells = new DataView(vram.buffer);
  [0xba, 0xbb, 0xbb, 0xbc, 0xb7, 1, 2, 0xb8, 0xc4, 0x3f, 0x3f, 0xc5].forEach((t, i) => {
    cells.setUint16(0xf000 + 128 * (i >> 2) + 2 * (i % 4), 0xe000 | t);
  });
  const vdp = { vram, reg, cram };
  const look = readGameStyle(CRACK_STYLE, vdp)!;
  assert.equal(look.text, "#cccccc");
  assert.equal(look.back, "#000000");
  const glyphs = styleGlyphs(CRACK_STYLE, look);
  assert.equal(
    glyphs.map((g) => String.fromCharCode(g.char)).join(""),
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.!,-",
  );
  assert.equal(glyphs[0].rows[0], 128);
  vram[32] = 0x32;
  assert.equal(readGameStyle(CRACK_STYLE, vdp), null);
});
