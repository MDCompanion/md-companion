// Ys III: the module is the catalogue line, and a longer file with the decompressor still in
// place is recognised as a translation. A file without that code is not.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { ALL_GAMES, CATALOGUE, GAMES } from "../../index.ts";
import { ys3 } from "../../catalogue/games.ts";
import { game } from "../module.ts";

const FILE = resolve(localPath(".."), "genesis-roms", "Ys III (USA) [T-En by Plombo v1.1] [Retranslated].md");

function header(size: number, withCode: boolean): Uint8Array {
  const rom = new Uint8Array(size);
  const write = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
  };
  write(0x100, "SEGA MEGA DRIVE ");
  write(0x180, "GM T-49146 -00");
  if (withCode) {
    const hex = "7e0048e7fffe21cfe1bc58892c194a87";
    for (let i = 0; i < hex.length; i += 2) rom[0xa7a + i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return rom;
}

test("the module keeps the catalogue id and replaces that line", () => {
  assert.equal(game.id, "ys-3");
  assert.equal(game.title, ys3.title);
  assert.equal(ys3.wideView, undefined);
  assert.equal(typeof game.wideView, "function");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === "ys-3"),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === "ys-3").length, 1);
  assert.equal(
    GAMES.some((g) => g.game === game),
    true,
  );
});

test("a longer file with the decompressor in place is a translation; without it, it is refused", () => {
  const translated = game.identify(header(0x180000, true));
  assert.equal(translated.support, "known-unverified");
  assert.match(translated.message, /changed copy/);
  const other = game.identify(header(0x180000, false));
  assert.equal(other.support, "unsupported");
  const notOurs = header(0x180000, true);
  for (let i = 0; i < 16; i++) notOurs[0x180 + i] = 0x20;
  assert.equal(game.identify(notOurs).support, "not-this-game");
});

test("the fan retranslation is recognised", { skip: existsSync(FILE) ? false : "no Ys III retranslation found" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(FILE)));
  const id = game.identify(rom);
  assert.equal(id.support, "known-unverified");
  assert.match(id.message, /changed copy/);
  assert.equal(ys3.identify(rom).support, "unsupported");
});
