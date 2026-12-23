import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { findGames } from "../../library.ts";
import { scratchCpu } from "../../shared/scratchcpu.ts";
import { u16 } from "../../shared/bytes.ts";
import { AREA, LOADED_WIDTH } from "../companion.ts";
import { AREA_COUNT, AREA_RECORD, AREA_TABLE, areaLayout, tileWord } from "../layout.ts";
import { areaEntry, LAYOUT, UNCHECKED_AREA } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");

test("each margin column agrees with the cartridge's own loader and plane A drawer", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (let area = 0; area < AREA_COUNT; area++) {
    // Only the isolated decoder sees these inputs. A0 points to a record.
    const { cpu, bytes, ok } = scratchCpu(rom);
    const data = new DataView(bytes.buffer);
    data.setUint16(AREA, area);
    cpu.r[8] = AREA_TABLE + area * AREA_RECORD;
    cpu.r[15] = 0xffff00;
    function run(pc: number, end: number) {
      cpu.pc = pc;
      for (let i = 0; i < 2_000_000 && ok(); i++) {
        if (cpu.pc === end) return;
        cpu.step();
      }
      assert.fail("Area " + area + " stopped at " + cpu.pc.toString(16));
    }
    // Stop before object setup. The four changes for area 40 run here too.
    if (area === UNCHECKED_AREA) bytes.fill(0xa5, LAYOUT, LAYOUT + 6 * 29);
    run(0x1092, 0x1108);
    const width = u16(bytes, LOADED_WIDTH);
    const layout = areaLayout(rom, area);
    if (area === UNCHECKED_AREA) {
      assert.equal(width, 29);
      assert.equal(layout, null);
      assert.ok(bytes.subarray(LAYOUT, LAYOUT + 6 * width).every((b) => b === 0xa5));
      continue;
    }
    assert.ok(layout);
    assert.equal(layout.width, width);
    run(0x1112, 0x1130);
    // $EB0 takes a 32-pixel column in D2. Route A6 (the VDP port)
    // to scratch and read each long sent by the eight moves at $EF6..$F16.
    cpu.r[14] = 0xff9000;
    for (let col = 0; col < width; col++) {
      cpu.r[0] = cpu.r[1] = 0;
      cpu.r[2] = col;
      cpu.pc = 0xeb0;
      let n = 0;
      for (let i = 0; i < 2000 && cpu.pc !== 0xed2 && ok(); i++) {
        const pc = cpu.pc;
        cpu.step();
        if (pc < 0xef6 || pc > 0xf16) continue;
        if (![0xef6, 0xef8, 0xf00, 0xf02, 0xf0a, 0xf0c, 0xf14, 0xf16].includes(pc)) continue;
        for (let offset = 0; offset < 4; offset += 2) {
          const x = col * 4 + ((n >> 2) & 3),
            y = (n >> 4) * 4 + (n & 3);
          const word = u16(bytes, 0x9000 + offset);
          assert.equal(areaEntry(bytes, width, x, y), word, "margin " + area + " " + x + "," + y);
          assert.equal(tileWord(layout, x, y), word, "map " + area + " " + x + "," + y);
          n++;
        }
      }
      assert.ok(ok());
      assert.equal(cpu.pc, 0xed2);
      assert.equal(n, 96, "area " + area + " col " + col + " pc " + cpu.pc.toString(16));
    }
  }
});
