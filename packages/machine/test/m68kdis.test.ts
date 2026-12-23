// The development disassembler (tools/dev/m68kdis.ts): known instruction words print as expected,
// sizes are right, and a routine's start is found from an address inside it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { disassemble, format, line, romReader, routineStart } from "../../../tools/dev/m68kdis.ts";

function reader(words: number[], base = 0) {
  const rom = new Uint8Array(base + words.length * 2);
  words.forEach((w, i) => {
    rom[base + i * 2] = w >> 8;
    rom[base + i * 2 + 1] = w & 0xff;
  });
  return romReader(rom);
}

test("known words print as expected", () => {
  const cases: [number[], string][] = [
    [[0x4e75], "rts"],
    [[0x4e71], "nop"],
    [[0x7000], "moveq #$0,d0"],
    [[0x70ff], "moveq #-$1,d0"],
    [[0x31c0, 0xe3b8], "move.w d0,($FFE3B8).w"],
    [[0x47f9, 0x0004, 0xadf0], "lea ($04ADF0).l,a3"],
    [[0x48e7, 0x3f3e], "movem.l d2-d7/a2-a6,-(a7)"],
    [[0x4cdf, 0x7cfc], "movem.l (a7)+,d2-d7/a2-a6"],
    [[0x51ca, 0xfffc], "dbra d2,$FFFFFE"],
    [[0x6606], "bne.s $000008"],
    [[0x6100, 0x0010], "bsr.w $000012"],
    [[0x0241, 0x01f0], "andi.w #$01F0,d1"],
    [[0x23c1, 0x00c0, 0x0004], "move.l d1,($C00004).l"],
    [[0xd152], "add.w d0,(a2)"],
    [[0x31ea, 0x0002, 0xe3c0], "move.w $2(a2),($FFE3C0).w"],
    [[0xe58a], "lsl.l #2,d2"],
    [[0x4eba, 0xfed4], "jsr $FFFED6(pc)"],
    [[0x08f9, 0x0001, 0x00ff, 0xbf0d], "bset #1,($FFBF0D).l"],
    [[0x46df], "move.w (a7)+,sr"],
    [[0xc0fc, 0x0100], "mulu.w #$0100,d0"],
    [[0x1b7c, 0x0041, 0x0018], "move.b #$41,$18(a5)"],
    [[0xd472, 0x3002], "add.w $2(a2,d3.w),d2"],
    [[0xa000], "dc.w $A000"],
  ];
  for (const [words, text] of cases) {
    const l = line(reader(words), 0);
    assert.equal(l.text, text);
    assert.equal(l.size, text.startsWith("dc.w") ? 2 : words.length * 2, text);
  }
});

test("a range, its printed form, and where a routine starts", () => {
  // rts; moveq #1,d0; move.w d0,($FFE3B8).w; rts
  const read = reader([0x4e75, 0x7001, 0x31c0, 0xe3b8, 0x4e75], 0x100);
  const lines = disassemble(read, 0x102, 0x10a);
  assert.deepEqual(
    lines.map((l) => l.at),
    [0x102, 0x104, 0x108],
  );
  assert.equal(lines[2].ends, true);
  assert.equal(format(read, lines[1]), "000104  31C0 E3B8                 move.w d0,($FFE3B8).w");
  assert.equal(disassemble(read, 0x100, 0x10a, true).length, 1);
  assert.equal(routineStart(read, 0x104), 0x102);
});
