// The over layer's decisions: the pad combination and key that open
// it clash with nothing, its size keeps the letters readable, moving between buttons with the
// D-pad, what keys do while it is open, and what the player sees of the controllers meanwhile.
// The layer's drawing is the panel page's (PanelFeed) and is checked in the browser.

import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_DEFAULTS, KEY_RESERVED, PAD_BACK, PAD_CLEAR, PAD_DEFAULTS, PAD_GUIDE, PAD_START, padNav } from "../../player/controls.ts";
import {
  Chord,
  OVER_KEY,
  OVER_PAD,
  PadGate,
  bothTriggers,
  holdsMapped,
  layerBox,
  layerKey,
  nextFocus,
  pauseChoice,
  pausesByHand,
  showsTabs,
  tabLayout,
  tabLetters,
  tabsChoice,
  nextShortcut,
  syncShortcuts,
} from "../overlayer.ts";
import type { GatePad, Rect } from "../overlayer.ts";

const pad = (down: number[] = [], axes = [0, 0, 0, 0]): GatePad => ({
  id: "test pad",
  index: 0,
  connected: true,
  mapping: "standard",
  timestamp: 0,
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })),
});

test("both triggers open the layer, once per press, and an analogue trigger counts past half way", () => {
  assert.equal(bothTriggers(pad([6]).buttons), false);
  assert.equal(bothTriggers(pad([6, 7]).buttons), true);
  const half = pad().buttons.map((b, i) => (i === 6 || i === 7 ? { pressed: false, value: 0.8 } : b));
  assert.equal(bothTriggers(half), true);
  const chord = new Chord();
  assert.deepEqual(
    [false, true, true, false, true].map((d) => chord.update(d)),
    [false, true, false, false, true],
  );
});

test("the pad combination and the key clash with no game button and no player function", () => {
  // L2 and R2 alone step the panel (panelPrev, panelNext); only the two together open the layer, and pad.ts steps nothing then.
  const used = new Set(
    Object.entries(PAD_DEFAULTS)
      .filter(([action]) => !action.startsWith("panel"))
      .flatMap(([, codes]) => codes)
      .filter((c) => c !== ""),
  );
  for (const b of OVER_PAD) assert.equal(used.has(String(b)), false, `button ${b} is free by default`);
  assert.deepEqual([PAD_DEFAULTS.panelPrev, PAD_DEFAULTS.panelNext], [[String(OVER_PAD[0])], [String(OVER_PAD[1])]]);
  for (const b of OVER_PAD) assert.ok(![PAD_BACK, PAD_START, PAD_GUIDE, PAD_CLEAR].includes(b));
  // The triggers are not part of the menu's buttons either.
  assert.equal(padNav(pad([...OVER_PAD])), 0);
  // F9 can be given to nothing (the player keeps it for the companion), so it never clashes.
  assert.ok(KEY_RESERVED[OVER_KEY]);
  assert.equal(Object.values(KEY_DEFAULTS).flat().includes(OVER_KEY), false);
});

test("the layer fills 1920x1080 and a 4:3 window, keeps the middle of an ultra-wide one, with section C type", () => {
  const hd = layerBox(1920, 1080);
  assert.deepEqual([hd.left, hd.width, hd.height], [0, 1920, 1080]);
  assert.ok(Math.abs(hd.mm - 1080 / 69) < 1e-9);
  // A 1920x1080 handheld at 2.625 device pixels per CSS pixel: about 731x411 CSS pixels. Its screen
  // is about 68 mm tall, so 69 mm of layer is at least the real size. (The panels then draw in layout units, panelpage.ts.)
  const handheld = layerBox(731, 411);
  const devicePxPerMm = 1080 / 68;
  assert.ok(handheld.mm * 5 * 2.625 >= 5 * devicePxPerMm * 0.98, "the layer's millimetre is at least a real one (2% for rounding)");
  const four3 = layerBox(1024, 768);
  assert.deepEqual([four3.left, four3.width, four3.height], [0, 1024, 768]);
  assert.ok(four3.mm * 69 <= 768 + 1e-9 && four3.mm * 91 <= 1024 + 1e-9, "a 91 x 69 mm surface fits");
  const wide = layerBox(3440, 1440);
  assert.deepEqual([wide.left, wide.width], [440, 2560]);
  // About 7 lines of body text above the tab strip, wherever it opens.
  for (const b of [hd, handheld, four3, wide]) assert.ok(Math.floor((b.height - (12 + 6) * b.mm) / (6.5 * b.mm)) >= 7);
});

test("the D-pad moves to the nearest button that way, and stays at an edge", () => {
  // Two rows of three, and a tab strip of two under them.
  const r = (x: number, y: number, width = 100, height = 40): Rect => ({ x, y, width, height });
  const rects = [r(0, 0), r(120, 0), r(240, 0), r(0, 60), r(120, 60), r(240, 60), r(0, 200, 170), r(180, 200, 170)];
  assert.equal(nextFocus(rects, 0, "right"), 1);
  assert.equal(nextFocus(rects, 1, "down"), 4);
  assert.equal(nextFocus(rects, 5, "left"), 4);
  assert.equal(nextFocus(rects, 4, "down"), 6);
  assert.equal(nextFocus(rects, 5, "down"), 7);
  assert.equal(nextFocus(rects, 7, "up"), 5);
  assert.equal(nextFocus(rects, 2, "right"), -1);
  assert.equal(nextFocus(rects, 0, "up"), -1);
  assert.equal(nextFocus(rects, 99, "up"), 0);
  assert.equal(nextFocus([], 0, "up"), -1);
});

test("keys: F9 always toggles; while open the layer takes the keys but full screen and browser shortcuts", () => {
  assert.equal(layerKey({ code: "F9" }, false), "toggle");
  assert.equal(layerKey({ code: "F9" }, true), "toggle");
  assert.equal(layerKey({ code: "ArrowUp" }, false), "pass");
  assert.equal(layerKey({ code: "ArrowLeft" }, true), "left");
  assert.equal(layerKey({ code: "Enter" }, true), "choose");
  assert.equal(layerKey({ code: "Escape" }, true), "back");
  assert.equal(layerKey({ code: "Tab", shiftKey: true }, true), "prev");
  assert.equal(layerKey({ code: "KeyZ" }, true), "block");
  assert.equal(layerKey({ code: "F11" }, true), "pass");
  assert.equal(layerKey({ code: "KeyR", ctrlKey: true }, true), "pass");
});

test("the player sees nothing pressed while the layer is open, and nothing held at the close until it is let go", () => {
  const gate = new PadGate();
  const pressedIn = (pads: (GatePad | null)[]) => pads.flatMap((p) => (p ? p.buttons.flatMap((b, i) => (b.pressed ? [i] : [])) : []));
  assert.deepEqual(pressedIn(gate.filter([pad([0])])), [0]);
  gate.hide();
  const hidden = gate.filter([null, pad([0, 6, 7], [0, -1, 0, 0])]);
  assert.equal(hidden[0], null);
  assert.deepEqual(pressedIn(hidden), []);
  assert.deepEqual(hidden[1]!.axes, [0, 0, 0, 0]);
  assert.equal(hidden[1]!.id, "test pad");
  // Closed with B (button 1) held: still hidden until it is let go.
  gate.release();
  assert.deepEqual(pressedIn(gate.filter([pad([1])])), []);
  assert.deepEqual(pressedIn(gate.filter([pad([], [0, 0.9, 0, 0])])), []);
  assert.equal(gate.hiding, true);
  assert.deepEqual(pressedIn(gate.filter([pad()])), []);
  assert.equal(gate.hiding, false);
  assert.deepEqual(pressedIn(gate.filter([pad([1])])), [1]);
});

test("the game pauses while the layer is open unless the player chose otherwise", () => {
  assert.equal(pauseChoice(null), "pause");
  assert.equal(pauseChoice("nonsense"), "pause");
  assert.equal(pauseChoice("run"), "run");
});

test("after the close, axes the player never reads (a DirectInput hat, triggers resting at -1) do not keep the controllers hidden", () => {
  // Chrome on Windows: a DirectInput pad's hat is axis 9, about 1.29 or 3.29 at rest; some rest their triggers at -1.
  const resting = { ...pad([], [0, 0, -1, 0, 0, -1, 0, 0, 0, 3.29]), mapping: "" };
  assert.equal(holdsMapped(resting), false);
  assert.equal(holdsMapped(null), false);
  assert.equal(holdsMapped({ ...resting, axes: [0.9, 0, -1, 0, 0, -1, 0, 0, 0, 1.29] }), true, "the left stick counts");
  assert.equal(holdsMapped({ ...pad([12]), mapping: "" }), true, "any button can be mapped, so any button counts");
  const gate = new PadGate();
  gate.hide();
  gate.release();
  gate.filter([resting]);
  assert.equal(gate.hiding, false, "passed on at once with nothing held");
  const held = new PadGate();
  held.hide();
  held.release();
  held.filter([{ ...resting, buttons: pad([1]).buttons }]);
  assert.equal(held.hiding, true);
  held.filter([resting]);
  assert.equal(held.hiding, false, "and once B is let go");
});

test("Pause or Resume pressed in the layer's own panels hands the pause back to the player", () => {
  assert.equal(pausesByHand({ kind: "command", session: "s", id: 1, command: { do: "pause" } }), true);
  assert.equal(pausesByHand({ kind: "command", session: "s", id: 2, command: { do: "resume" } }), true);
  assert.equal(pausesByHand({ kind: "command", session: "s", id: 3, command: { do: "save", slot: 0 } }), false);
  assert.equal(pausesByHand({ kind: "hello" }), false);
});

test("squares at the edge: offered only on a screen wider than 4:3 with no second screen or on-screen pad, on by default", () => {
  const flags = { on: true, second: false, touchPad: false };
  assert.equal(showsTabs(1920, 1080, flags), true);
  assert.equal(showsTabs(1280, 800, flags), true);
  assert.equal(showsTabs(1024, 768, flags), false, "4:3: the full-screen layer");
  assert.equal(showsTabs(1080, 1920, flags), false, "upright");
  assert.equal(showsTabs(1920, 1080, { ...flags, second: true }), false);
  assert.equal(showsTabs(1920, 1080, { ...flags, touchPad: true }), false);
  assert.equal(showsTabs(1920, 1080, { ...flags, on: false }), false);
  assert.equal(tabsChoice(null), true);
  assert.equal(tabsChoice("off"), false);
});

test("squares' letters: the first letter, two letters only where titles share one", () => {
  assert.deepEqual(tabLetters(["Map", "Party"]), ["M", "P"]);
  assert.deepEqual(tabLetters(["Leads", "Log", "Map"]), ["LE", "LO", "M"]);
  assert.deepEqual(tabLetters(["A-Map", "B-Mission"]), ["A", "B"]);
});

test("squares and box: 7/69 of the height to touch, the Duo's 1280 x 960 from 1080 rows, else 4:3 at 90%", () => {
  // A 1920 x 1080 handheld (Retroid Pocket 5), eight squares, the picture filling the screen.
  const rp5 = tabLayout({
    width: 1920,
    height: 1080,
    dpr: 1,
    touch: true,
    count: 8,
    picture: { left: 0, right: 1920, gamePx: 3 },
    inset: 0,
  })!;
  assert.equal(rp5.side, 110);
  assert.deepEqual([rp5.box.width, rp5.box.height], [1280, 960]);
  assert.equal(rp5.x + rp5.side + rp5.gap, 1920, "at the edge");
  assert.equal(rp5.ys[7] + rp5.side + rp5.gap, 1080, "stacked from the bottom");
  assert.ok(rp5.ys[0] >= 62, "under the menu's button");
  assert.ok(rp5.box.left + rp5.box.width < rp5.x, "the box beside the column");
  // The same at a device-pixel ratio of 2: the box is still 1280 x 960 screen pixels.
  const dpr2 = tabLayout({ width: 960, height: 540, dpr: 2, touch: true, count: 3, picture: null, inset: 0 })!;
  assert.deepEqual([dpr2.box.width, dpr2.box.height], [640, 480]);
  // 1280 x 800 (Steam Deck): 4:3 at 90% of the height.
  const deck = tabLayout({
    width: 1280,
    height: 800,
    dpr: 1,
    touch: true,
    count: 8,
    picture: { left: 0, right: 1280, gamePx: 2 },
    inset: 0,
  })!;
  assert.equal(deck.side, 81);
  assert.deepEqual([deck.box.width, deck.box.height], [960, 720]);
  // A mouse: 48 CSS pixels.
  assert.equal(tabLayout({ width: 1920, height: 1080, dpr: 1, touch: false, count: 3, picture: null, inset: 0 })!.side, 48);
  // A game's inset counts in game pixels from the picture's edge; in a black bar it does not apply.
  const inset = tabLayout({
    width: 1920,
    height: 1080,
    dpr: 1,
    touch: true,
    count: 8,
    picture: { left: 0, right: 1920, gamePx: 3 },
    inset: 18,
  })!;
  assert.equal(rp5.x - inset.x, 54);
  const bar = tabLayout({
    width: 1920,
    height: 1080,
    dpr: 1,
    touch: true,
    count: 8,
    picture: { left: 480, right: 1440, gamePx: 4 },
    inset: 18,
  })!;
  assert.equal(bar.x, rp5.x);
  // Too little room: no squares.
  assert.equal(tabLayout({ width: 640, height: 200, dpr: 1, touch: true, count: 8, picture: null, inset: 0 }), null);
});

test("squares at the left: stacked from under the menu's height, the box to their right, the inset from the picture's left edge", () => {
  const t = tabLayout({
    width: 1920,
    height: 1080,
    dpr: 1,
    touch: true,
    count: 9,
    picture: { left: 0, right: 1920, gamePx: 3 },
    inset: 0,
    side: "left",
  })!;
  assert.equal(t.x, t.gap);
  assert.ok(t.ys[0] >= 62 && t.ys[8] + t.side <= 1080, "nine squares fit the height");
  assert.equal(t.box.left, t.x + t.side + t.gap);
  assert.deepEqual([t.box.width, t.box.height], [1280, 960]);
  const inset = tabLayout({
    width: 1920,
    height: 1080,
    dpr: 1,
    touch: true,
    count: 3,
    picture: { left: 0, right: 1920, gamePx: 3 },
    inset: 10,
    side: "left",
  })!;
  assert.equal(inset.x - inset.gap, 30);
  const bar = tabLayout({
    width: 1920,
    height: 1080,
    dpr: 1,
    touch: true,
    count: 3,
    picture: { left: 480, right: 1440, gamePx: 4 },
    inset: 10,
    side: "left",
  })!;
  assert.equal(bar.x, bar.gap, "in the black bar");
});

test("panel shortcuts keep old settings, hide every launcher and can be restored", () => {
  assert.equal(tabsChoice("hidden"), "hidden");
  assert.equal(tabsChoice("on"), true);
  assert.equal(tabsChoice("unknown"), true);
  assert.equal(nextShortcut(true, true), false);
  assert.equal(nextShortcut(false, true), "hidden");
  assert.equal(nextShortcut("hidden", true), true);
  assert.equal(nextShortcut(true, false), "hidden");
  assert.equal(nextShortcut("hidden", false), false);
});

test("Hidden suppresses the fallback button as well as the column, including after a resize", () => {
  const classes = new Set<string>();
  const root = {
    classList: {
      toggle(name: string, on: boolean) {
        if (on) classes.add(name);
        else classes.delete(name);
      },
    },
  } as unknown as HTMLElement;
  const column = { hidden: true } as HTMLElement;
  const check = (value: string, squares: boolean, menu: boolean, button: boolean, tabs: boolean) => {
    syncShortcuts(root, column, tabsChoice(value), squares, menu);
    assert.equal(!classes.has("ov-tabbed"), button);
    assert.equal(!column.hidden, tabs);
  };
  check("on", true, false, false, true);
  check("hidden", false, false, false, false);
  check("hidden", false, true, false, false);
  check("off", false, false, true, false);
  check("on", false, false, true, false);
  check("on", true, false, false, true);
});
