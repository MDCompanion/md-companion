// A status display at the top of the wide picture (moved to its top corners, or kept in the middle
// where the picture is too narrow to move it) stays whole inside what the screen shows at Zoom 3x to 6x on 1920 x 1080 and 1920 x 1200. A zoom too big for the screen
// shows only the middle of the picture (the stage centres it and cuts the rest); the player tells
// the renderer how much it shows (packages/player/display.ts, WideRenderer.seenWidth/seenHeight),
// worked out here the same way. Wonder Boy in Monster World, Herzog Zwei and Crack Down, from a
// saved state each, against a plain machine run beside them.
//
// Wonder Boy's message strip, hung under the bar when gold is found or a chest is opened, leaves
// the bar in the corners and keeps the strip's lines in the middle, below what a zoom cuts off.
//
// Then Wonder Boy's pause screen in the wide view, in a room, a shop, a boss fight and under
// water: the window the game slides down for its menu stays whole in the middle, as the console
// lays it out, also at a zoom that cuts the picture; the bar goes back to the corners on resuming.
// Buttons only: nothing writes to the game's memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readCartridge } from "../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import type { MachineState } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { resolveConsole, versionRegister } from "../../machine/src/game.ts";
import { decodeState } from "../../machine/src/state.ts";
import { Vdp } from "../../machine/src/vdp.ts";
import { pixelAspect, SHAPE_DEFAULT, viewSize } from "../../player/filters.ts";
import { ChipMap } from "../../wideview/chipmap.ts";
import { drawWide, WideRenderer, wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { GAMES } from "../index.ts";
import { findGames } from "../library.ts";
import { cartridgeImage } from "../romfile.ts";
import { localPath } from "../shared/localdata.ts";
import { MESSAGE_ROWS } from "../wonder-boy-in-monster-world/wideview.ts";

type Rules = WideViewRules & MapSource;

function romOf(id: string): Uint8Array | null {
  const copy = findGames()
    .filter((g) => g.known.game.id === id)
    .flatMap((g) => [...(g.copies ?? [g])])
    .find((c) => c.identity.support === "supported");
  return copy ? cartridgeImage(new Uint8Array(readFileSync(copy.path))) : null;
}

const statePath = (id: string, name: string) => localPath(`states/${id}/${name}.state`);
const skipFor = (id: string, names: string[]) =>
  !romOf(id)
    ? `no ${id} ROM in the ROM folders`
    : names.some((n) => !existsSync(statePath(id, n)))
      ? `a saved state is missing in local/states/${id}`
      : false;

/** A plain machine and a wide one from a saved state (or from power-on), stepped together with the same buttons. */
function pair(id: string, name: string | null) {
  const k = GAMES.find((g) => g.game.id === id)!;
  const rom = romOf(id)!;
  const cartridge = readCartridge(rom, k.game.cartridge);
  const version = versionRegister(resolveConsole(k.game.region?.(rom), cartridge.regions, undefined));
  const state = name === null ? null : (decodeState(new Uint8Array(readFileSync(statePath(id, name)))) as MachineState);
  const make = () => {
    const m = new Genesis(rom, { render: drawWide, cartridge, sixButton: k.game.sixButton, version, battery: true });
    if (state) m.restore(state);
    m.renderer!.spriteLimit = false;
    return m;
  };
  const plain = make();
  const wide = make();
  const rules = k.game.wideView!(wide) as Rules;
  const step = (frames: number, button = "") => {
    for (let f = 0; f < frames; f++) {
      rules.beforeFrame();
      plain.setButtons(0, button ? buttonMask(button) : 0);
      wide.setButtons(0, button ? buttonMask(button) : 0);
      plain.runFrame();
      wide.runFrame();
    }
  };
  return { plain, wide, rules, step, renderer: wideRenderer(wide)! };
}

/** What Fill asks for at a zoom on a screen, and how much of the picture that screen shows (display.ts, wantView). */
function fill(rules: Rules, renderer: WideRenderer, consoleWidth: number, screen: { width: number; height: number }, zoom: number): void {
  const aspect = pixelAspect(SHAPE_DEFAULT, consoleWidth);
  const size = viewSize(screen.width, screen.height, zoom, aspect);
  rules.viewWidth = Math.min(1920, Math.max(consoleWidth, size.width));
  rules.viewHeight = Math.min(1080, Math.max(224, size.height));
  renderer.seenWidth = screen.width / (zoom * aspect);
  renderer.seenHeight = screen.height / zoom;
}

/** Rows (and columns) cut off each side of the picture. */
const cuts = (r: WideRenderer) => ({
  x: r.seenWidth < r.outWidth ? Math.ceil((r.outWidth - r.seenWidth) / 2) : 0,
  y: r.seenHeight < r.outHeight ? Math.ceil((r.outHeight - r.seenHeight) / 2) : 0,
});

/** Lines `from` to `from + lines` of the plain picture's columns `x0` to `x1`, against the wide picture's row `at` and column `to` onwards: the count of rows that differ. */
function rowsDiffer(
  plain: WideRenderer,
  wide: WideRenderer,
  lines: number,
  x0: number,
  x1: number,
  at: number,
  to: number,
  from = 0,
): number {
  let differ = 0;
  for (let y = 0; y < lines; y++) {
    const p = plain.pixels.subarray((from + y) * plain.outWidth + x0, (from + y) * plain.outWidth + x1);
    const w = wide.pixels.subarray((at + y) * wide.outWidth + to, (at + y) * wide.outWidth + to + (x1 - x0));
    if (p.some((v, i) => v !== w[i])) differ++;
  }
  return differ;
}

const SCREENS = [
  { name: "1920 x 1080", width: 1920, height: 1080 },
  { name: "1920 x 1200", width: 1920, height: 1200 },
];

function displayFixture() {
  const vdp = new Vdp({
    dmaRead16: () => 0,
    cpuMclk: () => 0,
    setCpuMclk: () => {},
    setIrq: () => {},
    openBus: () => 0,
    count: () => {},
  });
  vdp.reg[1] = 0x40;
  vdp.reg[12] = 1;
  vdp.sat[3] = 1;
  vdp.cram[1] = 0xeee;
  vdp.vram.fill(0x11, 32, 64); // solid tile 1
  const r = new WideRenderer(vdp, { left: 15, right: 15 });
  r.around = "map";
  r.map = {
    tile: () => 0,
    originX: new Int32Array(2),
    originY: new Int32Array(2),
    scrollX: new Int32Array(2),
    scrollY: new Int32Array(2),
    primary: 0,
    cover: () => 0,
    coverRgb: new Uint8Array(0),
    maskLeft: 0,
    parkedY: -1,
    spriteSet: Uint8Array.of(2, 2),
    spriteEntry: Int16Array.of(32, 104, 0, 0x8001, 32, 112, 0, 0x8001),
    ready: () => true,
  };
  r.seenHeight = 1080 / 6;
  return { r, vdp };
}

test("Fill at 6x moves both halves of a sprite display across the centre line together", () => {
  const { r } = displayFixture();
  for (let y = 0; y < 224; y++) r.renderLine(y);
  // The box is exactly centred, so the tie goes to the bottom edge.
  const rows = Array.from({ length: 224 }, (_, y) => y).filter(
    (y) => r.pixels[y * r.outWidth + r.left + 32] !== r.pixels[y * r.outWidth + r.left + 31],
  );
  assert.deepEqual(
    rows,
    Array.from({ length: 16 }, (_, i) => 104 - cuts(r).y + i),
  );
});

test("fitting a right panel leaves the saved top corner intact", () => {
  const { r, vdp } = displayFixture();
  vdp.reg[2] = 0x30;
  vdp.vram[0xc001] = 1; // plane A starts with the solid tile
  r.map!.topPanel = 8;
  r.map!.topPanelSplit = 160;
  r.map!.rightPanel = 8;
  for (let y = 0; y < 224; y++) r.renderLine(y);
  for (let y = cuts(r).y; y < cuts(r).y + 8; y++) {
    assert.notEqual(r.pixels[y * r.outWidth], r.pixels[y * r.outWidth + 8]);
  }
});

test("Starflight: surface bars with the same original offset stay at opposite edges at 6x", {
  skip: skipFor("starflight", ["surface_tv_start"]),
}, () => {
  const { rules, renderer: shown, step } = pair("starflight", "surface_tv_start");
  rules.panelsAtEdges = true;
  fill(rules, shown, 320, SCREENS[0], 6);
  step(100);
  const { y } = cuts(shown);
  assert.equal(y, 22);
  assert.equal(shown.panelCount, 4);
  // Transparent panel pixels show different terrain after the move. Check each tile's bounds.
  assert.equal(shown.groupDy[shown.cellGroup[0]], y);
  assert.equal(shown.groupDy[shown.cellGroup[27 * 40]], -y);
  shown.cellGroup.forEach((g, i) => {
    if (!g) return;
    const top = shown.top + Math.floor(i / 40) * 8 + shown.groupDy[g];
    assert.ok(top >= y && top + 8 <= shown.outHeight - y);
  });
});

test("QuackShot: both halves of the bottom panel match the console inside the cut", {
  skip: skipFor("quackshot", ["rooftops"]),
}, () => {
  const { rules, renderer, plain, step } = pair("quackshot", "rooftops");
  rules.panelsAtEdges = true;
  for (const zoom of [5, 6]) {
    fill(rules, renderer, 320, SCREENS[0], zoom);
    step(100);
    assert.ok(renderer.mapDrawn && renderer.left > 0);
    assert.equal(rules.bottomPanel, 32);
    const at = renderer.outHeight - cuts(renderer).y - 32;
    const p = plain.renderer as WideRenderer;
    assert.equal(rowsDiffer(p, renderer, 32, 0, 160, at, 0, 192), 0);
    // The right half's first column shows the plate on the lives box's eight lines (the box closes
    // in the left half's end); the rest of the half is the console's.
    assert.equal(rowsDiffer(p, renderer, 32, 161, 320, at, renderer.outWidth - 159, 192), 0);
    const w = renderer.outWidth;
    for (let y = 0; y < 32; y++) {
      const line = (192 + y) * 320;
      const row = (at + y) * w;
      assert.equal(renderer.pixels[row + w - 160], p.pixels[line + (y >= 16 && y < 24 ? 161 : 160)]);
      // Both closing ends in the gap: the panel's own outer edges, mirrored.
      for (let k = 0; k < 8; k++) assert.equal(renderer.pixels[row + 160 + k], p.pixels[line + 7 - k], `${zoom}x left end`);
      for (let k = 0; k < 7; k++) assert.equal(renderer.pixels[row + w - 167 + k], p.pixels[line + 319 - k], `${zoom}x right end`);
    }
  }
});

const GAMES_WITH_CORNERS = [
  { id: "wonder-boy-in-monster-world", state: "beach" },
  { id: "herzog-zwei", state: "battle-start" },
  { id: "crack-down", state: "approach" },
];

// Every row of the console panel contributes to one visible row. Where two rows share
// a line, compare the mean of each colour channel, including one-pixel strokes.
for (const g of [
  { id: "gauntlet-4", state: "maze-level1", panel: 104 },
  { id: "dd-warriors-eternal-sun", state: "west-of-bridge", panel: 96 },
  { id: "shadowrun", state: "runner-hired", panel: 48 },
]) {
  test(`${g.id}: the whole right panel fits inside Fill at Zoom 3x to 6x`, { skip: skipFor(g.id, [g.state]) }, () => {
    const { plain, rules, step, renderer: r } = pair(g.id, g.state);
    step(1);
    const p = plain.renderer as WideRenderer;
    for (const screen of SCREENS)
      for (let zoom = 3; zoom <= 6; zoom++) {
        fill(rules, r, p.width, screen, zoom);
        // Exercise the graphics chip's opaque panel columns too, including consecutive frames.
        r.chip = g.id === "gauntlet-4" && screen.height === 1200 ? new ChipMap() : null;
        step(zoom === 3 ? 90 : 2);
        const where = `${screen.name} at ${zoom}x`;
        assert.ok(r.mapDrawn && r.right > 0, where);
        if (r.chip) assert.ok(r.chip.active, where);
        assert.equal(rules.rightPanel, g.panel, where);
        assert.equal(cuts(r).x, 0, where);
        const height = Math.min(p.outHeight, screen.height / zoom);
        const top = Math.floor((r.outHeight - height) / 2);
        assert.ok(top >= cuts(r).y && top + height <= r.outHeight - cuts(r).y, where);
        let from = 0;
        for (let y = 0; y < height; y++) {
          const end = Math.round(((y + 1) * p.outHeight) / height);
          const start = from * p.outWidth + p.outWidth - g.panel;
          const at = (top + y + 1) * r.outWidth - g.panel;
          for (let x = 0; x < g.panel; x++) {
            const a = p.pixels[start + x];
            const b = p.pixels[start + x + (end - from - 1) * p.outWidth];
            // Floor of the average in each byte, without carrying into the next channel.
            const expected = ((a & b) + (((a ^ b) & 0xfefefefe) >>> 1)) >>> 0;
            assert.equal(r.pixels[at + x], expected, `${where}: panel column ${x}, rows ${from} to ${end - 1}`);
          }
          from = end;
        }
        assert.equal(from, p.outHeight, where);
      }
  });
}

for (const g of GAMES_WITH_CORNERS) {
  test(`${g.id}: the status display at the top is whole inside what the screen shows at Zoom 3x to 6x`, {
    skip: skipFor(g.id, [g.state]),
    timeout: 300000,
  }, () => {
    let corners = 0;
    let middles = 0;
    for (const screen of SCREENS)
      for (let zoom = 3; zoom <= 6; zoom++) {
        const { plain, rules, step, renderer } = pair(g.id, g.state);
        step(1);
        fill(rules, renderer, plain.renderer!.width, screen, zoom);
        step(120);
        const where = `${screen.name} at ${zoom}x`;
        const width = plain.renderer!.width;
        const lines = rules.topPanel ?? 0;
        assert.ok(lines > 0 && renderer.outWidth > width, `${where}: the wide view is on with a display at the top`);
        const cut = cuts(renderer);
        const shown = renderer.outHeight - 2 * cut.y;
        assert.ok(lines <= shown, `${where}: room for the display`);
        const p = plain.renderer as WideRenderer;
        if (rules.topPanelInMiddle) {
          // Too narrow to move it: in the middle, below what the screen cuts off the top.
          assert.equal(rowsDiffer(p, renderer, lines, 0, width, renderer.top + cut.y, renderer.left), 0, `${where}: whole in the middle`);
          middles++;
          continue;
        }
        corners++;
        const split = Math.min(rules.topPanelSplit ?? 0, width);
        assert.equal(
          rowsDiffer(p, renderer, lines, 0, split, cut.y, cut.x),
          0,
          `${where}: the left part whole at the top of what is shown`,
        );
        assert.equal(
          rowsDiffer(p, renderer, lines, split, width, cut.y, renderer.outWidth - cut.x - (width - split)),
          0,
          `${where}: the right part whole at the top of what is shown`,
        );
      }
    console.log(`${g.id}: ${corners} sizes in the corners, ${middles} in the middle`);
    assert.ok(corners > 0);
  });
}

test("wonder-boy-in-monster-world: without the shown size the bar sits at the picture's top, cut at 6x on 1920 x 1080", {
  skip: skipFor("wonder-boy-in-monster-world", ["beach"]),
  timeout: 120000,
}, () => {
  const { plain, rules, step, renderer } = pair("wonder-boy-in-monster-world", "beach");
  step(1);
  fill(rules, renderer, plain.renderer!.width, SCREENS[0], 6);
  const seen = renderer.seenHeight;
  renderer.seenHeight = Infinity;
  step(120);
  // The same picture size, but the renderer not told: the bar's first 22 rows are off the screen.
  assert.equal(Math.ceil((renderer.outHeight - seen) / 2), 22);
  assert.equal(rowsDiffer(plain.renderer as WideRenderer, renderer, 64, 0, 160, 0, 0), 0);
});

/** Where to pause: the saved state, the buttons that reach play from it, and the window's lines while paused (the menu, or a boss fight's one-line strip). */
const PAUSES: { state: string; reach: [number, string][]; lines: number }[] = [
  { state: "beach", reach: [[60, ""]], lines: 128 },
  {
    state: "purapril-shop",
    reach: [
      [30, ""],
      [6, "Up"],
      [200, ""],
    ],
    lines: 128,
  },
  {
    state: "myconid",
    reach: [
      [10, ""],
      [4, "A"],
      [400, ""],
    ],
    lines: 80,
  },
  { state: "underwater", reach: [[60, ""]], lines: 128 },
];
const PAUSE_STATES = PAUSES.map((p) => p.state);

/** The bar in the corners and a message strip's lines in the middle, both below what is cut off the top, against the plain machine. */
function stripWhole(plain: WideRenderer, r: WideRenderer, where: string): void {
  const cut = cuts(r);
  assert.equal(rowsDiffer(plain, r, 64, 0, 160, cut.y, cut.x), 0, `${where}: the bar's left part in its corner`);
  assert.equal(rowsDiffer(plain, r, 64, 160, 256, cut.y, r.outWidth - cut.x - 96), 0, `${where}: the bar's right part in its corner`);
  assert.equal(rowsDiffer(plain, r, 24, 0, 256, r.top + cut.y + 64, r.left, 64), 0, `${where}: the strip whole in the middle`);
}

test("wonder-boy-in-monster-world: a message strip under the bar leaves the bar in the corners, in the attract demo and at a chest", {
  skip: skipFor("wonder-boy-in-monster-world", ["pygmy-armor"]),
  timeout: 600000,
}, () => {
  for (const zoom of [0, 5, 6]) {
    // The attract demo from power-on: gold found, the window 11 rows of cells from frame 1799 to 1856.
    const demo = pair("wonder-boy-in-monster-world", null);
    if (zoom) fill(demo.rules, demo.renderer, 256, SCREENS[0], zoom);
    else {
      demo.rules.viewWidth = 424;
      demo.rules.viewHeight = 224;
    }
    demo.step(1798);
    for (let frame = 1799; frame <= 1856; frame++) {
      demo.step(1);
      const where = `demo frame ${frame} at ${zoom || "424 x 224"}`;
      assert.equal(demo.wide.vdp.reg[18], MESSAGE_ROWS, `${where}: the strip is up`);
      if (frame === 1799) continue; // the rules see the window before the frame: the strip's first frame is drawn as the bar alone
      assert.ok(!demo.rules.topPanelInMiddle && demo.rules.topPanel === 64, `${where}: the bar in the corners`);
      if (frame % 8 === 0) stripWhole(demo.plain.renderer as WideRenderer, demo.renderer, where);
    }
    demo.step(2);
    assert.equal(demo.wide.vdp.reg[18], 8);
    // A chest: the same strip, from a saved state.
    const chest = pair("wonder-boy-in-monster-world", "pygmy-armor");
    chest.step(1);
    if (zoom) fill(chest.rules, chest.renderer, 256, SCREENS[0], zoom);
    else {
      chest.rules.viewWidth = 424;
      chest.rules.viewHeight = 224;
    }
    chest.step(20);
    chest.step(4, "Up");
    let seen = 0;
    for (let f = 0; f < 200 && seen < 10; f++) {
      chest.step(1);
      // From the frame after it comes up (the rules see the window before each frame).
      if (chest.wide.vdp.reg[18] !== MESSAGE_ROWS || chest.rules.topPanelBelow !== 24) continue;
      seen++;
      assert.equal(chest.rules.topPanelInMiddle, false, "the chest's strip: the bar in the corners");
      stripWhole(chest.plain.renderer as WideRenderer, chest.renderer, `chest at ${zoom || "424 x 224"}`);
    }
    assert.equal(seen, 10, "the chest's message strip came up");
  }
});

test("wonder-boy-in-monster-world: paused in the wide view the menu is whole in the middle, and the bar returns to the corners", {
  skip: skipFor("wonder-boy-in-monster-world", PAUSE_STATES),
  timeout: 600000,
}, () => {
  for (const { state: name, reach, lines } of PAUSES)
    for (const zoom of [3, 5, 6]) {
      const where = `${name} at ${zoom}x`;
      const { plain, wide, rules, step, renderer } = pair("wonder-boy-in-monster-world", name);
      step(1);
      fill(rules, renderer, plain.renderer!.width, SCREENS[0], zoom);
      for (const [frames, button] of reach) step(frames, button);
      assert.equal(rules.topPanel, 64, `${where}: in play, the bar`);
      // The window grows one row a frame (or jumps to 10 at a boss); from the frame after it starts, the whole window is in the middle.
      let grown = 0;
      for (let f = 0; f < 64; f++) {
        step(1, f < 4 ? "Start" : "");
        if (grown > 0) assert.ok(rules.topPanelInMiddle, `${where}: the window in the middle while it grows, frame ${f}`);
        if (wide.vdp.reg[18] > 8) grown++;
      }
      assert.ok(grown > 0, `${where}: the window grew`);
      const p = plain.renderer as WideRenderer;
      const width = p.width;
      assert.equal(rules.topPanel, lines, `${where}: paused, the window is the bar and the menu`);
      assert.equal(rules.topPanelInMiddle, true, `${where}: kept in the middle`);
      assert.ok(renderer.outWidth > width, `${where}: still wide`);
      assert.deepEqual(wide.ram, plain.ram, `${where}: the same game`);
      const cut = cuts(renderer);
      if (cut.y === 0)
        assert.equal(
          rowsDiffer(p, renderer, 224, 0, width, renderer.top, renderer.left),
          0,
          `${where}: the middle is the console's paused picture`,
        );
      // The whole window, every row of it, below what the screen cuts off the top.
      assert.equal(rowsDiffer(p, renderer, lines, 0, width, renderer.top + cut.y, renderer.left), 0, `${where}: the pause window whole`);
      step(4, "Start");
      step(30);
      assert.equal(rules.topPanel, 64, `${where}: resumed, the bar`);
      assert.equal(rules.topPanelInMiddle, false, `${where}: in the corners again`);
      assert.equal(rowsDiffer(p, renderer, 64, 0, 160, cut.y, cut.x), 0, `${where}: the bar's left part in its corner`);
    }
});
