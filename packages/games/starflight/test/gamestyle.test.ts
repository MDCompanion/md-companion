// "Second screen theme: Game" for Starflight: a font that moves with the screen, and boxes of one
// corner, edge and side tile mirrored with the flip bits on plane B. Made-up tiles and colours only.

import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { GAME_STYLE_EVENT, gameStyleWatch, readGameStyle } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { STARFLIGHT_PANEL_TEXT } from "../companion/panelstyle.ts";
import { starflightStyle } from "../gamestyle.ts";

const PLANE_B = 0x2000;
const FONT = 0x300; // made up: the game's own bases differ by screen
const H = 0x800;
const V = 0x1000;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(font: number, box: boolean) {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = 0;
  reg[4] = PLANE_B >> 13;
  reg[16] = 1; // 64 x 32 cells
  cram[3 * 16 + 1] = 0xc00; // back, line 3
  cram[3 * 16 + 2] = 0xccc; // text
  cram[3 * 16 + 3] = 0x444; // frame
  const facts = starflightStyle(font);
  // Every letter and digit: a bar on row 3; the blank glyph 0 all back.
  for (let code = 1; code <= facts.lastCode; code++) fillTile(vram, font + code, (x, y) => (y === 3 && x >= 1 && x <= 5 ? 2 : 1));
  fillTile(vram, font, () => 1);
  // The corner lit only at its top-left pixel, so its mirrored copies show where they land.
  fillTile(vram, font + 0x25, (x, y) => (x === 0 && y === 0 ? 3 : 0));
  fillTile(vram, font + 0x26, (_x, y) => (y === 0 ? 3 : 0));
  fillTile(vram, font + 0x27, (x) => (x === 6 ? 3 : x < 6 ? 1 : 0));
  if (box) {
    // A 6 x 4 box at (2, 18), laid out as the game's message box: unflipped top-left, the rest mirrored.
    const put = (x: number, y: number, entry: number) => {
      vram[PLANE_B + 2 * (y * 64 + x)] = (entry | 0x6000) >> 8; // palette line 3
      vram[PLANE_B + 2 * (y * 64 + x) + 1] = entry & 255;
    };
    for (let y = 18; y <= 21; y++) {
      for (let x = 2; x <= 7; x++) {
        const top = y === 18,
          bottom = y === 21,
          left = x === 2,
          right = x === 7;
        const flips = (right ? H : 0) | (bottom ? V : 0);
        put(
          x,
          y,
          (top || bottom) && (left || right)
            ? font + 0x25 + flips
            : top || bottom
              ? font + 0x26 + flips
              : left
                ? font + 0x27 + H
                : right
                  ? font + 0x27
                  : font,
        );
      }
    }
  }
  return { vram, cram, reg };
}

test("Starflight's style: letters and digits from the font base, a mirrored box found on plane B and drawn with its flips", () => {
  const facts = starflightStyle(FONT);
  assert.equal(facts.charOf(1), "0");
  assert.equal(facts.charOf(11), "A");
  assert.equal(facts.charOf(36), "Z");
  assert.equal(facts.charOf(0x32), ".");
  assert.equal(facts.charOf(0x34), "", "the list cursor is no letter");
  assert.equal(readGameStyle(facts, vdpWith(FONT, false)), null, "no box on screen: no style");
  assert.equal(readGameStyle(starflightStyle(FONT + 0x100), vdpWith(FONT, true)), null, "another screen's base: no font there");
  const style = readGameStyle(facts, vdpWith(FONT, true));
  assert.ok(style);
  assert.deepEqual([...base64ToBytes(style.glyphs)!.subarray(0, 8)], [0, 0, 0, 0b01111100, 0, 0, 0, 0]);
  assert.equal(style.back, "#0000cc");
  assert.equal(style.text, "#cccccc");
  const frame = base64ToBytes(style.frame)!;
  const at = (x: number, y: number) => frame[y * 24 + x];
  assert.deepEqual([at(0, 0), at(23, 0), at(0, 23), at(23, 23)], [3, 3, 3, 3], "each corner lit at its own outer pixel");
  assert.equal(at(1, 1), 0);
  assert.equal(at(1, 8 + 1), 3, "left side: the side tile flipped across");
  assert.equal(at(22, 8 + 1), 3, "right side unflipped");
  assert.equal(at(12, 23), 3, "bottom edge flipped down");
  assert.equal(at(12, 12), 1, "the blank glyph fills it");
});

test("Starflight's watcher reads the font where the machine says it is, and a colour the box does not use never sends it again", () => {
  const vdp = vdpWith(FONT, true);
  let base = FONT;
  const sent: string[] = [];
  const watch = gameStyleWatch(() => starflightStyle(base))(
    { vdp } as never,
    { holding: false, push: (kind: string) => sent.push(kind) } as never,
  );
  const run = (frames: number) => {
    for (let i = 0; i < frames; i++) watch.afterFrame();
  };
  run(60);
  assert.deepEqual(sent, [GAME_STYLE_EVENT]);
  // A flashing colour of the same line that neither the box nor the letters use.
  for (let i = 0; i < 6; i++) {
    vdp.cram[3 * 16 + 7] = i;
    run(60);
  }
  assert.equal(sent.length, 1);
  vdp.cram[3 * 16 + 1] = 0x020; // the box's own back changes: a new style
  run(60);
  assert.equal(sent.length, 2);
  base = FONT + 0x100; // the font is somewhere else now and nothing is there: nothing sent
  vdp.cram[3 * 16 + 1] = 0xc00;
  run(60);
  assert.equal(sent.length, 2);
});

test("a look read is worn and kept only with readable letters and, for Starflight, on its boxes' black screen", () => {
  const look = (back: string, text: string, screen: string) => ({
    glyphs: "",
    palette: "",
    frame: "",
    back,
    text,
    accents: `screen=${screen}`,
  });
  // Colours as read on the flight screens, the naming screens and by a planet's object (made-up glyphs).
  assert.equal(lookFits(look("#2222cc", "#cccccc", "#000000"), STARFLIGHT_PANEL_TEXT), true);
  assert.equal(lookFits(look("#888888", "#222244", "#000000"), STARFLIGHT_PANEL_TEXT), false);
  assert.equal(lookFits(look("#2222cc", "#cccccc", "#440066"), STARFLIGHT_PANEL_TEXT), false);
  // Another game: the window's own back, and a fade's white on white.
  assert.equal(lookFits(look("#000088", "#eeeeee", "#000000"), {}), true);
  assert.equal(lookFits(look("#eeeeee", "#eeeeee", "#000000"), {}), false);
});
