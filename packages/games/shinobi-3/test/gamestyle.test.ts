import { test } from "node:test";
import assert from "node:assert/strict";
import { stripStyle, stripWatch, styleFacts } from "../gamestyle.ts";
import { open, pagePanels } from "../companion/pagepanels.ts";
import { styleScales } from "../../shared/panelstyle.ts";
import { text } from "../companion/panelstyle.ts";
import { contrast } from "../../shared/gamestyle.ts";
import type { Genesis } from "../../../machine/src/genesis.ts";

// A made-up strip with one lit dot per character and no middle right edge.
function example() {
  const vram = new Uint8Array(65536),
    reg = new Uint8Array(24),
    cram = new Uint16Array(64);
  reg[3] = 0x30;
  reg[12] = 129;
  reg[18] = 3;
  cram[9] = 0;
  cram[11] = 0xccc;
  vram.fill(0x99, 32, 47 * 32);
  for (let i = 1; i <= 45; i++) vram[32 * i] = 0xb9;
  for (const [n, word] of [
    [0, 0x8057],
    [3, 0x8058],
    [39, 0x8857],
    [64, 0x8059],
    [81, 0x802e],
    [128, 0x9057],
    [131, 0x9058],
    [167, 0x9857],
  ]) {
    vram[0xc000 + 2 * n] = word >> 8;
    vram[0xc001 + 2 * n] = word & 255;
  }
  return { vram, reg, cram };
}

test("the strip needs a complete alphabet and matching edges", () => {
  const v = example(),
    before = v.vram.slice();
  const first = stripStyle(v)!;
  assert.ok(contrast(first.text, first.back) > 4.5);
  assert.deepEqual(v.vram, before);
  assert.equal(styleFacts.charOf(1), "A");
  assert.equal(styleFacts.charOf(26), "Z");
  assert.equal(styleFacts.charOf(27), "0");
  assert.equal(styleFacts.charOf(36), "9");
  v.vram[32] = 0x99;
  assert.equal(stripStyle(v), null);
  v.vram[32] = 0xb9;
  v.vram[0xc007] = 1;
  assert.equal(stripStyle(v), null);
  assert.deepEqual(styleScales(8.13, 1, text), { body: 4, head: 5, small: 3, large: 5, button: 3 });
  assert.equal(pagePanels.displaySettings!.length, 1);
  assert.ok(pagePanels.dress);
});

test("wait for a stable legible strip, ignore cycling colours and send it again on reload", () => {
  const v = example(),
    logic = open(),
    ram = new Uint8Array(65536);
  let count = 0;
  const watch = stripWatch({ vdp: v } as Genesis, {
    push(kind, fields) {
      count++;
      logic.event!({ kind, fields, frame: 1, data: new Uint8Array() });
    },
  });
  function step(n: number) {
    for (let i = 0; i < n; i++) {
      v.cram[15]++;
      watch.afterFrame();
    }
  }
  v.cram[11] = 0;
  step(90);
  assert.equal(count, 0);
  v.cram[11] = 0xccc;
  step(30);
  assert.equal(count, 0);
  step(180);
  assert.equal(count, 1);
  assert.deepEqual(logic.observe(ram).gameStyle, stripStyle(v));
  watch.reset();
  step(60);
  assert.equal(count, 2);
});
