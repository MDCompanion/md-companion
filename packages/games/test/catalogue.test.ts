// The catalogue of games with no module of their own, and reading interleaved SMD files.
// Invented cartridges only: no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import { sha1Hex } from "../../machine/src/hash.ts";
import { catalogued } from "../catalogue/catalogue.ts";
import type { CatalogueEntry } from "../catalogue/catalogue.ts";
import { ALL_GAMES, CATALOGUE, GAMES, gameFor } from "../index.ts";
import { cartridgeImage, deinterleaveSmd, isInterleavedSmd } from "../romfile.ts";

/** An invented cartridge: a counting pattern with a header naming a serial, the checksum right or not. */
function cart(serial: string, size: number, goodChecksum = true): Uint8Array {
  const rom = new Uint8Array(size);
  for (let i = 0x200; i < size; i++) rom[i] = (i * 7 + (i >> 9)) & 0xff;
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
  };
  put(0x100, "SEGA MEGA DRIVE ");
  put(0x180, serial);
  const sum = computeChecksum(rom) ^ (goodChecksum ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

/** The SMD file of a plain image: a 512-byte header, then 16 KB blocks of odd bytes then even bytes. */
function toSmd(rom: Uint8Array): Uint8Array {
  const out = new Uint8Array(0x200 + rom.length);
  out[0] = rom.length / 0x4000;
  out[1] = 3;
  out[8] = 0xaa;
  out[9] = 0xbb;
  for (let b = 0; b < rom.length / 0x4000; b++) {
    for (let i = 0; i < 0x2000; i++) {
      out[0x200 + b * 0x4000 + i] = rom[b * 0x4000 + 2 * i + 1];
      out[0x200 + b * 0x4000 + 0x2000 + i] = rom[b * 0x4000 + 2 * i];
    }
  }
  return out;
}

test("an interleaved SMD file is read back as the plain image, and a plain file is left as it is", () => {
  const rom = cart("GM T-99901 -00", 0x20000);
  const smd = toSmd(rom);
  assert.equal(isInterleavedSmd(smd), true);
  assert.deepEqual(deinterleaveSmd(smd), rom);
  assert.deepEqual(cartridgeImage(smd), rom);
  const copy = smd.slice();
  cartridgeImage(smd);
  assert.deepEqual(smd, copy, "the file's bytes are not changed");
  assert.equal(isInterleavedSmd(rom), false);
  assert.equal(cartridgeImage(rom), rom, "a plain image is the same array");
  // A file with the SMD header's size but no SMD marks, or with "SEGA" already in place, is plain.
  const unmarked = smd.slice();
  unmarked[8] = 0;
  assert.equal(isInterleavedSmd(unmarked), false);
  const odd = new Uint8Array(0x200 + 0x4000 + 2);
  assert.equal(isInterleavedSmd(odd), false);
});

const ENTRY: CatalogueEntry = {
  id: "test-game",
  title: "Test Game",
  codes: ["T-99901"],
  size: 0x20000,
  files: {},
  save: "none",
  runs: "runs",
};

test("a catalogue line recognises its game: verified file, right size and checksum, or not", () => {
  const rom = cart("GM T-99901 -00", 0x20000);
  const sha1 = sha1Hex(rom);
  const game = catalogued({ ...ENTRY, files: { [sha1]: "World" } });
  assert.equal(game.id, "test-game");
  assert.equal(game.title, "Test Game");
  assert.equal(game.sixButton, undefined);
  assert.equal(game.wideView, undefined, "nothing game-specific");
  assert.equal(game.houseRules, undefined);
  assert.equal(game.identify(rom).support, "supported");
  const other = cart("GM T-99901 -01", 0x20000);
  assert.equal(game.identify(other).support, "known-unverified", "another copy with a good checksum");
  assert.equal(game.identify(cart("GM T-99901 -00", 0x20000, false)).support, "unsupported", "a bad checksum");
  assert.equal(game.identify(cart("GM T-99901 -00", 0x40000)).support, "unsupported", "another size");
  assert.equal(game.identify(cart("GM T-99902 -00", 0x20000)).support, "not-this-game");
  assert.equal(catalogued({ ...ENTRY, sixButton: true }).sixButton, true);
});

test("a catalogued game the machine cannot run is refused with the reason; one with warnings plays and says what is missing", () => {
  const rom = cart("GM T-99901 -00", 0x20000);
  const no = catalogued({ ...ENTRY, runs: "no", needs: "a mapper" }).identify(rom);
  assert.equal(no.support, "unsupported");
  assert.match(no.message, /a mapper/);
  const warn = catalogued({ ...ENTRY, runs: "warnings", needs: "the serial save chip" }).identify(rom);
  assert.equal(warn.support, "known-unverified");
  assert.match(warn.message, /serial save chip/);
});

test("a catalogue line names the console a checked file needs; other copies keep the default", () => {
  const eu = cart("GM T-99901 -00", 0x20000);
  const jp = cart("GM T-99901 -01", 0x20000);
  const other = cart("GM T-99901 -02", 0x20000);
  const game = catalogued({
    ...ENTRY,
    files: { [sha1Hex(eu)]: "Europe", [sha1Hex(jp)]: "Japan" },
    regions: { [sha1Hex(eu)]: "europe", [sha1Hex(jp)]: "japan" },
  });
  assert.equal(game.region!(eu), "europe");
  assert.equal(game.region!(jp), "japan");
  assert.equal(game.region!(other), undefined);
  assert.equal(game.identify(eu).support, "supported");
  assert.match(game.identify(eu).message, /50 frames a second/);
  assert.doesNotMatch(game.identify(jp).message, /Not built/);
  assert.equal(catalogued(ENTRY).region, undefined, "a line with no regions gives the module none");
});

test("the catalogue is asked after the games with modules, and its lines are well formed", () => {
  assert.deepEqual(ALL_GAMES.slice(0, GAMES.length), GAMES);
  assert.equal(ALL_GAMES.length, GAMES.length + CATALOGUE.length);
  const ids = new Set<string>();
  for (const known of ALL_GAMES) {
    assert.match(known.game.id, /^[a-z0-9-]+$/, known.game.id);
    assert.ok(!ids.has(known.game.id), `one id each: ${known.game.id}`);
    ids.add(known.game.id);
  }
  for (const known of CATALOGUE) {
    assert.equal(known.path, "packages/games/catalogue/games.ts");
    assert.match(known.exported, /^[A-Za-z_$][A-Za-z0-9_$]*$/);
    assert.equal(known.game.wideView, undefined);
    assert.equal(known.game.houseRules, undefined);
  }
  // An invented cartridge no game knows still falls to the plain player.
  assert.equal(gameFor(cart("GM T-99901 -00", 0x20000)).known.game.id, "unknown");
});
