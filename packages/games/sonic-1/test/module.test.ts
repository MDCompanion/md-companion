// Sonic the Hedgehog: the cartridge is recognised by its header, the registry offers it without
// changing what the other games return, the layout reader follows the documented format on an
// invented level, and (with a ROM in the library, found by library.ts; skipped without it) buttons reach
// an act, where the wide view grows, the middle of its picture is the console's and work RAM stays
// equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES, gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { FACTS, game, identify } from "../module.ts";
import { BLOCKS, LAYOUT, inAct, layoutCell } from "../wideview.ts";
import type { SonicWideView } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

function invented(size: number, good: boolean, serial = "GM 00004049-01"): Uint8Array {
  const rom = new Uint8Array(size);
  const put = (at: number, t: string) => {
    for (let i = 0; i < t.length; i++) rom[at + i] = t.charCodeAt(i);
  };
  put(0x100, "SEGA MEGA DRIVE ");
  put(0x180, serial);
  put(0x1f0, "JUE");
  const sum = computeChecksum(rom) ^ (good ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("the module names the game and recognises its cartridge by header", () => {
  assert.equal(game.id, "sonic-1");
  assert.equal(game.houseRules, undefined);
  assert.equal(Object.keys(FACTS.verified).length, 1);
  assert.equal(identify(invented(FACTS.romSize, true)).support, "known-unverified");
  assert.equal(identify(invented(FACTS.romSize, false)).support, "unsupported");
  assert.equal(identify(invented(FACTS.romSize, true, "GM T-48123 -00")).support, "not-this-game");
  assert.equal(identify(new Uint8Array(0x400)).support, "not-this-game");
});

test("the registry offers it after the first four games, and another game's header still goes to that game", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at >= 4, "after the four games the registry held before it");
  assert.equal(GAMES[at].path, "packages/games/sonic-1/module.ts");
  assert.equal(gameFor(invented(FACTS.romSize, true)).known.game.id, "sonic-1");
  assert.equal(gameFor(invented(0x100000, true, "GM T-48123 -00")).known.game.id, "gauntlet-4");
});

test("the layout reader: layout byte, chunk, block and flips as documented (an invented level)", () => {
  const ram = new Uint8Array(0x10000);
  const w16 = (at: number, v: number) => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 0xff;
  };
  ram[LAYOUT + 1 * 0x80 + 2] = 3; // foreground, layout row 1, column 2: chunk 3 (stored at (3 - 1) * $200)
  ram[LAYOUT + 0x40] = 1; // background, row 0, column 0: chunk 1
  w16(2 * 0x200 + 5 * 0x20 + 7 * 2, 0x0800 | 9); // chunk 3, block row 5, column 7: block 9, mirrored
  for (let i = 0; i < 4; i++) w16(BLOCKS + 9 * 8 + i * 2, 0x2000 | (0x10 + i));
  const wx = 2 * 256 + 7 * 16; // the block's left edge in pixels
  const wy = 1 * 256 + 5 * 16;
  // Mirrored: the left cell shows the block's right tile, flipped.
  assert.equal(layoutCell(ram, 0, wx >> 3, wy >> 3), 0x2800 | 0x11);
  assert.equal(layoutCell(ram, 0, (wx >> 3) + 1, (wy >> 3) + 1), 0x2800 | 0x12);
  assert.equal(layoutCell(ram, 1, wx >> 3, wy >> 3), 0); // empty chunk 0 in the background there
  assert.equal(layoutCell(ram, 0, -1, 0), 0);
});

const found = findGames().find((g) => g.known.game.id === "sonic-1");

test("buttons reach an act; the wide view grows there, keeps the console's middle and work RAM", {
  skip: found ? false : "no Sonic the Hedgehog ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(identify(rom).support, "supported");
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false; // a bigger picture draws every sprite: the same on both sides
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide) as SonicWideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let grown = 0;
  for (let f = 0; f < 1800; f++) {
    let mask = 0;
    if (plain.ram[0xf600] === 4 && f > 700 && f % 40 < 4) mask = buttonMask("Start");
    if (inAct(plain)) mask = buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]);
    rules.beforeFrame();
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    assert.ok(
      plain.ram.every((v, a) => v === wide.ram[a]),
      `work RAM differs at frame ${f}`,
    );
    const p = plain.renderer!;
    const r = wide.renderer!;
    if (r.outWidth > 320) {
      grown++;
      for (let y = 0; y < 224; y += 7)
        for (let x = 0; x < 320; x++)
          assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}`);
    }
  }
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
});

// Title level select, revision 01, a non-Japanese console (s1disasm sonic.asm LevSelCode_US):
// Up, Down, Left, Right, then a frame with no direction, then hold A and press Start.
// Scrap Brain act 3 is the 18th row (zone 1, act 3). The same wide view as act 1.
test("the wide view is on in a later act and the middle is the console's picture", {
  skip: found ? false : "no Sonic the Hedgehog ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide) as SonicWideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const run = (mask: number) => {
    rules.beforeFrame();
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    assert.ok(plain.ram.every((v, a) => v === wide.ram[a]));
  };
  const hold = (mask: number, n: number) => {
    for (let i = 0; i < n; i++) run(mask);
  };
  const tap = (mask: number) => {
    hold(mask, 2);
    hold(0, 6);
  };
  let f = 0;
  while ((plain.ram[0xf600] !== 4 || f < 750) && f < 2500) {
    run(0);
    f++;
  }
  assert.equal(plain.ram[0xf600], 4);
  tap(buttonMask("Up"));
  tap(buttonMask("Down"));
  tap(buttonMask("Left"));
  tap(buttonMask("Right"));
  hold(0, 8);
  assert.equal(plain.ram[0xffe0], 1);
  hold(buttonMask("A"), 3);
  hold(buttonMask(["A", "Start"]), 2);
  hold(0, 25);
  for (let i = 0; i < 17; i++) tap(buttonMask("Down"));
  hold(buttonMask("Start"), 3);
  let grown = 0;
  let diffs = -1;
  for (let i = 0; i < 2200 && grown < 90; i++) {
    run(0);
    if (!inAct(plain)) continue;
    const r = wide.renderer!;
    const p = plain.renderer!;
    if (r.outWidth <= 320) continue;
    grown++;
    if (grown === 1) {
      diffs = 0;
      for (let y = 0; y < 224; y++)
        for (let x = 0; x < 320; x++) {
          if (r.pixels[(r.top + y) * r.outWidth + r.left + x] !== p.pixels[y * 320 + x]) diffs++;
        }
    }
  }
  assert.equal(plain.ram[0xfe10], 1);
  assert.equal(plain.ram[0xfe11], 3);
  assert.ok(grown >= 90, `wide for ${grown} frames`);
  assert.equal(diffs, 0);
});
