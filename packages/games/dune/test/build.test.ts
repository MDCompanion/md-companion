// Dune's build options as buttons (build.ts, companion/buildpanel.ts). With a ROM in the library and the
// saved state at the start of mission 1 (skipped without them): the yard's options worked out with
// the menu closed equal the game's own list once the menu opens; with the menu opened by buttons,
// the panel's buttons are the menu's items, and a tap on Concrete moves the highlight there and
// presses A with the pad alone (no memory written), and the yard starts building it; with the menu
// closed, a tap on Windtrap opens the yard's menu by tap to select (only the cursor's two words
// written) and the yard starts building a windtrap.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { DunePanelObserver } from "../artmap.ts";
import type { DuneViews } from "../artmap.ts";
import {
  MENU_COLUMN,
  MENU_ITEMS,
  MENU_OPEN,
  MENU_PLACES,
  MENU_ROW,
  MenuChooser,
  STUCK_FRAMES,
  playerFactories,
  readBuildMenu,
  readCatalogue,
  stepToward,
} from "../build.ts";
import { BUILD_STYLE, buildLayout } from "../companion/buildpanel.ts";
import { u16 as w16 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");
const skip = found && existsSync(STATE) ? false : "no Dune ROM or no saved state";

const YARD_LINK = 0x4eb8 + 3;
const YARD_MAKING = 0x4eb8 + 0x52;

function fromState(rom: Uint8Array): Genesis {
  const m = new Genesis(rom, { render: drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  return m;
}

function run(m: Genesis, frames: number, button = ""): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, button ? buttonMask(button) : 0);
    m.runFrame();
  }
}

/** Frames as the game page runs them: the observer's between and pad, a snapshot every 4 frames. Work-RAM changes made by `between` are noted. */
function play(m: Genesis, o: DunePanelObserver, frames: number, writes: Set<number>): void {
  for (let i = 0; i < frames; i++) {
    const before = m.ram.slice();
    o.between(m);
    for (let a = 0; a < 0x10000; a++) if (before[a] !== m.ram[a]) writes.add(a);
    m.setButtons(0, o.pad(m.ram, { buttons: 0, any: false }));
    m.runFrame();
    if (m.frame % 4 === 0) o.take(m.frame, m.ram, []);
  }
}

test("the highlight's way to an item: along its row, otherwise to the first column, then up or down", () => {
  const [up, down, left, right] = ["Up", "Down", "Left", "Right"].map((b) => buttonMask(b));
  assert.equal(stepToward(0, 0), 0);
  assert.equal(stepToward(0, 2), right);
  assert.equal(stepToward(2, 4), left);
  assert.equal(stepToward(0, 4), down);
  assert.equal(stepToward(3, 4), right);
  assert.equal(stepToward(7, 1), left);
  assert.equal(stepToward(6, 1), up);
  assert.equal(readCatalogue(new Uint8Array(0x80000)), null, "no tables on another cartridge");
});

test("with no mission and no menu the panel says how to build", () => {
  const o = new DunePanelObserver(null, new Uint8Array(0));
  o.take(1, new Uint8Array(0x10000), []);
  const layout = buildLayout(o.views());
  assert.equal(layout.sections.length, 0);
  assert.match(layout.note, /US cartridge|Open a building's menu to build/);
});

test("the yard's options with the menu closed equal its menu; a tap on Concrete chooses it with the pad alone and the yard builds it", {
  skip,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const cat = readCatalogue(rom)!;
  assert.ok(cat);
  const m = fromState(rom);
  run(m, 30);
  const o = new DunePanelObserver(null, rom);
  o.take(m.frame, m.ram, []);
  const closed = o.views().build;
  assert.equal(closed.menu.open, false);
  assert.equal(closed.factories.length, 1, "the yard");
  const predicted = closed.factories[0].options!.map((i) => i.type);
  // The cursor starts on the yard: A opens its menu.
  run(m, 1, "A");
  run(m, 60);
  o.take(m.frame, m.ram, []);
  const menu = readBuildMenu(m.ram, cat);
  assert.equal(menu.open, true);
  const bytes = [...m.ram.subarray(MENU_ITEMS, MENU_ITEMS + MENU_PLACES)].filter((b) => b !== 0x80);
  assert.deepEqual(predicted.slice(3), bytes.slice(3), "worked out with the menu closed, equal to the game's list");
  assert.deepEqual(
    playerFactories(m.ram, rom, cat)[0]
      .options!.map((i) => i.type)
      .slice(3),
    bytes.slice(3),
  );
  const layout = buildLayout(o.views() as DuneViews);
  const buttons = layout.sections[0].buttons;
  assert.deepEqual(
    buttons.map((b) => ("choose" in b.action ? b.action.choose.code : -1)),
    bytes,
    "one button for every item, in the menu's order",
  );
  const concrete = buttons.find((b) => b.name === "Concrete")!;
  assert.ok(concrete && concrete.cost > 0);
  assert.equal(m.ram[YARD_LINK], 0xff, "nothing being built yet");
  o.act(concrete.action);
  const writes = new Set<number>();
  play(m, o, 200, writes);
  assert.equal(writes.size, 0, "the pad alone: no memory written");
  assert.equal(o.builder.chooser.chosen, 1);
  assert.notEqual(m.ram[YARD_LINK], 0xff, "the yard is building");
  assert.equal(w16(m.ram, YARD_MAKING), 1, "concrete");
});

test("with the menu closed, a tap on Windtrap opens the yard's menu by tap to select and the yard builds it", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const o = new DunePanelObserver(null, rom);
  o.take(m.frame, m.ram, []);
  const layout = buildLayout(o.views());
  const windtrap = layout.sections[0].buttons.find((b) => b.name === "Windtrap")!;
  assert.ok(windtrap && "open" in windtrap.action);
  o.act(windtrap.action);
  const writes = new Set<number>();
  play(m, o, 360, writes);
  assert.ok(
    [...writes].every((a) => a >= 0xbf12 && a <= 0xbf15),
    `only the cursor written: ${[...writes].map((a) => a.toString(16))}`,
  );
  assert.equal(o.builder.opened, 1, "the yard's menu opened");
  assert.equal(o.builder.note, "Chose Windtrap.");
  assert.notEqual(m.ram[YARD_LINK], 0xff, "the yard is building");
  assert.equal(w16(m.ram, YARD_MAKING), 9, "a windtrap");
});

test("a menu whose highlight does not move is given up after STUCK_FRAMES frames, not one check in 13", () => {
  // The yard's menu while it builds: the game holds the highlight still.
  const ram = new Uint8Array(0x10000);
  ram[MENU_OPEN] = 1;
  ram.set([0xff, 0xfe, 0xfb, 0x01, 0x09], MENU_ITEMS);
  ram[MENU_ROW] = 1;
  ram[MENU_COLUMN] = 1;
  const chooser = new MenuChooser();
  chooser.choose(3, 0x01, "Concrete");
  let frames = 0;
  while (chooser.busy && frames < 2000) {
    chooser.pad(ram, { buttons: 0, any: false });
    frames++;
  }
  assert.equal(chooser.busy, false);
  assert.ok(frames <= STUCK_FRAMES + 2, `gave up after ${frames} frames`);
  assert.match(chooser.note, /Could not reach Concrete/);
});

test("with the menu closed, a factory whose options are not worked out gets one button, Open its menu", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const o = new DunePanelObserver(null, rom);
  o.take(m.frame, m.ram, []);
  const views = o.views();
  // Mission 1 has only the yard: a made-up light factory beside it, as playerFactories gives one (no options).
  const factory = { ...views.build.factories[0], number: 1, type: 6, name: "Light Factory", options: null };
  const layout = buildLayout({ ...views, build: { ...views.build, factories: [...views.build.factories, factory] } });
  const section = layout.sections.find((s) => s.heading === "Light Factory")!;
  assert.deepEqual(
    section.buttons.map((b) => b.name),
    ["Open its menu"],
  );
  const action = section.buttons[0].action;
  assert.ok("open" in action && action.open.type === -1 && action.open.building === 1);
});

test("a build button's price wraps under its name and a cell is as wide as the longest name", () => {
  // In the Game font long names and prices can spill out of their cells and make the panel scroll
  // sideways.
  const rule = (sel: string) => BUILD_STYLE.split("\n").find((l) => l.trim().startsWith(sel + " {"))!;
  assert.match(rule(".dune-build button"), /flex-wrap: wrap/);
  assert.match(rule(".dune-build button"), /min-width: 0/);
  assert.match(rule(".dune-build .grid"), /max\(calc\(var\(--mm\) \* 30\), calc\(10ch /, "room for Devastator, the longest word");
  assert.match(rule(".dune-build button .cost"), /margin-left: auto/);
});
