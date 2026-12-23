// The squares that open the panels over the game on one screen (packages/standalone/overlayer.ts)
// against every game that has them: each square's letter, and the column kept clear of every
// status display the game draws, at 16:9 (1920 x 1080, zoom 3: 640 x 360 game pixels) and 16:10
// (1280 x 800, zoom 2: 640 x 400).
//
// A game whose wide view moves no status display only draws one inside the console's own picture,
// so its column need only stay outside that. A game that moves one (status bars to the edges, a
// status panel to the right edge) is run from each of its saved states twice, with the display
// moved and left in the middle, and the column's pixels compared: any display under the column
// would differ. Controls move Starflight's column onto its surface gauge, Shadowrun's onto its panel
// and Wonder Boy in Monster World's onto its status bar in the top-left corner, to show the check sees.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../machine/src/cartridge.ts";
import { Genesis } from "../../machine/src/genesis.ts";
import type { MachineState } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { resolveConsole, versionRegister } from "../../machine/src/game.ts";
import { SCREEN_WIDTH } from "../../machine/src/render.ts";
import { decodeState } from "../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../wideview/render.ts";
import { tabLayout, tabLetters } from "../../standalone/overlayer.ts";
import { GAMES } from "../index.ts";
import { findGames } from "../library.ts";
import { cartridgeImage } from "../romfile.ts";
import { localPath } from "../shared/localdata.ts";

const known = (id: string) => GAMES.find((k) => k.game.id === id)!;
const titles = (id: string) => known(id).pagePanels!.panels.map((p) => p.title);
const tabbed = GAMES.filter((k) => k.pagePanels?.oneScreenTabs);

const SCREENS = [
  { name: "16:9", width: 1920, height: 1080, zoom: 3 },
  { name: "16:10", width: 1280, height: 800, zoom: 2 },
];
type Screen = (typeof SCREENS)[number];

/** The column's rectangle in game pixels of the wide picture, for a game's squares on a screen. */
function column(
  id: string,
  s: Screen,
  inset = known(id).pagePanels!.oneScreenTabs?.inset ?? 0,
  side = known(id).pagePanels!.oneScreenTabs?.side,
) {
  const count = known(id).pagePanels!.panels.length + 1;
  const picture = { left: 0, right: s.width, gamePx: s.zoom };
  const top = known(id).pagePanels!.oneScreenTabs?.top;
  const t = tabLayout({ width: s.width, height: s.height, dpr: 1, touch: true, count, picture, inset, side, top });
  assert.ok(t, `${id} at ${s.name}: the squares fit`);
  return {
    left: Math.floor(t.x / s.zoom),
    right: Math.ceil((t.x + t.side) / s.zoom),
    top: Math.floor(Math.min(...t.ys) / s.zoom),
    bottom: Math.ceil((Math.max(...t.ys) + t.side) / s.zoom),
    px: t.side,
  };
}

/** How the game's wide view moves a status display, or null when it moves none. */
function mover(rules: WideViewRules): ((r: WideViewRules, moved: boolean) => void) | null {
  if (rules.movesPanels) return (r, moved) => void (r.panelsAtEdges = moved);
  if (rules.panelAtRight !== undefined) return (r, moved) => void (r.panelAtRight = moved);
  return null;
}

test("every game with panels has the squares", () => {
  const without = GAMES.filter((k) => k.pagePanels && !k.pagePanels.oneScreenTabs).map((k) => k.game.id);
  assert.deepEqual(without, []);
});

test("letters: one each, two where titles share the first", () => {
  const twoPairs = ["Map", "Bridge", "Goals", "Leads", "Systems", "Log", "Ship"];
  assert.deepEqual(tabLetters(twoPairs), ["M", "B", "G", "LE", "SY", "LO", "SH"]);
  assert.deepEqual(tabLetters(titles("starflight")), ["MA", "B", "MI", "P", "L", "S"]);
  assert.deepEqual(tabLetters(titles("phantasy-star-4")), ["M", "B", "P", "I", "Q"]);
  assert.deepEqual(tabLetters(titles("shadowrun")), ["M", "G", "ST", "T", "L", "P", "SH", "R"]);
  for (const k of tabbed) {
    const letters = tabLetters(titles(k.game.id));
    assert.equal(new Set(letters).size, letters.length, `${k.game.id}: ${letters.join(" ")} tell the panels apart`);
  }
});

test("a game that moves no status display: the column stays outside the console's picture", () => {
  for (const k of tabbed) {
    const m = new Genesis(new Uint8Array(0x10000), { render: drawWide });
    const rules = k.game.wideView?.(m);
    if (rules && mover(rules)) continue; // checked on its saved states below
    for (const s of SCREENS) {
      const c = column(k.game.id, s);
      const consoleLeft = (640 - SCREEN_WIDTH) / 2;
      const outside = c.left >= consoleLeft + SCREEN_WIDTH || c.right <= consoleLeft;
      assert.ok(outside, `${k.game.id} at ${s.name}: column at game pixels ${c.left} to ${c.right}`);
      assert.ok(c.px >= 7 * (s.height / 69) - 1, `${k.game.id} at ${s.name}: squares of ${c.px} CSS pixels`);
    }
  }
});

test("a game whose wide view moves a status panel to the right edge has its column at the left", () => {
  for (const k of tabbed) {
    const rules = k.game.wideView?.(new Genesis(new Uint8Array(0x10000), { render: drawWide }));
    if (rules?.panelAtRight !== undefined) assert.equal(k.pagePanels!.oneScreenTabs!.side, "left", k.game.id);
  }
});

// ---- the games that move a status display, from their saved states

function romOf(id: string): Uint8Array | null {
  const copies = findGames()
    .filter((g) => g.known.game.id === id)
    .flatMap((g) => [...(g.copies ?? [g])])
    .filter((c) => c.identity.support === "supported");
  const copy = copies.find((c) => c.identity.version?.includes("revision 01")) ?? copies[0];
  return copy ? cartridgeImage(new Uint8Array(readFileSync(copy.path))) : null;
}
const statesOf = (id: string): string[] => {
  const dir = localPath(`states/${id}`);
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".state"))
        .map((f) => join(dir, f))
    : [];
};

/** Pixels of the column's rectangle that differ with the status display moved and in the middle, after `frames`. */
function underColumn(
  id: string,
  state: string,
  s: Screen,
  inset?: number,
  side?: "left" | "right",
  frames = 120,
): { differ: number; wide: boolean } {
  const k = known(id);
  const rom = romOf(id)!;
  const cartridge = readCartridge(rom, k.game.cartridge);
  const version = versionRegister(resolveConsole(k.game.region?.(rom), cartridge.regions, undefined));
  const run = (moved: boolean) => {
    const m = new Genesis(rom, { render: drawWide, cartridge, sixButton: k.game.sixButton, version, battery: true });
    m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
    const rules = k.game.wideView!(m)!;
    rules.viewWidth = 640;
    rules.viewHeight = s.height / s.zoom;
    mover(rules)!(rules, moved);
    for (let f = 0; f < frames; f++) {
      rules.beforeFrame();
      m.setButtons(0, 0);
      m.runFrame();
    }
    return wideRenderer(m)!;
  };
  const a = run(true);
  const b = run(false);
  const wide = a.outWidth === 640 && a.outHeight === s.height / s.zoom;
  if (!wide) return { differ: 0, wide };
  const c = column(id, s, inset, side);
  let differ = 0;
  for (let y = c.top; y < c.bottom; y++)
    for (let x = c.left; x < c.right; x++) if (a.pixels[y * 640 + x] !== b.pixels[y * 640 + x]) differ++;
  return { differ, wide };
}

for (const k of tabbed) {
  const id = k.game.id;
  const rules = k.game.wideView?.(new Genesis(new Uint8Array(0x10000), { render: drawWide }));
  if (!rules || !mover(rules)) continue;
  const states = statesOf(id);
  const skip = !romOf(id) ? `no ${id} ROM in the ROM folders` : !states.length ? `no saved state in local/states/${id}` : false;
  test(`${id}: no moved status display under the column, from each saved state, at 16:9 and 16:10`, { skip }, () => {
    let wideOnes = 0;
    for (const state of states)
      for (const s of SCREENS) {
        const { differ, wide } = underColumn(id, state, s);
        if (wide) wideOnes++;
        assert.equal(differ, 0, `${state} at ${s.name}: status pixels under the column`);
      }
    assert.ok(wideOnes > 0, `${id}: at least one saved state shows the wide picture`);
  });
}

const sfSurface = localPath("states/starflight/surface_tv_start.state");
test("control: Starflight's column at the very edge would cover the surface gauge", {
  skip: !romOf("starflight") ? "no Starflight ROM" : !existsSync(sfSurface) ? "no saved state surface_tv_start" : false,
}, () => {
  for (const s of SCREENS)
    assert.ok(underColumn("starflight", sfSurface, s, 0).differ > 0, `the gauge under a column at the edge, ${s.name}`);
});

const shadowrunState = localPath("states/shadowrun/sr_o2.state");
test("control: Shadowrun's column at the right edge would cover its status panel", {
  skip: !romOf("shadowrun") ? "no Shadowrun ROM" : !existsSync(shadowrunState) ? "no saved state sr_o2" : false,
}, () => {
  for (const s of SCREENS)
    assert.ok(underColumn("shadowrun", shadowrunState, s, 0, "right").differ > 0, `the panel under a column at the right, ${s.name}`);
});

const monsterWorldState = localPath("states/wonder-boy-in-monster-world/castlewall.state");
test("control: Wonder Boy in Monster World's column at the left, from the top, would cover its status bar in the top corner", {
  skip: !romOf("wonder-boy-in-monster-world")
    ? "no Wonder Boy in Monster World ROM"
    : !existsSync(monsterWorldState)
      ? "no saved state castlewall"
      : false,
}, () => {
  for (const s of SCREENS)
    assert.ok(
      underColumn("wonder-boy-in-monster-world", monsterWorldState, s, 0, "left").differ > 0,
      `the bar under a column at the left, ${s.name}`,
    );
});
