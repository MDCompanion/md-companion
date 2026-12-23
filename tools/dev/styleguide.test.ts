import { test } from "node:test";
import assert from "node:assert/strict";
import { capitalRows, duoScales } from "./styleguide.ts";
import { STYLE_GUIDE as DESERT } from "../../packages/games/desert-strike/companion/styleguide.ts";
import { STYLE_GUIDE as PS4 } from "../../packages/games/phantasy-star-4/companion/styleguide.ts";
import { bytesToBase64 } from "../../packages/games/shared/artmap.ts";

test("the panels' scales on the Duo's bottom screen, as the style guide names them", () => {
  const { unit, ...desert } = duoScales(DESERT);
  assert.equal(unit.toFixed(2), "8.13");
  assert.deepEqual(desert, { body: 4, head: 4, small: 3, large: 5, button: 2 });
  const { unit: _, ...ps4 } = duoScales(PS4);
  assert.deepEqual(ps4, { body: 3, head: 4, small: 2, large: 4, button: 2 });
});

test("capital height is measured over the capitals only (made-up tiles)", () => {
  const glyphs = new Uint8Array(16);
  glyphs.set([0, 0x18, 0x24, 0x42, 0x7e, 0x42, 0, 0], 0); // "A": rows 1 to 5
  glyphs.set([0xff, 0, 0, 0, 0, 0, 0, 0xff], 8); // a mark, not a capital
  const style = { glyphs: bytesToBase64(glyphs), palette: "", frame: "", back: "#000000", text: "#ffffff" };
  assert.equal(capitalRows(style, { charOf: (c: number) => (c === 1 ? "A" : "!") }), 5);
});
