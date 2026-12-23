// The panels' background: the window's own colour, or a named colour of the game's screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { onScreen } from "../panelstyle.ts";

const look = { glyphs: "", frame: "", text: "#cccccc", back: "#2222cc", palette: ",#2222cc,#cccccc,#222222", accents: "screen=#000000" };

test("a named screen colour takes the window's colour's place in the panels and the frame", () => {
  const on = onScreen(look, "screen");
  assert.equal(on.back, "#000000");
  assert.equal(on.palette, ",#000000,#cccccc,#222222");
  assert.equal(on.text, "#cccccc");
});

test("without the option, or the colour, the look is as read", () => {
  assert.equal(onScreen(look, undefined), look);
  assert.equal(onScreen(look, "missing"), look);
  assert.equal(onScreen({ ...look, accents: undefined }, "screen").back, "#2222cc");
});
