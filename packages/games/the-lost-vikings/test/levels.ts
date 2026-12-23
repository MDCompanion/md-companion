// Read-only check of the level records from the two verified ROMs. The game
// expands these before play, so the panel itself never needs a ROM decoder.
import assert from "node:assert/strict";
import { u16, u32 } from "../../shared/bytes.ts";
import { placements } from "../level.ts";

// The archive directory and LZSS loop are at $223C and $227A on the US release.
function unpack(rom: Uint8Array, id: number) {
  const offset = (index: number) => 0x30000 + (u32(rom, 0x30000 + index * 4) & 0xffffff);
  // Bit 29 marks one pad byte at the end of this chunk (US routine at $2200).
  const end = offset(id + 1) - (rom[0x30000 + id * 4] & 0x20 ? 1 : 0);
  let at = offset(id) + 2;
  assert.ok(at < end && end <= rom.length);
  const out: number[] = [],
    window = new Uint8Array(4096);
  function emit(byte: number) {
    window[out.length & 4095] = byte;
    out.push(byte);
  }
  while (at < end) {
    const flags = rom[at++];
    for (let bit = 1; bit <= 128 && at < end; bit *= 2) {
      if (flags & bit) emit(rom[at++]);
      else {
        const pair = rom[at++] | (rom[at++] << 8);
        for (let i = 0; i < (pair >> 12) + 3; i++) emit(window[(pair + i) & 4095]);
      }
    }
  }
  return Uint8Array.from(out);
}

export function checkLevels(rom: Uint8Array, europe: boolean, first: Uint8Array) {
  const directory = europe ? 0x7ed4 : 0x7ef8;
  for (let i = 0; i < 42; i++) {
    const header = unpack(rom, u16(rom, directory + i * 2));
    const width = u16(header, 46),
      height = u16(header, 48);
    const grid = unpack(rom, u16(header, 52));
    assert.equal(grid.length, 2 * width * height, "grid size in level " + (i + 1));
    const marks = placements(header, 0);
    if (i === 0) {
      assert.deepEqual(grid, first.slice(0x2b60, 0x3268));
      assert.deepEqual(marks, placements(first, 0x9a9e));
    }
    const count = (kind: string) => marks.filter((p) => p.kind === kind).length;
    assert.equal(count("Exit"), i === 41 ? 0 : 1, "exit in level " + (i + 1));
    if (i < 41) {
      assert.equal(count("Key"), count("Lock"), "key pairs in level " + (i + 1));
      for (const colour of [0, 1, 2]) {
        const keys = marks.filter((p) => p.kind === "Key" && p.colour === colour);
        const locks = marks.filter((p) => p.kind === "Lock" && p.colour === colour);
        assert.equal(keys.length, locks.length, "same-colour pairs in level " + (i + 1));
      }
    }
    if (i === 2) {
      assert.equal(count("Key"), 2);
      assert.equal(count("Switch"), 2);
    }
    if (i === 18) {
      // The Genesis atlas lists the third extra stage at this exact size.
      assert.deepEqual([width * 16, height * 16], [2240, 800]);
      assert.equal(count("Switch"), 2);
    }
  }
}
