import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { computeChecksum, readCartridge } from "../../../machine/src/index.ts";
import { ALL_GAMES, CATALOGUE, gameFor, GAMES } from "../../index.ts";
import { PRODUCT_CODE, PRODUCT_CODE_JAPAN, ROM_SIZE, VERIFIED, game, identify } from "../module.ts";
import { MAIN } from "../../shared/localdata.ts";

/**
 * A cartridge image of our own with this game's header fields and nothing else: no game data.
 * `fix` writes the checksum the header format asks for, so the image passes as an honest dump.
 */
function image(options: { size?: number; serial?: string; name?: string; region?: string; fix?: boolean } = {}): Uint8Array {
  const rom = new Uint8Array(options.size ?? ROM_SIZE);
  const put = (at: number, text: string, length: number) => {
    for (let i = 0; i < length; i++) rom[at + i] = i < text.length ? text.charCodeAt(i) : 0x20;
  };
  put(0x100, "SEGA GENESIS", 16);
  put(0x120, options.name ?? "SHINING FORCE 2", 48);
  put(0x150, options.name ?? "SHINING FORCE 2", 48);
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

test("the module names the game and needs nothing overruled about the cartridge", () => {
  assert.equal(game.id, "shining-force-2");
  assert.equal(game.title, "Shining Force II");
  assert.equal(game.cartridge, undefined);
  // View: Fill is this game's map.
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.titleReady, undefined);
  assert.equal(Object.keys(VERIFIED).length, 1);
  // The catalogue line stays, and the registry leaves this id out of it, so the chooser lists the game once.
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
});

test("a cartridge that is not this game is said to be another cartridge", () => {
  const other = identify(image({ serial: "GM 00000000-00", name: "SOME OTHER GAME" }));
  assert.equal(other.support, "not-this-game");
  assert.equal(other.version, null);
  assert.equal(identify(new Uint8Array(64)).support, "not-this-game");
  // Another module, or the plain player, may answer. This game must not.
  const chosen = gameFor(image({ serial: "GM 00000000-00", name: "SOME OTHER GAME" }));
  assert.notEqual(chosen.known.game.id, "shining-force-2");
});

test("the right header with other contents is known but not verified, and says which version it claims to be", () => {
  const us = identify(image());
  assert.equal(us.support, "known-unverified");
  assert.equal(us.version, "US");
  assert.equal(us.checksumValid, true);
  assert.match(us.message, /not yet checked here/);
  assert.equal(identify(image({ region: "E" })).version, "Europe");
  assert.equal(identify(image({ region: "J" })).version, "Japan");
  // The Japanese product code is recognised whatever the header's name field holds.
  const japan = identify(image({ serial: `GM ${PRODUCT_CODE_JAPAN}  00`, name: "................", region: "J" }));
  assert.equal(japan.support, "known-unverified");
  assert.equal(japan.version, "Japan");
  // Recognised by its name alone when the product code is neither.
  assert.equal(identify(image({ serial: "GM G-0000   -00", region: "J" })).support, "known-unverified");
  const found = gameFor(image()).known;
  assert.equal(found.game.id, "shining-force-2");
  assert.notEqual(found, GAMES[0]);
});

test("bad dumps, hacks and translations are not supported: wrong size, or contents that fail the header's checksum", () => {
  const overdump = identify(image({ size: ROM_SIZE + 0x40000 }));
  assert.equal(overdump.support, "unsupported");
  assert.match(overdump.message, /overdump, a hack or a translation/);
  const changed = image();
  changed[0x1000] ^= 0xff; // one byte altered after the checksum was written
  const hack = identify(changed);
  assert.equal(hack.support, "unsupported");
  assert.equal(hack.checksumValid, false);
  assert.match(hack.message, /bad dump, a hack or a translation/);
});

test("a verified dump is supported and its header declares the save memory", (t) => {
  const file = join(MAIN, "genesis-roms/steam/SHINING2_U.68K");
  if (!existsSync(file)) {
    t.skip("no verified dump in genesis-roms/steam");
    return;
  }
  const rom = new Uint8Array(readFileSync(file));
  const identity = identify(rom);
  assert.equal(identity.sha1, "22DEFC2E8E6C1DBB20421B906796538725B3D893");
  assert.equal(identity.support, "supported");
  assert.equal(identity.version, "US");
  assert.equal(identity.crc32, VERIFIED[identity.sha1].crc32);
  assert.equal(identity.checksumValid, true);
  // 8 KB of battery-backed memory on the odd bytes of $200001-$203FFF, as the header says.
  assert.deepEqual(readCartridge(rom, game.cartridge).save, { start: 0x200001, end: 0x203fff, lane: "odd", battery: true });
});
