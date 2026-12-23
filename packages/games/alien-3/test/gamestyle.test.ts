import assert from "node:assert/strict";
import test from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { alienStyle, readAlienStyle } from "../gamestyle.ts";

test("the options letters use line three and an empty frame without changing video memory", () => {
  const vram = new Uint8Array(65536);
  const cram = new Uint16Array(64);
  cram[49] = 0xeee;
  assert.equal(readAlienStyle(vram, cram), null);
  for (let code = 0x22; code <= 0x5a; code++) vram[(alienStyle.fontTile + code) * 32] = 0x10;
  const original = vram.slice();
  const look = readAlienStyle(vram, cram);
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.equal(base64ToBytes(look.glyphs)![(0x41 - 1) * 8], 0x80);
  assert.deepEqual(base64ToBytes(look.frame), new Uint8Array(24 * 24));
  assert.deepEqual(vram, original);
});
