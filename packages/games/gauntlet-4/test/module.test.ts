// Gauntlet IV: the cartridge is recognised by its header, the registry offers it without changing
// what the other games return, the wide view's margins never reach past an end of the plane, and
// (with a ROM in the library, found by library.ts; skipped without it) buttons reach play, where the
// wide view grows and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES, gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { FACTS, game, identify } from "../module.ts";
import { MARGINS, PLANE_WIDTH, SAFETY, inMaze, margins } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

function invented(size: number, good: boolean, serial = "GM T-48123 -00"): Uint8Array {
  const rom = new Uint8Array(size);
  const put = (at: number, t: string) => {
    for (let i = 0; i < t.length; i++) rom[at + i] = t.charCodeAt(i);
  };
  put(0x100, "SEGA GENESIS    ");
  put(0x180, serial);
  put(0x1f0, "UE");
  const sum = computeChecksum(rom) ^ (good ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("the module names the game and recognises its cartridge by header", () => {
  assert.equal(game.id, "gauntlet-4");
  assert.deepEqual(
    game.houseRules?.map((r) => r.id),
    ["health"],
  );
  assert.equal(Object.keys(FACTS.verified).length, 1);
  const known = identify(invented(FACTS.romSize, true));
  assert.equal(known.support, "known-unverified");
  assert.equal(known.version, "US");
  assert.equal(identify(invented(FACTS.romSize, false)).support, "unsupported");
  assert.equal(identify(invented(FACTS.romSize + 0x8000, true)).support, "unsupported");
  assert.equal(identify(invented(FACTS.romSize, true, "GM MK-1303 -00")).support, "not-this-game");
  assert.equal(identify(new Uint8Array(0x400)).support, "not-this-game");
});

test("the registry offers it after the first three games, and another game's header still goes to that game", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at >= 3, "after the three games the registry began with");
  assert.equal(GAMES[at].path, "packages/games/gauntlet-4/module.ts");
  assert.equal(gameFor(invented(FACTS.romSize, true)).known.game.id, "gauntlet-4");
  assert.equal(gameFor(invented(0xc0000, true, "GM MK-1303 -00")).known.game.id, "phantasy-star-3");
});

test("the margins never reach past either end of the plane, and add up to the wish", () => {
  for (const total of [0, 100, MARGINS, 1000]) {
    for (let x = 0; x < PLANE_WIDTH - 216; x++) {
      const [left, right] = margins(x, total);
      assert.equal(left + right, Math.min(MARGINS, total));
      // Drawn with the chip's scroll up to SAFETY pixels either side of x.
      for (const drawn of [x, Math.min(x + SAFETY, PLANE_WIDTH - 1)]) {
        if (left) assert.ok(drawn - left >= 0, `left at ${x}`);
        if (right) assert.ok(drawn + 320 + right <= PLANE_WIDTH, `right at ${x}`);
      }
    }
  }
});

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");

test("buttons reach play; the wide view grows there and work RAM equals a plain machine's", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(identify(rom).support, "supported");
  const plain = new Genesis(rom);
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const press: [number, string][] = [[1500, ""]];
  for (let k = 0; k < 6; k++) press.push([5, "Start"], [195, ""]);
  press.push(
    [5, "C"],
    [100, ""],
    [5, "Start"],
    [300, ""],
    [5, "Start"],
    [100, ""],
    [120, "Right"],
    [120, "Down"],
    [120, "Left"],
    [120, "Up"],
  );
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
      if (wide.renderer!.outWidth > 320 || wide.renderer!.outHeight > 224) {
        grown++;
        assert.equal(wide.renderer!.outWidth, 640);
        assert.equal(wide.renderer!.outHeight, 360);
        assert.ok(wide.renderer!.top > 0 && wide.renderer!.bottom > 0, "the picture grows up and down");
        assert.ok(wide.renderer!.left > 0 && wide.renderer!.right > 0, "the picture grows to both sides");
      }
    }
  }
  assert.ok(inMaze(plain));
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
});
