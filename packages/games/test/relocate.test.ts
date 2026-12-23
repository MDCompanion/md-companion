// Another home for a patch's new code (shared/relocate.ts). The first
// tests use invented buffers (no game data); the last reads a local collection, the folder
// phantasy-star-alternates in GENESIS_ROMS or else in genesis-roms, and is skipped without it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import { patchFits, patchValid, writePatch } from "../../machine/src/patch.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes, firstFitting, relocate } from "../shared/relocate.ts";
import * as H2 from "../phantasy-star-2/houserules.ts";
import * as H4 from "../phantasy-star-4/houserules.ts";
import { gameFor } from "../index.ts";
import { MAIN } from "../shared/localdata.ts";

const SIZE = 0x4000;
/** An invented ROM: bytes from a counter, two spare runs of $FF. */
function invented(): Uint8Array {
  const rom = new Uint8Array(SIZE);
  let x = 7;
  for (let i = 0; i < SIZE; i++) rom[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  rom.fill(0xff, 0x3000, 0x3040);
  rom.fill(0xff, 0x3800, 0x3900);
  return rom;
}
const ROM = invented();
const hook = Array.from(ROM.subarray(0x1000, 0x1006));
/** A hook that calls code in the spare run, code that jumps within itself, and a balancing word. */
const PATCH: RomPatch = {
  id: "invented",
  edits: [
    { at: 0x1000, expect: hook, put: [0x4e, 0xb9, 0x00, 0x00, 0x30, 0x00] },
    { at: 0x3000, expect: new Array(12).fill(0xff), put: [0x70, 0x01, 0x4e, 0xf9, 0x00, 0x00, 0x30, 0x0a, 0x4e, 0x71, 0x4e, 0x75] },
    { at: 0x300c, expect: [0xff, 0xff], put: [0, 0] },
  ],
};
const BALANCED = relocate(PATCH, { from: 0x3000, length: 0x10, to: 0x3000, balance: 0x300c });

test("a relocated patch calls its new home, keeps its id and leaves the word sum as it was", () => {
  const moved = relocate(BALANCED, { from: 0x3000, length: 0x10, to: 0x3880, balance: 0x300c });
  assert.equal(moved.id, PATCH.id);
  assert.ok(patchValid(moved, SIZE));
  assert.deepEqual(moved.edits[0].put, [0x4e, 0xb9, 0x00, 0x00, 0x38, 0x80], "the hook calls the new home");
  assert.deepEqual(moved.edits[1].put.slice(2, 8), [0x4e, 0xf9, 0x00, 0x00, 0x38, 0x8a], "a jump inside the code follows it");
  assert.deepEqual(
    moved.edits.map((e) => e.at),
    [0x1000, 0x3880, 0x388c],
  );
  for (const p of [BALANCED, moved]) {
    const rom = ROM.slice();
    assert.ok(patchFits(rom, p));
    writePatch(rom, p, true);
    assert.equal(computeChecksum(rom), computeChecksum(ROM), "the startup word sum is unchanged");
  }
  // When the old home is taken, the first patch is refused and the new home is chosen.
  const taken = ROM.slice();
  taken[0x3004] = 0x12;
  assert.equal(firstFitting(ROM, [BALANCED, moved]), BALANCED);
  assert.equal(firstFitting(taken, [BALANCED, moved]), moved);
  taken[0x3884] = 0x12;
  assert.equal(firstFitting(taken, [BALANCED, moved]), null);
});

test("relocation to the same place changes nothing, and what it cannot follow it refuses", () => {
  assert.deepEqual(relocate(BALANCED, { from: 0x3000, length: 0x10, to: 0x3000, balance: 0x300c }), BALANCED);
  assert.throws(() => relocate(PATCH, { from: 0x3001, length: 0x10, to: 0x3800 }), /even/);
  assert.throws(() => relocate(PATCH, { from: 0x3000, length: 0x8, to: 0x3800 }), /crosses/);
  // lea $3006, a0 (an absolute address the helper does not follow)
  const lea: RomPatch = { id: "lea", edits: [{ at: 0x3000, expect: new Array(6).fill(0xff), put: [0x41, 0xf9, 0x00, 0x00, 0x30, 0x06] }] };
  assert.throws(() => relocate(lea, { from: 0x3000, length: 0x10, to: 0x3800 }), /still points/);
});

test("the supported builds' walking patches are byte for byte what they were, and their other homes are built from them", () => {
  // The balancing word worked out again for the present home is the one it had before.
  assert.deepEqual(relocate(H2.FAST_WALKING, { from: 0xbf6d8, length: 0x34, to: 0xbf6d8, balance: 0xbf70a }), H2.FAST_WALKING);
  assert.deepEqual(relocate(H4.FAST_WALKING, { from: 0x2fff00, length: 0x2e, to: 0x2fff00 }), H4.FAST_WALKING);
  const sumChange = (p: RomPatch) =>
    p.edits.reduce(
      (s, e) =>
        s +
        e.expect.reduce((t, b, i) => t + ((e.at + i) % 2 ? b : b << 8), 0) -
        e.put.reduce((t, b, i) => t + ((e.at + i) % 2 ? b : b << 8), 0),
      0,
    ) & 0xffff;
  for (const p of H2.FAST_WALKING_ELSEWHERE) {
    assert.equal(p.id, H2.FAST_WALKING.id);
    assert.equal(sumChange(p), 0);
    assert.deepEqual(p.edits[0].put, [0x4e, 0xb9, 0x00, 0x0b, 0xff, 0x80]);
    assert.deepEqual(p.edits[5].put, [0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xa2]);
  }
  for (const p of H4.FAST_WALKING_ELSEWHERE) {
    assert.equal(p.id, H4.FAST_WALKING.id);
    assert.deepEqual(p.edits[0].put, [0x4e, 0xb9, 0x00, 0x28, 0xff, 0x00, 0x4e, 0x71, 0x4e, 0x71]);
  }
});

const ROMS = process.env.GENESIS_ROMS ?? join(MAIN, "genesis-roms");
const ALT = join(ROMS, "phantasy-star-alternates");

test("the walking patch has a home on every same-layout copy of II and IV, and the supported files keep theirs", {
  skip: existsSync(ALT) ? false : "no alternates folder",
}, () => {
  const homes: Record<string, number> = {};
  for (const [dir, names] of [
    [ROMS, readdirSync(ROMS).filter((n) => n.includes("[!]"))],
    [ALT, readdirSync(ALT)],
  ] as const) {
    for (const name of names) {
      const rom = new Uint8Array(readFileSync(join(dir, name)));
      const { known, identity } = gameFor(rom);
      const H = known.game.id === "phantasy-star-2" ? H2 : known.game.id === "phantasy-star-4" ? H4 : null;
      if (!H) continue;
      const same =
        identity.support === "supported" ||
        (identity.support === "known-unverified" &&
          !identity.message.includes("not yet available") &&
          /laid out like|recognised by its contents/.test(identity.message));
      const chosen = H.walkingPatchFor(rom);
      if (identity.support === "supported") assert.equal(chosen, H.FAST_WALKING, name);
      if (!same) {
        if (chosen) {
          assert.match(identity.version ?? "", /Japan/, `${name}: another layout gets no walking patch`);
          const at = chosen.edits.find((e) => e.expect.every((b) => b === 0xff))!.at;
          const key = `${known.game.id} $${at.toString(16)}`;
          homes[key] = (homes[key] ?? 0) + 1;
        }
        continue;
      }
      assert.ok(chosen, `${name}: a home fits`);
      const at = chosen!.edits.find((e) => e.expect.every((b) => b === 0xff))!.at;
      const key = `${known.game.id} $${at.toString(16)}`;
      homes[key] = (homes[key] ?? 0) + 1;
    }
  }
  // Counts for one local collection with the supported files. $bff80 and $28ff00 are the second
  // homes, for a same-layout copy whose bytes at the first are in use.
  assert.deepEqual(homes, {
    "phantasy-star-2 $bf6d8": 11,
    "phantasy-star-2 $bff80": 2,
    "phantasy-star-4 $2fff00": 13,
    "phantasy-star-4 $28ff00": 13,
    // The Japanese build has a home of its own.
    "phantasy-star-4 $2f5000": 4,
  });
});

/** What the player does (player.ts, `housePatch`): the rule's own choice for the ROM as loaded, else its patch. */
const patchOf = (rule: { patch: RomPatch; patchFor?(rom: Uint8Array): RomPatch | null }, rom: Uint8Array) =>
  (rule.patchFor ? rule.patchFor(rom) : null) ?? rule.patch;

test("a rule with patchFor takes the other home when the first is taken; a rule without it is unchanged", () => {
  for (const [H, size] of [
    [H2, 0xc0000],
    [H4, 0x300000],
  ] as const) {
    const walking = H.houseRules.find((r) => r.id === "walking")!;
    const encounters = H.houseRules.find((r) => r.id === "encounters")!;
    // An invented buffer holding only what the patches expect: the hooks, and $FF at both homes.
    const rom = new Uint8Array(size);
    for (const p of [H.FAST_WALKING, ...H.FAST_WALKING_ELSEWHERE, encounters.patch]) for (const e of p.edits) rom.set(e.expect, e.at);
    assert.equal(patchOf(walking, rom), H.FAST_WALKING, "both homes free: the present one");
    assert.equal(patchOf(encounters, rom), encounters.patch);
    const taken = rom.slice();
    const home = H.FAST_WALKING.edits[H.FAST_WALKING.edits.length - 1];
    taken[home.at] = 0x12;
    assert.equal(patchOf(walking, taken), H.FAST_WALKING_ELSEWHERE[0], "first home taken: the other");
    assert.ok(patchFits(taken, patchOf(walking, taken)));
    assert.equal(patchOf(walking, taken).id, walking.patch.id);
    const other = H.FAST_WALKING_ELSEWHERE[0].edits.find(
      (e) => e.expect.every((b) => b === 0xff) && e.at !== home.at && !H.FAST_WALKING.edits.some((f) => f.at === e.at),
    )!;
    taken[other.at] = 0x12;
    assert.equal(patchOf(walking, taken), H.FAST_WALKING, "no home: the rule's own patch, which the machine refuses");
    assert.equal(patchFits(taken, patchOf(walking, taken)), false);
  }
});

for (const [file, H] of [
  ["Phantasy Star II (UE) (REV02) [!].gen", H2],
  ["Phantasy Star - The End of the Millenium (U) [!].gen", H4],
] as const) {
  test(`the supported file ${file.slice(0, 16)} keeps the walking rule's own patch`, {
    skip: existsSync(join(ROMS, file)) ? false : "no such file",
  }, () => {
    const rom = new Uint8Array(readFileSync(join(ROMS, file)));
    const walking = H.houseRules.find((r) => r.id === "walking")!;
    assert.equal(patchOf(walking, rom), H.FAST_WALKING);
    assert.equal(walking.patch, H.FAST_WALKING);
  });
}

test("a Tweak's hex string gives its bytes, and a mistyped one throws instead of losing a digit", () => {
  assert.deepEqual(bytes("4eb9 000b f70c"), [0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x0c]);
  assert.deepEqual(bytes("4E75\n4e71"), [0x4e, 0x75, 0x4e, 0x71], "case and line breaks do not matter");
  assert.deepEqual(bytes(""), []);
  assert.throws(() => bytes("4eb9 000b f70"), /not whole hex bytes/, "an odd number of digits");
  assert.throws(() => bytes("4eb9 00xb"), /not whole hex bytes/, "a letter that is not hex");
});
