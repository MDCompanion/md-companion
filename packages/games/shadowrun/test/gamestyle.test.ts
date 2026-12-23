// Shadowrun's Game theme reader and watcher (gamestyle.ts): made-up VRAM/CRAM tiles first, then
// (when the ROM and sr_o2.state exist) checked on the running game from a walking state.

import { test } from "node:test";
import assert from "node:assert/strict";
import { contrast, gameStyleFromEvent, styleGlyphs } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import {
  FRAME_BOTTOM,
  FRAME_CORNER,
  FRAME_SIDE,
  FRAME_TOP,
  SHADOWRUN_STYLE,
  readShadowrunStyle,
  shadowrunStyleWatch,
} from "../gamestyle.ts";
import { SHADOWRUN_PANEL_TEXT } from "../companion/panelstyle.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";

function putTile(vram: Uint8Array, tile: number, rows: number[]): void {
  const off = tile * 32;
  for (let y = 0; y < 8; y++) {
    const bits = rows[y] ?? 0;
    for (let x = 0; x < 4; x++) {
      const hi = bits & (0x80 >> (x * 2)) ? 11 : 0;
      const lo = bits & (0x40 >> (x * 2)) ? 11 : 0;
      vram[off + y * 4 + x] = (hi << 4) | lo;
    }
  }
}

function fakeCharacterScreen(): { vram: Uint8Array; cram: Uint16Array } {
  const vram = new Uint8Array(65536);
  const cram = new Uint16Array(64);
  // Palette line 0: metallic steel-blue & dark green terminal accents.
  cram[0 * 16 + 10] = 0x0a86; // #6688aa steel
  cram[0 * 16 + 11] = 0x0ca8; // #88aacc ice
  cram[0 * 16 + 12] = 0x0020; // #002200 screen
  cram[0 * 16 + 14] = 0x0464; // #446644 dim
  // Palette line 1: amber highlight.
  cram[1 * 16 + 14] = 0x00ce; // #eecc00 amber
  // Palette line 3: black back (1), grey bevels (2..5), danger red (8), green text (11).
  cram[3 * 16 + 1] = 0x0000;
  cram[3 * 16 + 2] = 0x0222;
  cram[3 * 16 + 3] = 0x0444;
  cram[3 * 16 + 4] = 0x0888;
  cram[3 * 16 + 5] = 0x0eee;
  cram[3 * 16 + 8] = 0x000c;
  cram[3 * 16 + 11] = 0x02c2; // #22cc22

  // Made-up metallic frame tiles using colours 1..5.
  for (const t of [FRAME_CORNER, FRAME_TOP, FRAME_SIDE, FRAME_BOTTOM]) {
    vram.fill(0x35, t * 32, t * 32 + 32);
  }
  // Made-up asymmetric glyph for '(' ($5B3) and '<' ($5C6) so h-flip can be verified for ')' and '>'.
  for (let t = 0x5ac; t <= 0x5fe; t++) {
    if (t === 0x5e3 || t === 0x5e4) continue;
    putTile(vram, t, [0x18, 0x3c, 0x66, 0x66, 0x7e, 0x66, 0x66, 0x00]);
  }
  putTile(vram, 0x5b3, [0x1c, 0x30, 0x60, 0x60, 0x60, 0x30, 0x1c, 0x00]);
  putTile(vram, 0x5c6, [0x0c, 0x18, 0x30, 0x60, 0x30, 0x18, 0x0c, 0x00]);
  return { vram, cram };
}

test("readShadowrunStyle reads made-up font, flipped ')' and '>', nuyen symbol and metallic frame", () => {
  const { vram, cram } = fakeCharacterScreen();
  const look = readShadowrunStyle(vram, cram);
  assert.ok(look, "expected valid look");
  assert.equal(look.text, "#22cc22");
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) >= 4.5);
  assert.equal(lookFits(look, SHADOWRUN_PANEL_TEXT), true);
  assert.ok(look.accents?.includes("amber=#eecc00"));
  assert.ok(look.accents?.includes("steel=#6688aa"));

  const glyphs = styleGlyphs(SHADOWRUN_STYLE, look);
  const byChar = new Map(glyphs.map((g) => [String.fromCharCode(g.char), Array.from(g.rows)]));
  assert.ok(byChar.has("A"));
  assert.ok(byChar.has("z"));
  assert.ok(byChar.has("O"));
  assert.ok(byChar.has("¥"));
  assert.ok(byChar.has("’"));
  // ')' must be the horizontal mirror of '('.
  assert.deepEqual(byChar.get("("), [0x1c, 0x30, 0x60, 0x60, 0x60, 0x30, 0x1c, 0x00]);
  assert.deepEqual(byChar.get(")"), [0x38, 0x0c, 0x06, 0x06, 0x06, 0x0c, 0x38, 0x00]);
  // '>' must be the horizontal mirror of '<'.
  assert.deepEqual(byChar.get("<"), [0x0c, 0x18, 0x30, 0x60, 0x30, 0x18, 0x0c, 0x00]);
  assert.deepEqual(byChar.get(">"), [0x30, 0x18, 0x0c, 0x06, 0x0c, 0x18, 0x30, 0x00]);
});

test("readShadowrunStyle rejects walking VRAM or non-green palette line 3 (archetype screen)", () => {
  const { vram, cram } = fakeCharacterScreen();
  // Archetype screen uses palette line 3 for red portraits (#ee0000 at colour 11) instead of green text.
  cram[3 * 16 + 11] = 0x000e;
  assert.equal(readShadowrunStyle(vram, cram), null);
  cram[3 * 16 + 11] = 0x02c2;
  // Corrupt a metallic frame tile with colour 11 (outside 0..5).
  vram[FRAME_CORNER * 32] = 0xbb;
  assert.equal(readShadowrunStyle(vram, cram), null);
});

const rom = shadowrunRom();
const START = stateFile("sr_o2.state");

test("shadowrunStyleWatch reads the real game's look from a walking state without touching live play", {
  skip: !rom ? "no ROM found" : !START ? "no sr_o2.state" : false,
  timeout: 60000,
}, () => {
  const m = startAt(rom!, START!);
  const events: ReturnType<typeof gameStyleFromEvent>[] = [];
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data = new Uint8Array(0)) {
      events.push(gameStyleFromEvent({ frame: m.frame, kind, fields, data }));
    },
  };
  const watch = shadowrunStyleWatch(m, feed as never);
  for (let i = 0; i < 120; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  const look = events.find((e) => e !== null);
  assert.ok(look, "expected game_style event from hidden Start snapshot");
  assert.equal(look.text, "#22cc22");
  assert.equal(look.back, "#000000");
  assert.equal(lookFits(look, SHADOWRUN_PANEL_TEXT), true);
  // Live console must still be walking the street (character screen not opened on live console).
  assert.equal(readShadowrunStyle(m.vdp.vram, m.vdp.cram), null);
});
