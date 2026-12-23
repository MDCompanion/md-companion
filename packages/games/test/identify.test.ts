// Recognising other copies of a game by their contents (identify.ts).
// The first tests use invented buffers (no game data); the last reads a local collection,
// genesis-roms/phantasy-star-alternates, and is skipped without it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { sha1Hex } from "../../machine/src/hash.ts";
import { patchFits } from "../../machine/src/patch.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { coreFingerprint, identifyCartridge, wideViewOnLayout } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { gameFor } from "../index.ts";
import { MAIN } from "../shared/localdata.ts";

const SIZE = 0x10000;

/** An invented cartridge: a header with the given serial, then bytes from a counter, checksum fixed. */
function invented(serial = "GM 00001234-00", seed = 1): Uint8Array {
  const rom = new Uint8Array(SIZE);
  let x = seed;
  for (let i = 0x200; i < SIZE; i++) rom[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  const put = (at: number, t: string, n: number) => {
    for (let i = 0; i < n; i++) rom[at + i] = i < t.length ? t.charCodeAt(i) : 0x20;
  };
  put(0x100, "SEGA MEGA DRIVE", 16);
  put(0x180, serial, 14);
  put(0x1f0, "U", 3);
  rom.fill(0xff, 0xf000, 0xf010); // free space a patch may use
  return fixSum(rom);
}

function fixSum(rom: Uint8Array): Uint8Array {
  const sum = computeChecksum(rom);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

const hexAt = (rom: Uint8Array, at: number, n: number) =>
  Array.from(rom.subarray(at, at + n), (b) => b.toString(16).padStart(2, "0")).join("");

const BASE = invented();
const JAPAN = invented("GM 4321-00", 2);
const PATCH: RomPatch = {
  id: "invented",
  edits: [
    { at: 0x3000, expect: Array.from(BASE.subarray(0x3000, 0x3006)), put: [1, 2, 3, 4, 5, 6] },
    { at: 0xf000, expect: new Array(8).fill(0xff), put: [9, 9, 9, 9, 9, 9, 9, 9] },
  ],
};
const FACTS: CartridgeFacts = {
  title: "Invented Game",
  productCodes: ["00001234"],
  otherCodes: ["4321"],
  romSize: SIZE,
  verified: { [sha1Hex(BASE)]: { version: "US", crc32: "" } },
  builds: [
    { core: coreFingerprint(BASE, SIZE), size: SIZE, name: "US", layout: "same" },
    { core: coreFingerprint(JAPAN, SIZE), size: SIZE, name: "Japan", layout: "other" },
  ],
  layoutOf: "US",
  layoutSamples: [
    { at: 0x400, hex: hexAt(BASE, 0x400, 16) },
    { at: 0x2000, hex: hexAt(BASE, 0x2000, 16) },
  ],
  layoutPatches: [PATCH],
};
const id = (rom: Uint8Array) => identifyCartridge(FACTS, rom);

test("exact: the verified dump is supported, as before", () => {
  const r = id(BASE);
  assert.equal(r.support, "supported");
  assert.equal(r.version, "US");
  assert.equal(r.message, "Invented Game, US version, verified dump.");
});

test("padded: an overdump of a known build is that build, the extra bytes named", () => {
  const rom = new Uint8Array(SIZE + 0x8000).fill(0xaa);
  rom.set(BASE);
  const r = id(rom);
  assert.equal(r.support, "known-unverified");
  assert.equal(r.version, "US");
  assert.match(r.message, /recognised by its contents; the 32768 bytes after its end are an overdump/);
  assert.match(r.message, /with the wide view and tweaks/);
});

test("header-hacked: a changed header and checksum still find the build", () => {
  const rom = BASE.slice();
  rom[0x1a0] ^= 0x5a;
  rom[0x18e] ^= 0x11; // and a wrong checksum
  const r = id(rom);
  assert.equal(r.support, "known-unverified");
  assert.equal(r.version, "US");
  assert.equal(r.checksumValid, false);
  assert.match(r.message, /a known release, recognised by its contents\)/);
});

test("same-layout: a changed copy with the code in place gets the extras; free space may differ", () => {
  const rom = BASE.slice();
  rom.fill(0x41, 0x8000, 0x9000); // changed elsewhere
  rom[0xf004] = 0; // free space used
  const r = id(fixSum(rom.slice()));
  assert.equal(r.support, "known-unverified");
  assert.match(r.message, /a changed copy \(a translation, a hack or a bad dump\) laid out like the US version/);
  assert.equal(id(rom).support, "known-unverified", "a bad checksum does not matter here");
  assert.equal(patchFits(rom, PATCH), false, "the patch that needs the free space is refused on its own");
});

test("other-layout: a known build says it has the extras when that build was measured", () => {
  const facts: CartridgeFacts = { ...FACTS, builds: FACTS.builds!.map((b) => (b.name === "Japan" ? { ...b, extras: true } : b)) };
  const r = identifyCartridge(facts, JAPAN);
  assert.equal(r.version, "Japan");
  assert.match(r.message, /It plays, with the wide view and tweaks/);
  assert.doesNotMatch(r.message, /not yet available/);
});

test("other-layout: a known build of another layout plays without extras", () => {
  const r = id(JAPAN);
  assert.equal(r.support, "known-unverified");
  assert.equal(r.version, "Japan");
  assert.match(r.message, /^Invented Game, Japan version .* It plays; the wide view and tweaks are not yet available for this version\.$/);
  // Moved code under our own product code and no known build: judged by size and checksum, no extras.
  const moved = BASE.slice();
  moved[0x2004] ^= 1;
  moved[0x8000] ^= 1;
  const r2 = id(fixSum(moved));
  assert.equal(r2.support, "known-unverified");
  assert.match(r2.message, /not yet checked here.* The wide view and tweaks are not available for it\.$/);
  assert.equal(r2.extras, false, "the chooser notes it: no wide view or Tweaks");
  const longer = new Uint8Array(SIZE + 0x100);
  longer.set(moved);
  assert.equal(id(longer).support, "unsupported");
});

test("unrelated: another product code, or the digits inside a longer number, is not this game", () => {
  assert.equal(id(invented("GM 00009999-00")).support, "not-this-game");
  assert.equal(id(invented("GM 00054321-00")).support, "not-this-game");
  assert.equal(id(new Uint8Array(0x100)).support, "not-this-game");
});

test("the wide view is offered only on the supported build's layout", () => {
  const made: WideViewRules = {
    viewWidth: 0,
    viewHeight: 0,
    panelsAtEdges: true,
    forceConsole: false,
    scene: "made",
    beforeFrame: () => false,
  };
  const wide = wideViewOnLayout(FACTS, () => made);
  assert.equal(wide({ rom: BASE } as unknown as Genesis), made);
  const other = wide({ rom: JAPAN } as unknown as Genesis);
  assert.notEqual(other, made);
  assert.equal(other.beforeFrame(), false);
});

const ROMS = join(MAIN, "genesis-roms");
const ALT = join(ROMS, "phantasy-star-alternates");

/** What gameFor says, in a word: the path through identifyCartridge. */
function kind(message: string): string {
  if (message.includes("laid out like")) return "same-layout";
  if (message.includes("recognised by its contents")) return message.includes("not yet available") ? "build-other" : "build-same";
  return "rule";
}

test("every file in genesis-roms/phantasy-star-alternates gets the measured answer", {
  skip: existsSync(ALT) ? false : "no genesis-roms/phantasy-star-alternates",
}, () => {
  const tally: Record<string, number> = {};
  const walkingRefused: string[] = [];
  for (const name of readdirSync(ALT).sort()) {
    const rom = new Uint8Array(readFileSync(join(ALT, name)));
    const { known, identity } = gameFor(rom);
    const k = `${known.game.id} ${identity.support} ${kind(identity.message)}`;
    tally[k] = (tally[k] ?? 0) + 1;
    if (name.includes("(SN)")) assert.equal(identity.support, "not-this-game", name);
    const sameLayout = k.endsWith("same-layout") || k.endsWith("build-same") || identity.support === "supported";
    for (const rule of known.game.houseRules ?? []) {
      const fits = patchFits(rom, (rule.patchFor ? rule.patchFor(rom) : null) ?? rule.patch);
      // A Japanese build may take its own table. Any other layout still must not.
      if (!sameLayout && fits) assert.match(identity.version ?? "", /Japan/, `${name}: ${rule.id}`);
      else if (!sameLayout) assert.equal(fits, false, `${name}: ${rule.id} must not fit another layout`);
      else if (rule.id === "encounters") assert.equal(fits, true, `${name}: ${rule.id}`);
      else if (!fits) walkingRefused.push(`${known.game.id} ${rule.id}`);
    }
    if (identity.support !== "supported" && (sameLayout || k.includes("build-other")))
      assert.equal(identity.support, "known-unverified", name);
  }
  // Counts for one local collection.
  assert.deepEqual(tally, {
    "phantasy-star-2 supported rule": 1,
    "phantasy-star-2 known-unverified build-same": 4,
    "phantasy-star-2 known-unverified same-layout": 7,
    "phantasy-star-2 known-unverified build-other": 6,
    "phantasy-star-2 unsupported rule": 1,
    "phantasy-star-3 supported rule": 1,
    "phantasy-star-3 known-unverified build-same": 8,
    "phantasy-star-3 known-unverified same-layout": 15,
    "phantasy-star-4 supported rule": 1,
    "phantasy-star-4 known-unverified build-same": 10,
    "phantasy-star-4 known-unverified same-layout": 18,
    "phantasy-star-4 unsupported rule": 6,
    "unknown not-this-game rule": 9,
  });
  // The fast-walking patch needs free space that some releases and translations fill; each of
  // them has a second home, so none is refused.
  assert.deepEqual(walkingRefused.sort(), []);
});

const SUPPORTED: [string, string, Record<string, unknown>][] = [
  [
    "Phantasy Star II (UE) (REV02) [!].gen",
    "phantasy-star-2",
    {
      support: "supported",
      version: "US/Europe, revision 02",
      message: "Phantasy Star II, US/Europe, revision 02 version, verified dump.",
      size: 786432,
      crc32: "904FA047",
      sha1: "0711080E968490A6B8C5FAFBB9DB3E62BA597231",
      checksumValid: true,
    },
  ],
  [
    "Phantasy Star III - Generations of Doom (UE) [!].gen",
    "phantasy-star-3",
    {
      support: "supported",
      version: "US/Europe",
      message: "Phantasy Star III, US/Europe version, verified dump.",
      size: 786432,
      crc32: "C6B42B0F",
      sha1: "59D4914E652672FD1E453C76B8250D17E8CA154E",
      checksumValid: true,
    },
  ],
  [
    "Phantasy Star - The End of the Millenium (U) [!].gen",
    "phantasy-star-4",
    {
      support: "supported",
      version: "US",
      message: "Phantasy Star IV, US version, verified dump.",
      size: 3145728,
      crc32: "FE236442",
      sha1: "BC7FF6D6A8408F38562BC610F24645CAD6C42629",
      checksumValid: true,
    },
  ],
];

for (const [file, game, expected] of SUPPORTED) {
  test(`the supported ${game} file answers exactly as before`, {
    skip: existsSync(join(ROMS, file)) ? false : "no such file in genesis-roms",
  }, () => {
    const { known, identity } = gameFor(new Uint8Array(readFileSync(join(ROMS, file))));
    assert.equal(known.game.id, game);
    assert.deepEqual(identity, expected);
  });
}
