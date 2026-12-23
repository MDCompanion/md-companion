// Wonder Boy in Monster World's two builds: each is known by its own code, the Japanese work RAM is
// handed on where the US/Europe build has it, its names read as Japanese, both hold the same prices
// and gear figures, and each Tweak has a patch of its own for each that keeps the file's checksum.

import { test } from "node:test";
import assert from "node:assert/strict";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { patchFits } from "../../../machine/src/patch.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { BUILDS, JAPANESE, WESTERN, buildOf, kanaName, movedBy, westernRam } from "../builds.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { statsOf, price, romName } from "../status.ts";
import { iconBytes } from "../companion/guide.ts";
import { BOTH, jp, missingRom, us } from "./roms.ts";

const word = (m: Uint8Array, at: number) => (m[at] << 8) | m[at + 1];
const put = (m: Uint8Array, at: number, v: number) => m.set([v >> 8, v & 0xff], at);

test("another ROM is neither build and its RAM is left alone", () => {
  const rom = new Uint8Array(0xc0000);
  const ram = new Uint8Array(0x10000);
  assert.equal(buildOf(rom), null);
  assert.equal(buildOf(null), null);
  assert.equal(movedBy(rom), 0);
  assert.equal(westernRam(rom, ram), ram);
});

test("a name in the Japanese font: both kana, the sound marks before their letter, and nothing else", () => {
  const read = (...codes: number[]) => kanaName(Uint8Array.from(codes), 0);
  assert.equal(read(0x91, 0xd1, 0x90, 0x85, 0), "あアー・");
  assert.equal(read(0xfe, 0x96, 0xff, 0xaa, 0xfe, 0xd6, 0), "がぱガ");
  assert.equal(read(0), null, "no name");
  assert.equal(read(0x91, 0xfe, 0), null, "a mark with no letter");
  assert.equal(read(0x91, 0xc1, 0), null, "a code that is no letter");
  assert.equal(read(0x91), null, "no end");
});

for (const [i, [version, rom]] of BOTH.entries())
  test(`${version}: known by its own code; every Tweak fits and keeps the checksum and the build`, {
    skip: missingRom(version, rom),
  }, () => {
    assert.equal(buildOf(rom), BUILDS[i]);
    const patches: RomPatch[] = [];
    for (const choice of HOUSE_RULES.flatMap((rule) => [rule, ...(rule.more ?? [])])) {
      const patch = choice.patchFor!(rom!);
      assert.ok(patch && patchFits(rom!, patch), choice.label);
      patches.push(patch);
    }
    assert.equal(patches.length, 5);
    for (const patch of patches) {
      const changed = rom!.slice();
      for (const e of patch.edits) changed.set(e.put, e.at);
      assert.notDeepEqual(changed, rom);
      assert.equal(computeChecksum(changed), computeChecksum(rom!), patch.id);
      assert.equal(buildOf(changed), BUILDS[i], patch.id);
    }
    // Each has its own word to keep the checksum with, so any of them go together.
    const words = patches.map((p) => p.edits.at(-1)!.at);
    assert.equal(new Set(words).size, 4, "the two gold choices share one");
  });

test("the Japanese build's work RAM is handed on where the US/Europe build has it", { skip: missingRom("Japan", jp) }, () => {
  const ram = new Uint8Array(0x10000);
  const by = JAPANESE.moved;
  put(ram, 0x962c + by, 0x1234);
  put(ram, 0xda00, 0x0300);
  ram[0x8a50] = 0x80;
  ram[0x8a8b] = 1;
  put(ram, 0x9754 + by + 0x22, 0x968c + by);
  put(ram, 0x97d4 + by + 0x22, 0x5000);
  const before = ram.slice();
  const west = westernRam(jp, ram);
  assert.equal(word(west, 0x962c), 0x1234);
  assert.equal(word(west, 0xda00), 0x0300, "below and above the block nothing moves");
  assert.equal(west[0x8a50], 0x80);
  assert.equal(west[0x8a8b], 0, "no cheaper towns");
  assert.equal(word(west, 0x9754 + 0x22), 0x968c, "a pointer into the block follows it");
  assert.equal(word(west, 0x97d4 + 0x22), 0x5000, "one outside it does not");
  assert.deepEqual(ram, before, "the game's own RAM is only read");
});

test("both builds have the same prices, gear figures and pictures, and a name for each thing", {
  skip: missingRom("US/Europe", us) || missingRom("Japan", jp),
}, () => {
  const kana = /^[\u3041-\u30ff\uff0d-]+$/;
  for (let thing = 0; thing <= 0x40; thing++) {
    // The price list ends at $2E. The magic refill ($26) and the Rod
    // ($30, $3C-$3F) have names only in Japan.
    if (thing !== 0x26 && thing !== 0x30 && (thing < 0x3c || thing > 0x3f)) assert.match(romName(us!, thing) ?? "", /^[A-Z]/, `${thing}`);
    assert.match(romName(jp!, thing) ?? "", kana, `${thing}`);
    if (thing < 0x2f) assert.equal(price(jp!, thing), price(us!, thing), `${thing}`);
  }
  for (const worn of [
    [0, 8, 16, 24],
    [5, 11, 19, 25],
    [7, 15, 23, 31],
  ]) {
    assert.deepEqual(statsOf(jp!, worn, false), statsOf(us!, worn, false));
    assert.deepEqual(statsOf(jp!, worn, true), statsOf(jp!, worn, false), "the small form changes no figure in Japan");
  }
  // Two pictures are drawn differently in Japan.
  const other: number[] = [];
  for (let thing = 0; thing < 0x3c; thing++) if (String(iconBytes(us!, thing)) !== String(iconBytes(jp!, thing))) other.push(thing);
  assert.deepEqual(other, [0x2c, 0x2d]);
  assert.equal(WESTERN.moved, 0);
});
