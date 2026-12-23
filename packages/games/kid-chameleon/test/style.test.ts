import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { kidStyle, openingStyle } from "../gamestyle.ts";
import { styleGlyphs, contrast } from "../../shared/gamestyle.ts";
import { styleScales } from "../../shared/panelstyle.ts";
import { text } from "../companion/panelstyle.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { opening, play } from "../bot/opening.ts";

test("Frameless letters keep both shades, reject missing glyphs and use whole sizes", () => {
  const tiles = new Uint8Array(65536),
    colours = new Uint16Array(64);
  assert.equal(openingStyle(tiles, colours), null);
  for (let c = 1; c <= kidStyle.lastCode; c++) tiles[(kidStyle.fontTile + c) * 32] = 0x12;
  const letters = styleGlyphs(kidStyle, openingStyle(tiles, colours)!);
  assert.equal(letters[0].rows[0], 192);
  assert.equal(kidStyle.charOf(0x7f7 - kidStyle.fontTile), "0");
  assert.equal(kidStyle.charOf(0x7ec - kidStyle.fontTile), "Z");
  const scale = styleScales(8.13, 1, text);
  assert.deepEqual([scale.body, scale.head, scale.large], [4, 5, 5]);
});

const found = findGames().find((g) => g.known.game.id === "kid-chameleon");
test("The early look matches story text and reaches a session starting directly in play", { skip: !found }, async () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  async function read(m: Genesis) {
    const obs = await pagePanels.observe!({
      rom,
      now: () => 0,
      store: {
        async get() {
          return null;
        },
        async keys() {
          return [];
        },
        async set() {},
      },
    });
    let sent = 0;
    const watcher = game.watch!(m, {
      push(kind, fields, data) {
        if (kind === "game_style") sent++;
        obs.take(m.frame, m.ram, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }]);
      },
    });
    for (let i = 0; i < 700; i++) {
      m.runFrame();
      watcher.afterFrame();
    }
    assert.equal(sent, 1);
    watcher.reset();
    watcher.afterFrame();
    assert.equal(sent, 2);
    const look = obs.views().gameStyle;
    assert.ok(look && contrast(look.text, look.back) > 7);
    assert.equal(styleGlyphs(kidStyle, look).length, kidStyle.lastCode);
    return look;
  }
  const m = new Genesis(rom);
  const early = await read(m);
  while (m.frame < 1600) m.runFrame();
  const story = openingStyle(m.vdp.vram, m.vdp.cram)!;
  // The story actually selects this palette line for the letters on plane A.
  assert.equal(m.vdp.reg[2], 0);
  assert.ok(m.vdp.vram.slice(0, 4096).some((b, i) => !(i & 1) && b === 0xc7 && m.vdp.vram[i + 1] === 0xd3));
  assert.equal(early.glyphs, story.glyphs);
  assert.deepEqual([early.text, early.back], [story.text, story.back]);
  const late = new Genesis(rom);
  play(late, opening.woods);
  assert.equal((await read(late)).glyphs, early.glyphs);
});
