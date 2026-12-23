// Shinobi III: the cartridge is recognised by its header, the registry offers it without changing
// what the other games return and ahead of its catalogue line, the margins stay within what the game
// keeps true, and (with a ROM in the library, found by library.ts; skipped without it) buttons reach
// play, where the wide view grows and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES, gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { FACTS, game, identify } from "../module.ts";
import { MAX_LEFT, MAX_RIGHT, inPlay, margins } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

function invented(size: number, good: boolean, serial = "MK-1136       "): Uint8Array {
  const rom = new Uint8Array(size);
  const put = (at: number, t: string) => {
    for (let i = 0; i < t.length; i++) rom[at + i] = t.charCodeAt(i);
  };
  put(0x100, "SEGA GENESIS    ");
  put(0x180, serial);
  put(0x1f0, "U");
  const sum = computeChecksum(rom) ^ (good ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("the module names the game and recognises its cartridge by header", () => {
  assert.equal(game.id, "shinobi-iii");
  assert.equal(game.houseRules, undefined);
  assert.equal(Object.keys(FACTS.verified).length, 1);
  const known = identify(invented(FACTS.romSize, true));
  assert.equal(known.support, "known-unverified");
  assert.equal(identify(invented(FACTS.romSize, false)).support, "unsupported");
  assert.equal(identify(invented(FACTS.romSize, true, "GM MK-1303 -00")).support, "not-this-game");
  assert.equal(identify(new Uint8Array(0x400)).support, "not-this-game");
});

test("the registry offers it after the earlier modules, before its catalogue line", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at >= 4, "after the first three games and Gauntlet IV");
  assert.equal(GAMES[at].path, "packages/games/shinobi-3/module.ts");
  assert.equal(gameFor(invented(FACTS.romSize, true)).known.game.id, "shinobi-iii");
  assert.equal(gameFor(invented(0xc0000, true, "GM MK-1303 -00")).known.game.id, "phantasy-star-3");
});

test("the margins never pass what the game keeps true, and add up to the wish while they can", () => {
  for (let total = 0; total <= 1000; total++) {
    const [left, right] = margins(total);
    assert.ok(left >= 0 && left <= MAX_LEFT && right >= 0 && right <= MAX_RIGHT);
    assert.equal(left + right, Math.min(total, MAX_LEFT + MAX_RIGHT));
  }
});

const found = findGames().find((g) => g.known.game.id === "shinobi-iii");

test("buttons reach play; the wide view grows there and work RAM equals a plain machine's", {
  skip: found ? false : "no Shinobi III ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(identify(rom).support, "supported");
  const plain = new Genesis(rom);
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const press: [number, string][] = [
    [600, ""],
    [5, "Start"],
    [300, ""],
    [5, "Start"],
    [300, ""],
    [5, "Start"],
    [1200, ""],
    [700, "Right"],
    [300, "Left"],
  ];
  let grown = 0;
  for (const [frames, button] of press) {
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      const mask = button ? buttonMask(button) : 0;
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      if (wide.renderer!.outWidth > 320) {
        grown++;
        assert.equal(wide.renderer!.outWidth, 320 + MAX_LEFT + MAX_RIGHT);
        assert.equal(wide.renderer!.outHeight, 224);
      }
    }
  }
  assert.ok(inPlay(plain));
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
});
