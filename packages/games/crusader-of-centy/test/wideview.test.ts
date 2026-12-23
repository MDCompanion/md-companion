import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import type { Genesis, MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { mapEntry, field } from "../wideview.ts";
import { checkWide } from "../tools/widecheck.ts";

function put(ram: Uint8Array, at: number, value: number) {
  ram[at] = value >> 8;
  ram[at + 1] = value;
}

test("a map word chooses a four-cell dictionary block, and off-map cells are empty", () => {
  const ram = new Uint8Array(65536);
  put(ram, 0x2c04 + 4 * 3 + 2, 0x8c02);
  for (let i = 0; i < 4; i++) put(ram, 16 + i * 2, 0x8123 + i);
  assert.deepEqual(
    [mapEntry(ram, 4, 4, 2, 6), mapEntry(ram, 4, 4, 3, 6), mapEntry(ram, 4, 4, 2, 7), mapEntry(ram, 4, 4, 3, 7)],
    [0x8123, 0x8124, 0x8125, 0x8126],
  );
  assert.equal(mapEntry(ram, 4, 4, 4, 6), 0);
  assert.equal(mapEntry(ram, 4, 4, -1, 6), 0);
  assert.equal(mapEntry(ram, 4, 4, 2, 8), 0);
});

test("the real map-write pointer chooses plane A or B and unwraps the scrolling cell ring", () => {
  const ram = new Uint8Array(65536),
    vram = new Uint8Array(65536);
  const reg = new Uint8Array(24),
    vsram = new Uint16Array(40);
  const m = { ram, vdp: { reg, vram, vsram } } as unknown as Genesis;
  reg[4] = 7;
  reg[2] = 0x30;
  reg[12] = 1;
  reg[13] = 0x3c;
  reg[16] = 1;
  put(ram, 0xfe76, 1);
  put(ram, 0xac00, 1);
  put(ram, 0xa504, 98);
  put(ram, 0xa506, 21);
  put(ram, 0xa50c, 31);
  put(ram, 0xa50e, 15);
  put(ram, 0xa518, 256);
  put(ram, 0xa51a, 254);
  put(ram, 0xa51c, 63);
  put(ram, 0xa502, 0xe000 + 15 * 256 + 31 * 4);
  put(vram, 0xf002, 4);
  vsram[1] = 240;
  assert.deepEqual(field(m), { area: 1, layer: 1, stride: 256, rows: 64, x: 1580, y: 336, hs: 4, vs: 240 });
  put(ram, 0xa502, 0xc000 + 15 * 256 + 31 * 4);
  put(vram, 0xf000, 4);
  vsram[0] = 240;
  assert.equal(field(m)?.layer, 0);
  put(ram, 0xa502, 0xff00);
  assert.equal(field(m), null, "a loading or stale map pointer cannot widen");
  put(ram, 0xa502, 0xc000 + 15 * 256 + 31 * 4);
  put(ram, 0xac00, 0);
  assert.equal(field(m), null, "the menu cannot widen");
  put(ram, 0xac00, 1);
  put(ram, 0xfe76, 0xffff);
  assert.equal(field(m), null, "the world map cannot widen");
});

for (const release of ["US", "EU"] as const) {
  const romPath = process.env[`CENTY_${release}_ROM`],
    statePath = process.env[`CENTY_${release}_TOWN`];
  test(`${release}: scrolling town and menu preserve the console picture and state while widening scenery`, {
    skip: !romPath || !statePath || !existsSync(romPath) || !existsSync(statePath),
    timeout: 90000,
  }, (t) => {
    const result = checkWide(new Uint8Array(readFileSync(romPath!)), decodeState(new Uint8Array(readFileSync(statePath!))) as MachineState);
    t.diagnostic(JSON.stringify(result));
    assert.ok(result.wideFrames > 200);
    assert.ok(result.matchedCells > 100);
    assert.ok(result.enteredSprites > 0, "pieces outside the console were later seen entering it");
  });
}

for (const release of ["US", "EU"] as const) {
  const romPath = process.env[`CENTY_${release}_ROM`],
    statePath = process.env[`CENTY_${release}_CASTLE`];
  test(`${release}: the castle streams the other plane, and menus still return to the ordinary picture`, {
    skip: !romPath || !statePath || !existsSync(romPath) || !existsSync(statePath),
    timeout: 90000,
  }, (t) => {
    const result = checkWide(
      new Uint8Array(readFileSync(romPath!)),
      decodeState(new Uint8Array(readFileSync(statePath!))) as MachineState,
      true,
    );
    t.diagnostic(JSON.stringify(result));
    assert.ok(result.wideFrames > 200);
    assert.ok(result.matchedCells > 0);
  });
}
