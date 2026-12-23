// Warriors of the Eternal Sun's Game theme reader (gamestyle.ts): made-up letters first, then, with
// a local game file and a saved state (skipped without them), the look read from the live console in
// play.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { gameStyleFromEvent, glyphRows, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits, onScreen } from "../../shared/panelstyle.ts";
import { BACK, DD_STYLE, EDGE, FONT_TILE, LINE, WHITE, ddStyleWatch } from "../gamestyle.ts";
import { text } from "../companion/panelstyle.ts";

test("white letters with a black edge on the menus' grey-blue make a readable look on the slate", () => {
  const vram = new Uint8Array(0x10000);
  vram.fill(0xee); // every tile the back colour
  // Every code from '!' to 'Z' a white bar down its left column with a black edge beside it.
  for (let code = 0x21; code <= 0x5a; code++) for (let row = 0; row < 7; row++) vram[(FONT_TILE + code) * 32 + row * 4] = 0xfc;
  const cram = new Uint16Array(64);
  cram[LINE * 16 + WHITE] = 0xeee;
  cram[LINE * 16 + EDGE] = 0x000;
  cram[LINE * 16 + BACK] = 0xa88;
  cram[LINE * 16 + 13] = 0x644;
  const look = readGameStyle(DD_STYLE, { vram, cram, reg: new Uint8Array(24) });
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.back, "#8888aa");
  assert.equal(onScreen(look, text.backAccent).back, "#444466");
  assert.ok(lookFits(look, text));
  const chars = new Set(styleGlyphs(DD_STYLE, look).map((g) => String.fromCharCode(g.char)));
  for (const c of "AZ09!?:/") assert.ok(chars.has(c), c);
  // One tile a letter: its 8 rows sit inside the font's em, so no letter clips a row as tall as its size.
  assert.equal(glyphRows(DD_STYLE), 8);
  // A fade's black is not kept.
  cram.fill(0);
  assert.equal(lookFits(readGameStyle(DD_STYLE, { vram, cram, reg: new Uint8Array(24) })!, text), false);
});

const romFile = findGames().find((g) => g.known.game.id === "dd-warriors-eternal-sun")?.path;
const states = ["west-of-bridge", "castle-dungeon"].map((s) => localPath(`states/dd-warriors-eternal-sun/${s}.state`));

test("outdoors and in the dungeon the menus' look reaches the panels within two seconds", {
  skip: !romFile || !states.every(existsSync) ? "no Warriors of the Eternal Sun ROM or saved states" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  for (const state of states) {
    const m = new Genesis(rom, { render: false, sound: true, cartridge: readCartridge(rom) });
    m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
    let look: GameStyleView | undefined;
    const feed = {
      holding: false,
      push(kind: string, fields: Record<string, string>) {
        look ??= gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) }) ?? undefined;
      },
    };
    const watch = ddStyleWatch(m, feed as never);
    for (let i = 0; i < 120 && !look; i++) {
      m.runFrame();
      watch.afterFrame();
    }
    assert.ok(look, `no look read from ${state}`);
    assert.equal(look.text, "#eeeeee");
    assert.equal(look.back, "#8888aa");
    assert.ok(lookFits(look, text));
    assert.match(look.accents ?? "", /slate=#444466/);
    assert.match(look.accents ?? "", /green=#44cc44/);
    const glyphs = styleGlyphs(DD_STYLE, look);
    const chars = new Set(glyphs.map((g) => String.fromCharCode(g.char)));
    for (const c of "ABCXYZ0123456789:./") assert.ok(chars.has(c), c);
    // Letters and digits stand on the baseline: nothing lit in a cell's last row (only the brackets
    // reach it, inside the font's descent), so titles and tabs never clip one.
    for (const g of glyphs) if (/[A-Z0-9]/.test(String.fromCharCode(g.char))) assert.equal(g.rows[7], 0, String.fromCharCode(g.char));
  }
});
