import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { actLayout } from "../../shared/chunkedlevel.ts";
import { LEVEL } from "../wideview.ts";
import { pieces } from "../objects.ts";
import { status } from "../status.ts";

function put(bytes: Uint8Array, at: number, value: number) {
  bytes[at] = value >>> 8;
  bytes[at + 1] = value;
}

test("whole-plane scroll is opt-in and only a framed row covers the map", () => {
  const m = new Genesis(new Uint8Array(0x100000));
  const { reg, vram } = m.vdp;
  reg[12] = 0x81;
  reg[16] = 1;
  reg[2] = 0x30;
  reg[4] = 7;
  assert.equal(actLayout(m), false);
  assert.equal(actLayout(m, true), true);
  // Window straddling the name table's right edge.
  put(vram, 0xc000 + 60 * 2, 0x8032);
  assert.equal(LEVEL.overlay!(m, 65 * 8, 0, 0x8035), false);
  put(vram, 0xc000 + 19 * 2, 0x8832);
  assert.equal(LEVEL.overlay!(m, 65 * 8, 0, 0x8035), true);
  assert.equal(LEVEL.overlay!(m, 65 * 8, 0, 0x6035), false);
  assert.equal(LEVEL.overlay!(m, 84 * 8, 0, 0x8035), false);
});

test("a mirrored sprite moves from the queue into the console clip without a second copy", () => {
  const r = new Uint8Array(65536),
    rom = new Uint8Array(128),
    out = new Int16Array(4);
  put(r, 0xfc9e, 0xf202);
  put(r, 0xf200, 0x9000);
  put(r, 0x9000, 1);
  put(r, 0x9022, 32);
  put(r, 0x9010, 340);
  put(rom, 32, 8);
  put(rom, 42, 0x8004);
  rom.set([0, 4, 0, 7, 4], 50);
  assert.equal(pieces(rom, r, out), 1);
  assert.deepEqual([...out], [320, 0, 4, 0x807]);
  put(r, 0x8510, 1);
  assert.equal(pieces(rom, r, out), 0);
});

test("status follows the stage through pause and stays off in two-player mode", () => {
  const r = new Uint8Array(65536);
  put(r, 0xffda, 4);
  put(r, 0xfd52, 2);
  r[0xa038] = 6;
  assert.equal(status(r), null);
  for (const mode of [3, 0x800c]) {
    put(r, 0xffd0, mode);
    assert.deepEqual(status(r), { stage: 4, lives: 2, cards: 6 });
  }
  r[0xffd8] = 2;
  assert.equal(status(r), null);
});
