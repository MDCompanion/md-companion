// The game's menus read from work RAM and the screen (menus.ts), and the mouse, taps and number
// keys that work them (menuinput.ts, MenuSession). With invented memory: where the game is
// waiting. With local game files (skipped without them): the reader against the processor's own
// registers on the running game, and clicks and number keys on the bridge and in a starport
// room, by buttons only, as the player's input path gives them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { HELD_FRAMES, MenuSession, menuInput, shownRect } from "../menuinput.ts";
import { CREW_LIST_KEY, GameMenus, pausedAt, waitingAt } from "../menus.ts";
import { game } from "../module.ts";
import { Pilot } from "../pilot.ts";
import { pilotKnows } from "../pilot-read.ts";
import { readPrompt } from "../typist.ts";
import { ownRomFile } from "./ownfiles.ts";
import { localPath } from "../../shared/localdata.ts";

const put32 = (bytes: Uint8Array, a: number, v: number) => {
  bytes[a] = v >>> 24;
  bytes[a + 1] = (v >>> 16) & 0xff;
  bytes[a + 2] = (v >>> 8) & 0xff;
  bytes[a + 3] = v & 0xff;
};
/** An invented ROM: nothing but `jsr ($329C).w` just before each of `rets`. */
function romWith(rets: number[]): Uint8Array {
  const rom = new Uint8Array(0x20000);
  for (const ret of rets) put32(rom, ret - 4, 0x4eb8329c);
  return rom;
}

test("the wait is found on the stack: an address inside the frame wait right under one that follows a call of it", () => {
  const rom = romWith([0x2664, 0xb41c]);
  const ram = new Uint8Array(0x10000);
  assert.equal(waitingAt(rom, ram), null, "nothing on the stack: busy");
  put32(ram, 0xffe4, 0x2664);
  assert.equal(waitingAt(rom, ram), null, "a return address alone is not a wait: the game may have gone on");
  put32(ram, 0xffe0, 0x32a2);
  assert.deepEqual(waitingAt(rom, ram), { slot: 0xffe4, ret: 0x2664 });
  // A mark left deeper down by an earlier, deeper wait is passed over: the highest one is live.
  put32(ram, 0xfff4, 0xb41c);
  put32(ram, 0xfff0, 0x329c);
  assert.deepEqual(waitingAt(rom, ram), { slot: 0xfff4, ret: 0xb41c });
  // The interrupted address must be inside the wait, and the return address must follow a call of it.
  put32(ram, 0xfff0, 0x32b0);
  assert.deepEqual(waitingAt(rom, ram), { slot: 0xffe4, ret: 0x2664 });
  put32(ram, 0xffe4, 0x2668);
  assert.equal(waitingAt(rom, ram), null);
  assert.equal(waitingAt(rom, new Uint8Array(16)), null, "not a console's work RAM");
});

test("with a ROM the menus were not measured in nothing is recognised, and the option is not offered", () => {
  const rom = romWith([0x2664]);
  assert.equal(new GameMenus(rom).known, false);
  assert.equal(menuInput.open(rom), null);
  const session = new MenuSession(rom);
  const m = {
    rom,
    ram: new Uint8Array(0x10000),
    vdp: { vram: new Uint8Array(0x10000), reg: new Uint8Array(32), vsram: new Uint16Array(64) },
  };
  assert.equal(session.tap(m, 10, 10, null), false);
  assert.equal(session.key(m, 1), false);
  assert.equal(session.pad(m, { buttons: 0, any: false }, null), 0);
});

test("an entry is looked for where the picture shows it: past the margins, and where its panel was moved to", () => {
  const rect = { x: 48, y: 72, w: 144, h: 8 };
  assert.deepEqual(shownRect(rect, null), rect);
  const cellGroup = new Uint8Array(40 * 28);
  const picture = { left: 40, top: 8, moving: false, cellGroup, groupDx: new Int32Array(256), groupDy: new Int32Array(256) };
  assert.deepEqual(shownRect(rect, picture), { x: 88, y: 80, w: 144, h: 8 });
  cellGroup[9 * 40 + 15] = 3;
  picture.groupDx[3] = -40;
  picture.groupDy[3] = 16;
  assert.deepEqual(shownRect(rect, picture), { x: 88, y: 80, w: 144, h: 8 }, "panels were not moved in the last frame");
  picture.moving = true;
  assert.deepEqual(shownRect(rect, picture), { x: 48, y: 96, w: 144, h: 8 });
});

test("the option is off unless chosen: the module only offers it", () => {
  assert.equal(game.menuInput, menuInput);
  assert.match(menuInput.label, /Mouse and number keys in menus/);
  assert.match(menuInput.controls, /<kbd>1<\/kbd> to <kbd>9<\/kbd>/);
});

// ---- the running game (local game files)

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const position = (name: string) => join(localPath("runtime/dev"), `starflight_${name}.state`);
const have = (name: string) =>
  !rom ? "needs a ROM in the library" : !existsSync(position(name)) ? `needs local/runtime/dev/starflight_${name}.state` : false;
function boot(name: string): Genesis {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState);
  for (let i = 0; i < 10; i++) m.runFrame();
  return m;
}
const NONE = { buttons: 0, any: false };
const WAIT = 0x329c;
/** One frame with `buttons`; the wait found in work RAM must be the one the processor is in. */
function frame(m: Genesis, buttons: number): void {
  m.setButtons(0, buttons);
  m.runFrame();
  const pc = m.cpu.pc >>> 0,
    found = waitingAt(m.rom, m.ram);
  const inWait = pc >= WAIT && pc <= WAIT + 0x0c;
  assert.equal(!!found, inWait, `frame ended at $${pc.toString(16)}: waiting ${inWait}, found ${!!found}`);
  if (found) assert.equal(found.slot, m.cpu.r[15] & 0xffff, "the place on the stack is where the stack pointer is");
}
/** Runs the session's presses until it has no more (or `limit` frames), then `settle` frames more. */
function play(m: Genesis, session: MenuSession, limit = 600, settle = 30): number {
  let frames = 0;
  while (session.busy && frames++ < limit) frame(m, session.pad(m, NONE, null));
  for (let i = 0; i < settle; i++) frame(m, 0);
  return frames;
}
const middle = (r: { x: number; y: number; w: number; h: number }) => [r.x + (r.w >> 1), r.y + (r.h >> 1)] as const;

test("the bridge on the running game: a number key calls a station, a tap picks a command, a key past the end says so", {
  skip: have("space_free"),
}, () => {
  const m = boot("space_free");
  const menus = new GameMenus(m.rom);
  const session = menuInput.open(m.rom) as MenuSession;
  assert.ok(session && menus.known);
  assert.equal(menus.read(m), null);
  assert.equal(menus.flightIdle(m), true);
  // A tap in flight with nothing open is an ordinary click on the picture.
  assert.equal(session.tap(m, 100, 80, null), false);
  assert.equal(session.busy, false);
  // 2: C opens the stations, the highlight goes to the second, A chooses it.
  assert.equal(session.key(m, 2), true);
  assert.ok(play(m, session) < 600);
  assert.deepEqual(session.takeNotes(), []);
  const menu = menus.read(m)!;
  assert.ok(menu, "the navigator's list is open");
  assert.notEqual(menu.key, CREW_LIST_KEY);
  assert.equal(menu.entries.length, 4);
  assert.equal(menu.index, 0);
  // A key past the end says so and presses nothing.
  assert.equal(session.key(m, 7), true);
  assert.deepEqual(session.takeNotes(), ["This menu has 4 entries."]);
  assert.equal(session.busy, false);
  // A tap beside the list is not taken; a tap on the third row moves there and chooses it.
  assert.equal(session.tap(m, 300, 200, null), false);
  const [x, y] = middle(menu.entries[2]);
  assert.equal(session.tap(m, x, y, null), true);
  // While the presses go, the highlight is seen on the third row before the list closes.
  let sawThird = false;
  for (let f = 0; f < 600 && session.busy; f++) {
    frame(m, session.pad(m, NONE, null));
    const now = menus.read(m);
    if (now && now.key === menu.key && now.index === 2) sawThird = true;
  }
  assert.ok(sawThird, "the highlight went to the tapped row");
  assert.equal(session.busy, false);
  assert.deepEqual(session.takeNotes(), []);
});

test("the bridge: the player's own press drops what was waiting, and a tap on a busy game is kept, then dropped with a line", {
  skip: have("space_free"),
}, () => {
  const m = boot("space_free");
  const session = menuInput.open(m.rom) as MenuSession;
  session.key(m, 1);
  assert.equal(session.busy, true);
  assert.equal(session.pad(m, { buttons: 64, any: true }, null), 0);
  assert.equal(session.busy, false);
  // Busy: the frame ended outside the frame wait (invented here: the mark on the stack rubbed out in a copy).
  const busy = { rom: m.rom, ram: m.ram.slice(), vdp: m.vdp };
  const at = waitingAt(m.rom, m.ram)!;
  busy.ram.fill(0, at.slot - 4, at.slot);
  assert.equal(session.tap(busy, 100, 80, null), true, "kept for when the game is ready");
  assert.equal(session.busy, true);
  for (let f = 0; f < HELD_FRAMES; f++) assert.equal(session.pad(busy, NONE, null), 0);
  assert.deepEqual(session.takeNotes(), []);
  session.pad(busy, NONE, null);
  assert.deepEqual(session.takeNotes(), ["The game was busy: the tap was dropped."]);
  assert.equal(session.busy, false);
  // A key kept while the game was busy is acted on when the game comes to rest in flight.
  assert.equal(session.key(busy, 3), true);
  session.pad(m, NONE, null);
  assert.equal(session.busy, true, "in flight the kept key calls the station");
  session.cancel();
  assert.equal(session.busy, false);
});

test("a starport room on the running game: a tap on a button that can be chosen presses it, one that cannot says so", {
  skip: have("starport_corridor"),
}, () => {
  const m = boot("starport_corridor");
  const menus = new GameMenus(m.rom);
  const session = menuInput.open(m.rom) as MenuSession;
  // The corridor is no menu: a tap there is an ordinary click.
  assert.equal(session.tap(m, 160, 112, null), false);
  // To the Personnel door (the pilot's walk) and in, as a player would.
  const pilot = new Pilot(pilotKnows(m.rom));
  pilot.ask({ on: "pilot", do: "door", id: "personnel" });
  for (let f = 0; f < 900 && (f === 0 || pilot.state === "working"); f++) frame(m, pilot.pad(m.ram, NONE));
  for (let f = 0; f < 10; f++) frame(m, 0);
  for (let f = 0; f < 6; f++) frame(m, 1);
  let menu = null as ReturnType<GameMenus["read"]>;
  for (let f = 0; f < 600 && !(menu = menus.read(m)); f++) frame(m, 0);
  assert.ok(menu && menu.model.kind === "grid", "the room's buttons");
  assert.equal(menu.entries.length, 6);
  const model = menu.model as Extract<typeof menu.model, { kind: "grid" }>;
  const off = model.disabled.indexOf(true);
  if (off >= 0) {
    const [x, y] = middle(menu.entries[off]);
    assert.equal(session.tap(m, x, y, null), true);
    assert.deepEqual(session.takeNotes(), ["That entry cannot be chosen now."]);
    assert.equal(session.busy, false);
  }
  // On a new game only Add can be chosen, and the highlight is on it: a tap there presses A, and
  // the game asks for the new crew member's name.
  assert.equal(model.disabled[menu.index], false);
  const [x, y] = middle(menu.entries[menu.index]);
  assert.equal(session.tap(m, x, y, null), true);
  assert.ok(play(m, session, 600, 60) < 600);
  assert.deepEqual(session.takeNotes(), []);
  assert.equal(readPrompt(m.ram)?.id, "name.starport");
});

/** True when the processor is in the loop of the menu Start opens, or in a routine that loop called. */
function processorInPause(m: Genesis): boolean {
  const pc = m.cpu.pc >>> 0;
  if (pc >= 0x382bc && pc <= 0x3830e) return true;
  const sp = m.cpu.r[15] & 0xffff;
  const long = (a: number) => ((m.ram[a] << 24) | (m.ram[a + 1] << 16) | (m.ram[a + 2] << 8) | m.ram[a + 3]) >>> 0;
  for (let offset = 0; offset <= 16; offset += 2) if (long(sp + offset) === 0x382c0 || long(sp + offset) === 0x38302) return true;
  return false;
}

test("the menu Start opens is found in work RAM although its loop never waits for a frame", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(pausedAt(ram), false);
  put32(ram, 0xffec, 0xbbbc);
  assert.equal(pausedAt(ram), false); // the bridge's call alone: the loop has not been seen
  put32(ram, 0xffe8, 0x382c0);
  assert.equal(pausedAt(ram), true); // in the controller routine, called from the loop
  put32(ram, 0xffe8, 0x38302);
  assert.equal(pausedAt(ram), true); // in the cursor's draw
  put32(ram, 0xffe8, 0x382ea);
  assert.equal(pausedAt(ram), true); // in the loop itself
  put32(ram, 0xffe8, 0x38310);
  assert.equal(pausedAt(ram), false);
  assert.equal(pausedAt(new Uint8Array(16)), false);
});

test("the menu Start opens on the running game: read in every frame it shows, picked by a number key and by a tap", {
  skip: have("space_free") || have("hyperspace_cruise"),
}, () => {
  for (const name of ["space_free", "hyperspace_cruise"]) {
    const m = boot(name);
    const menus = new GameMenus(m.rom);
    const session = menuInput.open(m.rom) as MenuSession;
    /** One frame; what work RAM says of the loop must be what the processor is doing. */
    const step = (buttons: number) => {
      frame(m, buttons);
      assert.equal(
        pausedAt(m.ram) && !waitingAt(m.rom, m.ram),
        processorInPause(m),
        name + ": frame ended at " + (m.cpu.pc >>> 0).toString(16),
      );
    };
    const open = () => {
      for (let f = 0; f < 6; f++) step(0x80);
      let shown = 0;
      for (let f = 0; f < 60; f++) {
        step(0);
        if (menus.read(m)?.id === "pause") shown++;
      }
      assert.ok(shown >= 50, name + ": the menu is read while it shows (" + shown + " of 60 frames)");
      return menus.read(m)!;
    };
    const run = () => {
      let frames = 0;
      while (session.busy && frames++ < 600) step(session.pad(m, NONE, null));
      for (let f = 0; f < 60; f++) step(0);
    };
    const start = m.snapshot();
    let menu = open();
    assert.equal(menu.entries.length, 3);
    assert.equal(menu.index, 0);
    assert.equal(menu.cancel, "C");
    assert.equal(menus.flightIdle(m), false);
    // A key past the end says so and presses nothing.
    assert.equal(session.key(m, 4), true);
    assert.deepEqual(session.takeNotes(), ["This menu has 3 entries."]);
    assert.equal(session.busy, false);
    // 1 picks the first row: the game goes on, in flight with nothing open.
    assert.equal(session.key(m, 1), true);
    run();
    assert.equal(menus.read(m), null);
    assert.equal(menus.flightIdle(m), true);
    assert.equal(pausedAt(m.ram) && !waitingAt(m.rom, m.ram), false);
    assert.deepEqual(session.takeNotes(), []);
    // A tap on the third row moves the highlight there and chooses it: the menu is left for what that row opens.
    m.restore(start);
    menu = open();
    const [x, y] = middle(menu.entries[2]);
    assert.equal(session.tap(m, x, y, null), true);
    let reached = false;
    for (let frames = 0; session.busy && frames < 600; frames++) {
      step(session.pad(m, NONE, null));
      if (menus.read(m)?.index === 2) reached = true;
    }
    assert.equal(reached, true, name + ": the highlight went to the third row");
    for (let f = 0; f < 60; f++) step(0);
    assert.equal(menus.read(m), null);
    assert.equal(menus.flightIdle(m), false);
    assert.deepEqual(session.takeNotes(), []);
    // A tap beside the menu is an ordinary click.
    m.restore(start);
    open();
    assert.equal(session.tap(m, 300, 200, null), false);
  }
});

test("on a planet the menu Start opens answers only to Start, so it is not read as a menu", { skip: have("surface_landed") }, () => {
  const m = boot("surface_landed");
  const menus = new GameMenus(m.rom);
  for (let f = 0; f < 6; f++) frame(m, 0x80);
  for (let f = 0; f < 60; f++) {
    frame(m, 0);
    assert.equal(menus.read(m), null);
  }
});
