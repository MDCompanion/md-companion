import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { gameFor, GAMES, PLAIN } from "../../index.ts";
import { PRODUCT_CODE, ROM_SIZE, VERIFIED, game, identify } from "../module.ts";
import { localPath } from "../../shared/localdata.ts";

/**
 * A made-up cartridge image: a zero-filled buffer with this game's header fields and nothing
 * else, so no game data. `fix` writes the checksum the header format asks for, so the image
 * passes as an honest dump.
 */
function image(options: { size?: number; serial?: string; region?: string; fix?: boolean } = {}): Uint8Array {
  const rom = new Uint8Array(options.size ?? ROM_SIZE);
  const put = (at: number, text: string, length: number) => {
    for (let i = 0; i < length; i++) rom[at + i] = i < text.length ? text.charCodeAt(i) : 0x20;
  };
  put(0x100, "SEGA GENESIS", 16);
  put(0x120, "TEST CARTRIDGE", 48);
  put(0x150, "TEST CARTRIDGE", 48);
  put(0x180, options.serial ?? `GM ${PRODUCT_CODE} -00`, 14);
  put(0x1f0, options.region ?? "U", 16);
  rom[0x400] = 0x12; // something for the checksum to add up
  rom[0x401] = 0x34;
  if (options.fix ?? true) {
    const sum = computeChecksum(rom);
    rom[0x18e] = sum >> 8;
    rom[0x18f] = sum & 0xff;
  }
  return rom;
}

test("the module names the game and holds one verified dump", () => {
  assert.equal(game.id, "phantasy-star-4");
  assert.equal(game.title, "Phantasy Star IV");
  assert.equal(Object.keys(VERIFIED).length, 1);
  // Phantasy Star IV keeps its save folders and settings in the default place, so it stays first.
  assert.equal(GAMES[0].game, game);
});

test("a cartridge with another product code is another cartridge", () => {
  const other = identify(image({ serial: "GM 00000000-00" }));
  assert.equal(other.support, "not-this-game");
  assert.equal(other.version, null);
  assert.equal(identify(new Uint8Array(64)).support, "not-this-game");
  // The app falls back to the plain player for it, and still says what it is not.
  const chosen = gameFor(image({ serial: "GM 00000000-00" }));
  assert.equal(chosen.known, PLAIN);
  assert.match(chosen.identity.message, /no game module recognises/);
});

test("a file of the wrong size is not supported", () => {
  const overdump = identify(image({ size: ROM_SIZE + 0x40000 }));
  assert.equal(overdump.support, "unsupported");
  assert.match(overdump.message, /overdump, a hack or a translation/);
});

test("contents that fail the header's checksum are not supported", () => {
  const changed = image();
  changed[0x1000] ^= 0xff; // one byte altered after the checksum was written
  const hack = identify(changed);
  assert.equal(hack.support, "unsupported");
  assert.equal(hack.checksumValid, false);
  assert.match(hack.message, /bad dump, a hack or a translation/);
});

test("a right-looking dump that is not the verified one is known but not verified", () => {
  const us = identify(image());
  assert.equal(us.support, "known-unverified");
  assert.equal(us.version, "US");
  assert.equal(us.checksumValid, true);
  assert.match(us.message, /not yet checked here/);
  assert.equal(gameFor(image()).known, GAMES[0]);
});

const CONFIG = localPath("config.json");
const romPath: string | undefined = existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, "utf8")).romPath : undefined;
const haveRom = !!romPath && existsSync(romPath);

test("a ROM in the library is supported", { skip: haveRom ? false : "no local/config.json or no ROM at its romPath" }, () => {
  const identity = identify(new Uint8Array(readFileSync(romPath as string)));
  assert.equal(identity.support, "supported");
  assert.equal(identity.version, "US");
});
