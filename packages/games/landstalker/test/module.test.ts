// Landstalker: the view stays off on the title and in the demo; and (with a local game file,
// skipped without it) buttons reach two rooms, where the built cells match the console's own, the
// wide view grows, the middle of its picture is the console's and work RAM stays equal to a plain
// machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { ALL_GAMES, CATALOGUE, GAMES, gameFor, namedByProduct } from "../../index.ts";
import { findGames } from "../../library.ts";
import { landstalker } from "../../catalogue/games.ts";
import { game } from "../module.ts";
import { ROOM, contradictions, inPlay } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

test("the module is the catalogue line with a wide view: same id, title and answers", () => {
  assert.equal(game.id, "landstalker");
  assert.equal(game.title, landstalker.title);
  assert.equal(game.houseRules, undefined);
  assert.equal(landstalker.wideView, undefined);
  assert.equal(typeof game.wideView, "function");
  assert.deepEqual(game.cartridge, landstalker.cartridge);
  test("an empty cell is block 0's word: $8800 in a room that draws its emptiness with priority, as the cave of room 141", () => {
    const machine = new Genesis(new Uint8Array(0xc000), { render: drawWide });
    const v = machine.vdp;
    v.reg[2] = 0x30; // plane A at $C000
    v.reg[13] = 0x3c; // line scroll at $F000, all zero
    for (let at = 0xc000; at < 0xd000; at += 2) {
      v.vram[at] = 0x88;
      v.vram[at + 1] = 0x00;
    }
    assert.equal(contradictions(machine), 40 * 28, "block 0 is 0, the plane $8800: every cell disagrees");
    for (let k = 0; k < 8; k += 2) machine.ram[0x5c02 + k] = 0x88;
    assert.equal(contradictions(machine), 0, "block 0 is $8800, as the plane");
  });

  const found = findGames().find((g) => g.known.game.id === "landstalker");
  if (found)
    assert.deepEqual(
      game.identify(new Uint8Array(readFileSync(found.path))),
      landstalker.identify(new Uint8Array(readFileSync(found.path))),
    );
});

test("the registry lists it once, as a module, and the chooser uses the product name", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at > GAMES.findIndex((g) => g.game.id === "kid-chameleon"));
  assert.equal(GAMES[at].path, "packages/games/landstalker/module.ts");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
  assert.equal(namedByProduct(GAMES[at]), true);
});

test("the view is off by default and stays the console's picture until a room is on screen", () => {
  const machine = new Genesis(new Uint8Array(0x400), { render: drawWide });
  const rules = game.wideView!(machine);
  assert.equal(rules.viewWidth, 320);
  assert.equal(rules.viewHeight, 224);
  assert.equal(rules.panelsAtEdges, false);
  rules.beforeFrame();
  assert.equal(machine.renderer!.left, 0);
  assert.equal(machine.renderer!.right, 0);
  assert.equal(inPlay(machine), false, "no room is loaded");
});

const found = findGames().find((g) => g.known.game.id === "landstalker");

/** Passes the title and the demo, then stands in room 139 and walks into room 140. */
const LIST: [number, string][] = [
  [1500, ""],
  [8, "Start"],
  [300, ""],
  [8, "Down"],
  [80, ""],
  [8, "Start"],
  [400, ""],
  [8, "C"],
  [400, ""],
  [8, "Start"],
  [500, ""],
  [360, "Right"],
];

test("on the title and in the demo the picture stays the console's", { skip: found ? false : "no Landstalker ROM found" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(game.identify(rom).support, "supported");
  const wide = new Genesis(rom, { render: drawWide });
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let frame = 0;
  let sawDemo = false;
  for (const [frames, button] of LIST) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames && frame < 1500; i++) {
      rules.beforeFrame();
      wide.setButtons(0, mask);
      wide.runFrame();
      frame++;
      if ((wide.vdp.reg[11] & 7) !== 0) sawDemo = true;
      assert.equal(inPlay(wide), false);
      assert.equal(wide.renderer!.left, 0);
      assert.equal(wide.renderer!.right, 0);
      assert.equal(wide.renderer!.top, 0);
      assert.equal(wide.renderer!.bottom, 0);
    }
  }
  assert.equal(sawDemo, true);
});

test("buttons reach two rooms; the wide view grows there, keeps the console's middle and work RAM", {
  skip: found ? false : "no Landstalker ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const best = new Map<number, number>();
  let grown = 0;
  for (const [frames, button] of LIST) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      const room = (wide.ram[ROOM] << 8) | wide.ram[ROOM + 1];
      if (room !== 0 && (wide.vdp.reg[11] & 7) === 0) {
        const bad = contradictions(wide);
        const prev = best.get(room);
        if (prev === undefined || bad < prev) best.set(room, bad);
      }
      const p = plain.renderer!;
      const r = wide.renderer!;
      if (r.outWidth > 320 || r.outHeight > 224) {
        grown++;
        assert.equal(r.outWidth, 640);
        assert.equal(r.outHeight, 360);
        for (let y = 0; y < 224; y += 7) {
          // From line 186 the game may turn the display off (a blank band): there the wide view
          // draws the room's map instead (room.test.ts checks it); every other line is the console's.
          const line = p.pixels.subarray(y * 320, y * 320 + 320);
          if (y >= 186 && line.every((v) => v === line[0])) continue;
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${plain.frame}`);
          }
        }
      }
    }
  }
  assert.equal(best.get(139), 0, "room 139 agreed with the console's picture");
  assert.equal(best.get(140), 0, "room 140 agreed with the console's picture");
  assert.ok(grown > 100, `the wide view was on for ${grown} frames`);
  assert.equal(gameFor(rom).known.game, game);
});
