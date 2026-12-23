// Panel letters come from the screen, not from the box: the column beside the game writes the same
// readable Sizes on any column width, while the Duo's bottom screen, the one-screen box and the
// Steam Deck's box have Sizes of their own.

import { test } from "node:test";
import assert from "node:assert/strict";
import { styleScales } from "../../games/shared/panelstyle.ts";
import { PANEL_LETTERS_DEFAULT, PANEL_LETTER_UNITS, panelUiMm, screenMm, surfaceSize } from "../panelpage.ts";
import { layerBox, tabLayout } from "../overlayer.ts";
import { DUO_BOTTOM, panelAddress } from "../duopreview.ts";

// Body and heading units: most games, and Phantasy Star IV (the smallest body of every game).
const MOST = { bodyMm: 5.2, headMm: 6.4 };
const PS4 = { bodyMm: 4, headMm: 5 };

/** Body and heading Sizes a surface of `mm` CSS pixels per millimetre writes at `dpr`, as the panels draw them. */
function sizes(mm: number, dpr: number, text: { bodyMm: number; headMm: number }): [number, number] {
  const s = styleScales(panelUiMm(mm), dpr, text);
  return [s.body, s.head];
}

test("PC: the column beside the game writes body Size 3 (Phantasy Star IV 2), whatever its width", () => {
  for (const dpr of [1, 1.25, 1.5, 2]) {
    const mm = screenMm(PANEL_LETTERS_DEFAULT, dpr);
    assert.deepEqual(sizes(mm, dpr, MOST), [3, 3], `most games at ${dpr}`);
    assert.deepEqual(sizes(mm, dpr, PS4), [2, 3], `Phantasy Star IV at ${dpr}`);
    // Real pixels per layout unit: the step's, at any Windows scaling.
    assert.ok(Math.abs(panelUiMm(mm) * dpr - PANEL_LETTER_UNITS.small) < 1e-9);
  }
  // Scaled by the box's own size instead, a 520-pixel column on 1920 x 1080 would write Size 1.
  assert.deepEqual(sizes(Math.min(520 / 91, 1080 / 69), 1, MOST), [1, 2]);
});

test("Panel letters steps: Small, Normal and Large write Sizes 3, 4 and 5 (Phantasy Star IV 2, 3 and 4)", () => {
  const body = (letters: keyof typeof PANEL_LETTER_UNITS, text: typeof MOST) => sizes(screenMm(letters, 1), 1, text)[0];
  assert.deepEqual([body("small", MOST), body("normal", MOST), body("large", MOST)], [3, 4, 5]);
  assert.deepEqual([body("small", PS4), body("normal", PS4), body("large", PS4)], [2, 3, 4]);
  // A ratio of 0 or less is taken as 1.
  assert.equal(screenMm("normal", 0), screenMm("normal", 1));
});

test("Android: the Duo's bottom screen and the one-screen box keep body 4 / headings 5 (Phantasy Star IV 3/4)", () => {
  // The bottom screen's panel page, at the address the app gives it.
  const query = new URLSearchParams(panelAddress(DUO_BOTTOM).split("?")[1]);
  for (const dpr of [1, 2.25]) {
    const duo = surfaceSize(query, { width: DUO_BOTTOM.width / dpr, height: DUO_BOTTOM.height / dpr }, dpr);
    assert.deepEqual(sizes(duo.mm, dpr, MOST), [4, 5], `Duo, most games at ${dpr}`);
    assert.deepEqual(sizes(duo.mm, dpr, PS4), [3, 4], `Duo, Phantasy Star IV at ${dpr}`);
  }
  // A one-screen handheld of 1080 rows: the box over the game is 1280 x 960 screen pixels.
  for (const dpr of [1, 2]) {
    const box = tabLayout({ width: 1920 / dpr, height: 1080 / dpr, dpr, touch: true, count: 3, picture: null, inset: 0 })!.box;
    assert.deepEqual(sizes(box.mm, dpr, MOST), [4, 5], `box, most games at ${dpr}`);
    assert.deepEqual(sizes(box.mm, dpr, PS4), [3, 4], `box, Phantasy Star IV at ${dpr}`);
  }
});

test("Deck: the 960 x 720 box over the game keeps Phantasy Star IV body 2 / headings 3", () => {
  const box = tabLayout({
    width: 1280,
    height: 800,
    dpr: 1,
    touch: true,
    count: 8,
    picture: { left: 0, right: 1280, gamePx: 2 },
    inset: 0,
  })!.box;
  assert.deepEqual([box.width, box.height], [960, 720]);
  assert.deepEqual(sizes(box.mm, 1, PS4), [2, 3]);
  assert.deepEqual(sizes(box.mm, 1, MOST), [3, 3]);
  // The full-screen layer, where the squares do not fit.
  assert.deepEqual(sizes(layerBox(1280, 800).mm, 1, PS4), [2, 3]);
});
