// Phantasy Star IV's Sizes on the Duo's bottom screen that differ from the series it shares its
// panels with (the shown panel's name and the save slots' words one Size over the body), and the
// party cards outside battle. Where each piece lands is measured in a browser by test/partycheck.ts.

import assert from "node:assert/strict";
import { test } from "node:test";
import { duoScales } from "../../../../tools/dev/styleguide.ts";
import { PS4_PANEL_TEXT, PS_PANEL_TEXT } from "../companion/panelstyle.ts";
import { STYLE } from "../companion/pagepanels.ts";
import { PS2_PANEL_TEXT } from "../../phantasy-star-2/companion/panelstyle.ts";
import { PS3_PANEL_TEXT } from "../../phantasy-star-3/companion/panelstyle.ts";

const TITLE = "SURFACE .pp-title { font-size: var(--gs-large); }";
const WORDS = "ON .kit .slot span, ON .kit .slot span * { font-size: var(--gs-large); }";

test("the panel's name and the slots' words are Size 4, one over the body, the buttons unchanged", () => {
  const css = PS4_PANEL_TEXT.extraCss!("ON", "SURFACE");
  assert.ok(css.includes(TITLE), "the shown panel's name at the larger Size");
  assert.ok(css.includes(WORDS), "the slots' words at the larger Size");
  const { unit, ...k } = duoScales({ text: PS4_PANEL_TEXT });
  assert.deepEqual(k, { body: 3, head: 4, small: 2, large: 4, button: 2 }, "body 3, so the larger Size is 4, the Saves buttons' own");
  // The name's box in the row is 8 units tall, its frame drawn at the buttons' Size: the whole 8-pixel
  // letter cell at Size 4 fits between the frame's top and bottom tiles.
  assert.ok(2 * 8 * k.button + 8 * k.large <= 8 * unit, "the name clears the frame of its box");
});

test("Phantasy Star II and III keep their own Sizes: the change is this game's only", () => {
  for (const text of [PS_PANEL_TEXT, PS2_PANEL_TEXT, PS3_PANEL_TEXT]) {
    const css = text.extraCss!("ON", "SURFACE");
    assert.ok(!css.includes(TITLE) && !css.includes(WORDS));
  }
  const { unit: _, ...k } = duoScales({ text: PS2_PANEL_TEXT });
  assert.deepEqual(k, { body: 4, head: 5, small: 3, large: 5, button: 3 }, "their agreed body 4 and headings 5");
});

test("outside battle each card is as tall as its contents, its bars beside the names' column", () => {
  // Cards keep their contents' height, so a small party's lines stay together.
  assert.ok(
    STYLE.includes(
      ".ps4-party:not(.battle):not(.narrow) .card { flex: none; max-height: none; grid-template-columns: var(--ps4-who, max-content) minmax(0, 1fr);",
    ),
  );
  for (const text of [PS4_PANEL_TEXT, PS_PANEL_TEXT])
    assert.ok(!text.extraCss!("ON", "SURFACE").includes("max-height: calc(var(--mm) * 24)"));
  // In battle the rows keep their own layout: the names' column as wide as the longest name, so none breaks.
  assert.ok(
    STYLE.includes(
      ".ps4-party.battle .card { flex: none; max-height: none; grid-template-columns: var(--ps4-who, minmax(0, 1fr)) minmax(0, 1fr) minmax(0, 1fr); }",
    ),
  );
  assert.ok(!STYLE.includes(".foe .who b { white-space: normal; overflow-wrap: anywhere; }"), "an enemy name never breaks mid-word");
});
