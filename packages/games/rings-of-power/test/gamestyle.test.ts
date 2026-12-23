// Rings of Power's Game theme reader (gamestyle.ts): made-up letters first, then, with a local
// game file and a saved state (skipped without them), the look read from the live console in play.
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
import { lookFits } from "../../shared/panelstyle.ts";
import { FONT_TILE, LINE, ROP_STYLE, STONE, ropStyleWatch } from "../gamestyle.ts";
import { text } from "../companion/panelstyle.ts";

test("letters in colour 1 on see-through, over the stone's rose, make a readable look", () => {
  const vram = new Uint8Array(0x10000);
  // Every code from '!' to 'z' a bar in colour 1 down its left column.
  for (let code = 0x21; code <= 0x7a; code++) for (let row = 0; row < 8; row++) vram[(FONT_TILE + code) * 32 + row * 4] = 0x10;
  const cram = new Uint16Array(64);
  cram[LINE * 16 + 1] = 0x000;
  cram[LINE * 16 + STONE] = 0x66c;
  const look = readGameStyle(ROP_STYLE, { vram, cram, reg: new Uint8Array(24) });
  assert.ok(look);
  assert.equal(look.text, "#000000");
  assert.ok(lookFits(look, text));
  const chars = new Set(styleGlyphs(ROP_STYLE, look).map((g) => String.fromCharCode(g.char)));
  for (const c of "AZaz09!?") assert.ok(chars.has(c), c);
  // One tile a letter: its 8 rows sit inside the font's em, so no letter clips a row as tall as its size.
  assert.equal(glyphRows(ROP_STYLE), 8);
  // A fade's black stone is not kept.
  cram[LINE * 16 + STONE] = 0;
  assert.equal(lookFits(readGameStyle(ROP_STYLE, { vram, cram, reg: new Uint8Array(24) })!, text), false);
});

const romFile = findGames().find((g) => g.known.game.id === "rings-of-power")?.path;
const state = localPath("states/rings-of-power/temple-priest.state");

test("in the temple at Mind the side menu's look reaches the panels within two seconds", {
  skip: !romFile || !existsSync(state) ? "no Rings of Power ROM or saved state" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { render: false, sound: true, cartridge: readCartridge(rom) });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  let look: GameStyleView | undefined;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>) {
      look ??= gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) }) ?? undefined;
    },
  };
  const watch = ropStyleWatch(m, feed as never);
  for (let i = 0; i < 120 && !look; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.ok(look, "no look read");
  assert.equal(look.text, "#000000");
  assert.equal(look.back, "#cc6666");
  assert.ok(lookFits(look, text));
  assert.match(look.accents ?? "", /red=#aa0000/);
  assert.match(look.accents ?? "", /blue=#0000aa/);
  const chars = new Set(styleGlyphs(ROP_STYLE, look).map((g) => String.fromCharCode(g.char)));
  for (const c of "ABCXYZabcxyz0123456789") assert.ok(chars.has(c), c);
});
