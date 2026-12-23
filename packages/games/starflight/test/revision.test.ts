// Starflight revision 00: the same program as revision 01 at other addresses
// (addresses.ts). First the table itself, with no game files. Then, with local game files (each
// test skipped without them), every extra on the real revision 00 ROM, by buttons only:
//   - from power-on (title, new game, the captain's name, the starport), on both ROMs with the
//     same buttons, so the two games can be compared byte for byte through the table;
//   - in flight, from one of revision 01's local saved states carried over by the game itself:
//     revision 01 saves it as game 1, and revision 00, switched on with that save memory, loads
//     game 1 from its title menu (the two revisions keep the same save).
// No saved position of revision 00 is needed, nothing is written to disk, and the game's memory
// is never written to.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../../../machine/src/render.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { REV00, REV01, ROM_MOVES, addressesOf, headerRevision, ramAddress, romAddress, romAddressIn01 } from "../addresses.ts";
import { AmountEntries } from "../amounts.ts";
import { watch } from "../companion.ts";
import {
  MAP_REV00,
  MAP_REV01,
  SessionTracker,
  decodeGameState,
  decodeStoryState,
  findStarTable,
  identifyRom,
  mapOf,
} from "../core/index.ts";
import type { HookEvent } from "../core/index.ts";
import { ownObjectives } from "../session.ts";
import { GameMenus, crewListKey } from "../menus.ts";
import { menuInput } from "../menuinput.ts";
import type { MenuSession } from "../menuinput.ts";
import { game, identify } from "../module.ts";
import { Pilot } from "../pilot.ts";
import { COMMANDS, bridgeOf, corridorPlace, inRoom, pilotKnows, planetsOutward } from "../pilot-read.ts";
import { promptsKnown, readPrompt } from "../typist.ts";
import { WideView } from "../wideview.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as rom16 } from "../../shared/bytes.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

// ------------------------------------------------------------------ the table, with no game files

test("revision 01's table is what it was; revision 00's is made from it by the two lists of moves", () => {
  assert.equal(REV01.ram.LOCATION_CLASS, 0xc4a0);
  assert.equal(REV01.rom.FLIGHT_IDLE, 0xb41c);
  // Work RAM: nothing moves below the end of revision 00's goods records, a block moves by $1F8, another by $3E2.
  assert.equal(REV00.ram.FUEL, REV01.ram.FUEL);
  assert.equal(REV00.ram.TRADE_RECORDS, REV01.ram.TRADE_RECORDS);
  assert.equal(REV00.ram.LOCATION_CLASS, 0xc2a8);
  assert.equal(REV00.ram.COORD_X, 0xa5dc);
  assert.equal(REV00.ram.SLOT_BLOCK, 0xba9e);
  assert.equal(REV00.ram.STACK_TOP, 0xfff4);
  assert.equal(MAP_REV00.fields.storyFlag1.addr, 0xffce2a - 0x3e2);
  assert.equal(MAP_REV00.fields.placesMirror.addr, 0xfff000);
  assert.equal(ramAddress("00", 0x9800), -1, "revision 01's extra goods records have no counterpart");
  assert.equal(ramAddress("01", 0x9800), 0x9800);
  // ROM: the frame wait did not move; flight's loop is $6A lower; the text is $19A lower.
  assert.equal(REV00.rom.WAIT_FRAME, 0x329c);
  assert.equal(REV00.rom.FLIGHT_IDLE, 0xb3b2);
  assert.equal(REV00.rom.CORRIDOR, 0x130b4);
  assert.equal(romAddress("00", 0x7419e), 0x74004);
  assert.equal(romAddressIn01("00", 0x74004), 0x7419e);
  assert.equal(romAddress("00", 0x381f8), -1, "inside a stretch revision 01 changed");
  assert.deepEqual(MAP_REV00.stackSignatures[1], { screen: "starport.corridor", chain: [0x6e06, 0x130b4] });
  assert.deepEqual(Object.keys(MAP_REV00.layoutCallers).map(Number), [0x13e60, 0x13f34, 0x13ffa]);
  // The blocks are in order and do not overlap, in either revision.
  for (let i = 1; i < ROM_MOVES.length; i++) {
    assert.ok(ROM_MOVES[i][0] >= ROM_MOVES[i - 1][1], `block ${i} in revision 01`);
    assert.ok(ROM_MOVES[i][0] - ROM_MOVES[i][2] >= ROM_MOVES[i - 1][1] - ROM_MOVES[i - 1][2], `block ${i} in revision 00`);
  }
});

test("the table is chosen by the header's revision; any other cartridge reads as revision 01", () => {
  const rom = (serial: string) => {
    const r = new Uint8Array(0x200);
    for (let i = 0; i < 14; i++) r[0x180 + i] = i < serial.length ? serial.charCodeAt(i) : 0x20;
    return r;
  };
  assert.equal(headerRevision(rom("GM T-50216 -00")), "00");
  assert.equal(addressesOf(rom("GM T-50216 -00")), REV00);
  assert.equal(addressesOf(rom("GM T-50216 -01")), REV01);
  assert.equal(addressesOf(rom("GM 00000000-00")), REV01);
  assert.equal(addressesOf(null), REV01);
  assert.equal(mapOf(rom("GM T-50216 -00")), MAP_REV00);
  assert.equal(mapOf(undefined), MAP_REV01);
});

// ------------------------------------------------------------------ with local game files

const file01 = ownRomFile();
const rom01 = file01 ? file01.subarray(0, 0x100000) : null;
const rom00 = ownRom00();
const DEV = localPath("runtime/dev");
const position = (name: string) => join(DEV, `starflight_${name}.state`);
const both = !rom00 ? "needs a revision 00 ROM in the library" : !rom01 ? "needs a revision 01 ROM in the library" : false;
const have = (...names: string[]) =>
  both || (names.find((n) => !existsSync(position(n))) ? `needs local/runtime/dev/starflight_${names.join(", ")}.state` : false);

const NONE = { buttons: 0, any: false };
type Press = { at: number; hold: number; buttons: string };

function machine(rom: Uint8Array, battery?: Uint8Array, render = false): Genesis {
  return new Genesis(rom, { render: render && drawWide, cartridge: readCartridge(rom, game.cartridge), battery: battery ?? true });
}
function run(m: Genesis, frames: number, presses: Press[] = []): void {
  for (let i = 0; i < frames; i++) {
    let mask = 0;
    for (const p of presses) if (i >= p.at && i < p.at + p.hold) mask |= buttonMask(p.buttons);
    m.setButtons(0, game.mapButtons!(m, mask));
    m.runFrame();
  }
}
/** module.test.ts's script: title, new game, a captain's name of four letters, done, a few steps in the corridor. */
const NEW_GAME: Press[] = [
  { at: 900, hold: 3, buttons: "Start" },
  { at: 963, hold: 3, buttons: "A" },
  ...[1566, 1612, 1658, 1704].map((at) => ({ at, hold: 3, buttons: "A" })),
  ...[1589, 1635, 1681].map((at) => ({ at, hold: 3, buttons: "Right" })),
  { at: 1727, hold: 3, buttons: "B" },
  { at: 2270, hold: 90, buttons: "Right" },
  { at: 2390, hold: 60, buttons: "Left" },
];
const SAVE_1: Press[] = [
  { at: 30, hold: 4, buttons: "Start" },
  { at: 120, hold: 4, buttons: "Down" },
  { at: 160, hold: 4, buttons: "A" },
];
const LOAD_1: Press[] = [
  { at: 900, hold: 3, buttons: "Start" },
  { at: 960, hold: 3, buttons: "Down" },
  { at: 990, hold: 3, buttons: "A" },
];

const corridors = new Map<Uint8Array, MachineState>();
/** A new game's starport corridor, from power-on by buttons. */
function newGame(rom: Uint8Array, render = false): Genesis {
  let state = corridors.get(rom);
  if (!state) {
    const first = machine(rom);
    run(first, 2570, NEW_GAME);
    corridors.set(rom, (state = first.snapshot()));
  }
  const m = machine(rom, undefined, render);
  m.restore(state);
  return m;
}

const saves = new Map<string, Uint8Array>();
const loaded = new Map<string, MachineState>();
/** Revision 01's local saved state, saved as game 1 by revision 01 itself: the save memory. */
function saveOf(name: string): Uint8Array {
  let battery = saves.get(name);
  if (!battery) {
    const m = machine(rom01!);
    m.restore(decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState);
    run(m, 300, SAVE_1);
    assert.deepEqual([m.battery![0x7b0], m.battery![0x7b1]], [0x12, 0x34], `${name}: revision 01 saved game 1`);
    saves.set(name, (battery = m.battery!.slice()));
  }
  return battery;
}
/** That game loaded from the title menu after power-on, on either ROM. */
function carried(rom: Uint8Array, name: string, render = false): Genesis {
  const key = `${headerRevision(rom)}:${name}`;
  let state = loaded.get(key);
  if (!state) {
    const first = machine(rom, saveOf(name));
    run(first, 1500, LOAD_1);
    loaded.set(key, (state = first.snapshot()));
  }
  const m = machine(rom, saveOf(name), render);
  m.restore(state);
  return m;
}
/** Runs the pilot as the player's input path does, until its job ends. */
function drive(m: Genesis, pilot: Pilot, limit: number): number {
  let frames = 0;
  for (; frames < limit; frames++) {
    m.setButtons(0, pilot.pad(m.ram, NONE));
    m.runFrame();
    if (pilot.state !== "working") break;
  }
  return frames;
}
const word = (m: Genesis, a: number) => (m.ram[a] << 8) | m.ram[a + 1];

test("revision 00 is a supported copy, and every feature finds its code in it", {
  skip: rom00 ? false : "needs a revision 00 ROM in the library",
}, () => {
  const rom = rom00!;
  const id = identify(rom);
  assert.deepEqual([id.support, id.version, id.extras], ["supported", "US/Europe, revision 00", undefined]);
  const core = identifyRom(rom);
  assert.deepEqual([core.support, core.revision], ["supported", "REV00"]);
  assert.equal(addressesOf(rom), REV00);
  assert.equal(new GameMenus(rom).known, true, "the menus");
  assert.equal(pilotKnows(rom), true, "the Bridge and Fly here");
  assert.equal(promptsKnown(rom), true, "the name prompts");
  assert.equal(new AmountEntries(rom).known, true, "the amount entry");
  const m = machine(rom, undefined, true);
  const hooks = watch(m, { push: () => {}, holding: false }).hooks;
  assert.ok(hooks.wrap > 0 && hooks.wrapExit > 0 && hooks.layout > 0 && hooks.print > 0, "the three text routines");
  assert.equal(new WideView(m).watchingSprites, true, "the sprite-placing routine");
  const stars = findStarTable(rom)!;
  assert.deepEqual([stars.offset, stars.count], [romAddress("00", 0x7419e), 270]);
  assert.notEqual(ownObjectives(rom), null, "every goal's text is found in this ROM");
});

test("the two ROMs line up as the table says: the same instruction at every code address, the same bytes in every block", {
  skip: both,
}, () => {
  const a = rom01!,
    b = rom00!;
  // Every ROM address of the table: the same instruction word in both, and where it is a return
  // address the same word before it.
  for (const [name, value] of Object.entries(REV01.rom)) {
    const in01 = ([] as number[]).concat(value),
      in00 = ([] as number[]).concat((REV00.rom as Record<string, number | number[]>)[name]);
    in01.forEach((at, i) => {
      assert.equal(rom16(b, in00[i]), rom16(a, at), `${name}: the word at the address`);
      assert.equal(
        rom16(b, in00[i] - 2) === rom16(a, at - 2) || rom16(b, in00[i] - 4) === rom16(a, at - 4),
        true,
        `${name}: the code before it`,
      );
    });
  }
  // The blocks: identical but for the addresses inside instructions (under 2 bytes in 100), and
  // identical outright over their first and last 4 bytes.
  let total = 0,
    same = 0;
  for (const [from, to, by] of ROM_MOVES) {
    for (let at = from; at < to; at++) {
      total++;
      if (a[at] === b[at - by]) same++;
    }
    for (const at of [from, from + 1, from + 2, from + 3, to - 4, to - 3, to - 2, to - 1])
      assert.equal(b[at - by], a[at], `block at $${from.toString(16)}`);
  }
  assert.ok(total > 990_000, `${total} bytes in blocks`);
  assert.ok(same / total > 0.98, `${same} of ${total} identical`);
  // The game's own save table (address, length; 37 ranges): the same lengths in the same order,
  // every address where the RAM moves put it. So a save of one revision is a save of the other.
  const table = (rom: Uint8Array, at: number) => {
    const out: number[][] = [];
    for (; !(rom16(rom, at) === 0xffff && rom16(rom, at + 2) === 0xffff); at += 6) out.push([rom16(rom, at + 2), rom16(rom, at + 4)]);
    return out;
  };
  const t01 = table(a, 0x37e88),
    t00 = table(b, romAddress("00", 0x37e88));
  assert.equal(t01.length, 37);
  assert.deepEqual(
    t00,
    t01.map(([addr, len]) => [ramAddress("00", addr), len]),
  );
});

test("the same buttons from power-on give the same game on both: work RAM agrees through the table, and the readers read the same", {
  skip: both,
}, () => {
  const a = newGame(rom01!),
    b = newGame(rom00!);
  assert.equal(a.ram[REV01.ram.LOCATION_CLASS + 1], 1);
  assert.equal(b.ram[REV00.ram.LOCATION_CLASS + 1], 1);
  assert.equal(game.atTitle!(b), false);
  // Byte for byte through the RAM moves (the stack and the top of memory left out).
  let mapped = 0,
    same = 0,
    sameUnmoved = 0;
  for (let at = 0x200; at < 0xfe00; at++) {
    const in00 = ramAddress("00", at);
    if (in00 < 0) continue;
    mapped++;
    if (a.ram[at] === b.ram[in00]) same++;
    if (a.ram[at] === b.ram[at]) sameUnmoved++;
  }
  assert.ok(mapped > 54_000, `${mapped} bytes have a place in both`);
  assert.ok(mapped - same < 80, `${mapped - same} bytes differ through the table`);
  assert.ok(sameUnmoved < same, "and fewer agree at the same address");
  // What the panels read (ship, crew, money, place, date, the screen named from the stack).
  const s01 = decodeGameState(a.ram, rom01!),
    s00 = decodeGameState(b.ram, rom00!);
  assert.equal(s00.revision, "REV00");
  assert.equal(s00.location.screen, "starport.corridor");
  assert.ok(s00.ship!.captain.length >= 2, "the captain's name the script chose");
  assert.ok(s00.ship!.balance > 0);
  assert.deepEqual({ ...s00, revision: "" }, { ...s01, revision: "" });
  assert.deepEqual(decodeStoryState(b.ram, MAP_REV00), decodeStoryState(a.ram, MAP_REV01));
  // The corridor: the walker's place, and a wider picture (the corridor only).
  assert.equal(corridorPlace(b.ram, REV00), corridorPlace(a.ram, REV01));
  assert.equal(corridorPlace(b.ram, REV01), null, "revision 01's addresses find no corridor in revision 00");
  const wide = newGame(rom00!, true);
  const view = new WideView(wide);
  view.viewWidth = 640;
  view.viewHeight = 360;
  view.beforeFrame();
  wide.runFrame();
  assert.equal(view.scene, "corridor");
  assert.deepEqual([wide.renderer!.outWidth, wide.renderer!.outHeight], [640, SCREEN_HEIGHT]);
});

test("revision 00: the title listens for its button, and the keyboard types the captain's name", {
  skip: rom00 ? false : "needs a revision 00 ROM in the library",
}, () => {
  const m = machine(rom00!);
  let ready = -1;
  for (let f = 0; f < 1500; f++) {
    const mask = f >= 900 && f < 903 ? buttonMask("Start") : f >= 963 && f < 966 ? buttonMask("A") : 0;
    m.setButtons(0, game.mapButtons!(m, mask));
    const before = m.counts.get("pad: data port 1 read") ?? 0;
    m.runFrame();
    if (ready < 0 && game.titleReady!(m, (m.counts.get("pad: data port 1 read") ?? 0) - before)) ready = f;
  }
  assert.ok(ready > 400 && ready < 900, `the title listened from frame ${ready}`);
  for (let f = 0; f < 300 && !readPrompt(m.ram, REV00); f++) m.runFrame();
  const session = menuInput.open(m.rom) as MenuSession;
  const prompt = session.typingPrompt(m)!;
  assert.deepEqual([prompt.kind, prompt.label], ["name", "Captain's name"]);
  assert.deepEqual(session.typeText(m, "Zoe"), { dropped: "" });
  for (let f = 0; f < 2400 && (session.busy || f < 30); f++) {
    m.setButtons(0, session.pad(m, NONE, null));
    m.runFrame();
  }
  assert.equal(readPrompt(m.ram, REV00), null, `the prompt closed (${session.takeNotes().join(" | ")})`);
  const name = ramAddress("00", 0xc498);
  // (The game itself puts a mark after a name shorter than four letters, in revision 01 too.)
  assert.equal(String.fromCharCode(...m.ram.slice(name, name + 3)), "ZOE");
  assert.equal(String.fromCharCode(...m.ram.slice(REV00.ram.NAME_BUFFER, REV00.ram.NAME_BUFFER + 8)), "ZOE     ");
});

/** Into a starport room from a new game's corridor by the pilot's door walk and Up, then number keys in its menus. */
function room(
  door: string,
  keys: number[],
): { m: Genesis; menus: GameMenus; session: MenuSession; events: { kind: string; caller: number }[] } {
  const m = newGame(rom00!);
  const events: { kind: string; caller: number }[] = [];
  watch(m, { push: (kind, fields) => void events.push({ kind, caller: parseInt(fields.caller ?? "0", 16) }), holding: false });
  const menus = new GameMenus(m.rom);
  const frame = (buttons: number) => {
    m.setButtons(0, buttons);
    m.runFrame();
  };
  const pilot = new Pilot(pilotKnows(m.rom), REV00);
  assert.equal(pilot.view(m.ram).corridor, true);
  pilot.ask({ on: "pilot", do: "door", id: door, fast: true });
  let wasFast = false;
  for (let f = 0; f < 1500 && (f === 0 || pilot.state === "working"); f++) {
    frame(pilot.pad(m.ram, NONE));
    wasFast ||= pilot.fast();
  }
  assert.equal(pilot.state, "done", pilot.text); // the walk goes in with Up by itself
  assert.ok(wasFast && !pilot.fast(), `${door}: fast on the way, the player's speed in the room`);
  assert.ok(inRoom(m.ram, REV00), door);
  for (let f = 0; f < 600 && !menus.read(m); f++) frame(0);
  const session = menuInput.open(m.rom) as MenuSession;
  assert.equal(menus.read(m)?.id, "starport.buttons", door);
  for (const k of keys) {
    assert.equal(session.key(m, k), true, `${door}: key ${k}`);
    play(m, session);
    for (let f = 0; f < 300 && !menus.read(m) && !session.typingPrompt(m); f++) frame(0);
  }
  return { m, menus, session, events };
}
function play(m: Genesis, session: MenuSession, limit = 2400, settle = 30): void {
  for (let f = 0; session.busy && f < limit; f++) {
    const state = session.amountTypist.status().state;
    if (!session.driver.busy && !session.nameTypist.busy && (state === "there" || state === "over" || state === "cannot") && f > 3) break;
    m.setButtons(0, session.pad(m, NONE, null));
    m.runFrame();
  }
  for (let i = 0; i < settle; i++) {
    m.setButtons(0, session.pad(m, NONE, null));
    m.runFrame();
  }
}

test("revision 00, the starport: doors by a tap, the rooms' menus, typed names for a crew member and the ship, a typed amount bought", {
  skip: rom00 ? false : "needs a revision 00 ROM in the library",
}, () => {
  // Personnel: the fourth button asks for a new crew member's name.
  const crew = room("personnel", [4]);
  assert.equal(crew.session.typingPrompt(crew.m)?.label, "Crew member's name");
  assert.deepEqual(crew.session.typeText(crew.m, "Anna"), { dropped: "" });
  play(crew.m, crew.session);
  assert.equal(readPrompt(crew.m.ram, REV00), null, crew.session.takeNotes().join(" | "));
  // The room's fixed layout was reported with a caller the tracker names (revision 00's address).
  assert.ok(
    crew.events.some((e) => e.kind === "layout" && MAP_REV00.layoutCallers[e.caller] === "starport.personnel"),
    "the Personnel layout",
  );
  assert.equal(decodeGameState(crew.m.ram, rom00!).location.screen, "starport.room");
  // Ship Configuration: the fourth button asks for the ship's name.
  const ship = room("shipyard", [4]);
  assert.equal(ship.session.typingPrompt(ship.m)?.label, "Ship's name");
  ship.session.typeText(ship.m, "Nova");
  play(ship.m, ship.session);
  assert.equal(readPrompt(ship.m.ram, REV00), null, ship.session.takeNotes().join(" | "));
  assert.equal(decodeGameState(ship.m.ram, rom00!).ship!.name, "NOVA");
  assert.ok(ship.events.some((e) => e.kind === "layout" && MAP_REV00.layoutCallers[e.caller] === "starport.shipConstruction"));
  // The Trade Depot: Buy, the first row, 12.5 typed and taken; the row then allows that much less.
  const { m, menus, session, events } = room("trade", [1]);
  assert.ok(events.some((e) => e.kind === "layout" && MAP_REV00.layoutCallers[e.caller] === "starport.tradeDepot"));
  assert.equal(menus.read(m)?.id, "starport.buy");
  assert.equal(session.key(m, 1), true);
  play(m, session);
  const entry = session.amountEntry(m)!;
  assert.ok(entry, "the first row's amount entry");
  assert.deepEqual([entry.id, entry.amount], ["amount.buy", entry.max]);
  assert.equal(session.typingPrompt(m)?.kind, "amount");
  const most = entry.max;
  assert.ok(most > 125);
  for (const key of ["1", "2", ".", "5"]) assert.equal(session.typed(m, key), true);
  play(m, session);
  assert.equal(session.amountEntry(m)!.amount, 125);
  assert.equal(session.typed(m, "Enter"), true);
  play(m, session);
  assert.equal(session.amountEntry(m), null);
  assert.equal(menus.read(m)?.id, "starport.buy");
  assert.equal(session.key(m, 1), true);
  play(m, session);
  assert.equal(session.amountEntry(m)!.max, most - 125);
});

test("revision 00, the journal: a notice in Operations is reported line by line, named a notice by its caller, and the screen is named", {
  skip: rom00 ? false : "needs a revision 00 ROM in the library",
}, () => {
  const m = newGame(rom00!);
  const tracker = new SessionTracker(rom00!);
  const lines: { source: string; id: string }[] = [];
  const w = watch(m, {
    push: (kind, fields, data) => {
      if (kind !== "wrap") return;
      for (const e of tracker.onHook({ kind, frame: m.frame, fields, data: Uint8Array.from(data ?? []) } as HookEvent))
        if (e.type === "text_line") lines.push({ source: e.source, id: e.id });
    },
    holding: false,
  });
  const frame = (buttons: number) => {
    m.setButtons(0, buttons);
    m.runFrame();
    w.afterFrame!();
  };
  const pilot = new Pilot(true, REV00);
  pilot.ask({ on: "pilot", do: "door", id: "operations", fast: true });
  for (let f = 0; f < 1500 && (f === 0 || pilot.state === "working"); f++) frame(pilot.pad(m.ram, NONE));
  assert.equal(pilot.text, "In Operations.");
  assert.equal(pilot.fast(), false);
  for (let f = 0; f < 600; f++) frame(0);
  // A three times: past the room's opening picture, into the list of notices, the first notice opened.
  for (let press = 0; press < 3; press++) {
    for (let f = 0; f < 4; f++) frame(buttonMask("A"));
    for (let f = 0; f < 200; f++) frame(0);
  }
  assert.ok(lines.length >= 5, `${lines.length} lines of text`);
  assert.ok(lines.every((l) => l.source === "notice" && /^rom:0[0-9a-f]{5}$/.test(l.id)));
  assert.equal(tracker.onSnapshot(m.frame, m.ram).state.location.screen, "starport.operations");
});

test("revision 00 loads revision 01's save: the panels' readers read what revision 01 reads, and a save is seen as a save", {
  skip: have("space_free", "hyperspace_cruise"),
}, () => {
  for (const name of ["space_free", "hyperspace_cruise"]) {
    const a = carried(rom01!, name),
      b = carried(rom00!, name);
    const s01 = decodeGameState(a.ram, rom01!),
      s00 = decodeGameState(b.ram, rom00!);
    assert.equal(s00.location.class, name === "space_free" ? "system" : "hyperspace");
    assert.equal(s00.location.screen, "flight");
    assert.ok(s00.crew.length >= 5 && s00.ship!.fuel > 0 && s00.stardate, name);
    assert.deepEqual({ ...s00, revision: "" }, { ...s01, revision: "" }, name);
    const story = decodeStoryState(b.ram, MAP_REV00);
    assert.equal(typeof story, "object", `${name}: the story state is readable`);
    assert.deepEqual(story, decodeStoryState(a.ram, MAP_REV01), name);
    assert.deepEqual(planetsOutward(b.ram, REV00), planetsOutward(a.ram, REV01), name);
  }
  // The save-slot watcher: revision 00's own save as game 2 is reported (the block it packs is at its own place).
  const m = carried(rom00!, "space_free");
  const seen: string[] = [];
  const w = watch(m, { push: (kind, fields) => void (kind === "save_slot" && seen.push(`${fields.op} ${fields.slot}`)), holding: false });
  const presses: Press[] = [
    { at: 30, hold: 4, buttons: "Start" },
    { at: 120, hold: 4, buttons: "Down" },
    { at: 150, hold: 4, buttons: "Down" },
    { at: 190, hold: 4, buttons: "A" },
  ];
  for (let i = 0; i < 320; i++) {
    let mask = 0;
    for (const p of presses) if (i >= p.at && i < p.at + p.hold) mask |= buttonMask(p.buttons);
    m.setButtons(0, mask);
    m.runFrame();
    w.afterFrame!();
  }
  assert.deepEqual(seen, ["saved 1"]);
});

test("revision 00 in flight: a wider picture with the console's own in its middle, the menus read, every Bridge command chosen", {
  skip: have("space_free", "hyperspace_cruise"),
}, () => {
  for (const name of ["space_free", "hyperspace_cruise"]) {
    const plain = carried(rom00!, name, true),
      wide = carried(rom00!, name, true);
    const view = new WideView(wide);
    view.viewWidth = 640;
    view.viewHeight = 360;
    view.panelsAtEdges = false;
    for (let f = 0; f < 90; f++) {
      const mask = f >= 30 && f < 60 ? buttonMask("Right") : 0;
      view.beforeFrame();
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      const r = wideRenderer(wide)!;
      assert.equal(view.scene, "flight", name);
      assert.deepEqual([r.outWidth, r.outHeight], [640, 360]);
      if (f % 15 !== 14) continue;
      let differ = 0;
      for (let y = 0; y < SCREEN_HEIGHT; y++)
        for (let x = 0; x < SCREEN_WIDTH; x++)
          if (plain.renderer!.pixels[y * SCREEN_WIDTH + x] !== r.pixels[(r.top + y) * r.outWidth + r.left + x]) differ++;
      assert.equal(differ, 0, `${name}, frame ${f}: pixels differing in the middle`);
    }
    assert.deepEqual(wide.ram, plain.ram, `${name}: the bigger picture did not disturb the game`);
  }
  // The menu Start opens, read by its loop's addresses; then C leaves it.
  const m = carried(rom00!, "space_free");
  const menus = new GameMenus(m.rom);
  assert.equal(menus.flightIdle(m), true);
  run(m, 100, [{ at: 10, hold: 4, buttons: "Start" }]);
  assert.deepEqual([menus.read(m)?.id, menus.read(m)?.entries.length], ["pause", 3]);
  // A number key calls a station from flight (the crew list's key is revision 00's).
  const k = carried(rom00!, "space_free");
  const session = menuInput.open(k.rom) as MenuSession;
  assert.equal(session.key(k, 2), true);
  play(k, session);
  assert.deepEqual(bridgeOf(k.ram, REV00), { where: "station", station: 1, row: 0 });
  assert.equal(crewListKey(REV00), "flight.list:c886:4");
  // Every command offered in flight is chosen on the game's own menu.
  for (const c of COMMANDS.filter((x) => x.needs === "flight")) {
    const g = carried(rom00!, "space_free");
    assert.deepEqual(bridgeOf(g.ram, REV00), { where: "flight" });
    assert.equal(bridgeOf(g.ram, REV01).where, "other", "revision 01's addresses read nothing here");
    const pilot = new Pilot(true, REV00);
    pilot.ask({ on: "pilot", do: "command", id: c.id });
    drive(g, pilot, 600);
    assert.equal(pilot.state, "done", `${c.id}: ${pilot.text}`);
    if (bridgeOf(g.ram, REV00).where !== "flight") assert.equal(word(g, 0x9398), c.row, c.id);
  }
});

test("revision 00, the pilot: into orbit round every planet, out of the system, and Fly here across hyperspace from four starts", {
  skip: have("space_free", "insystem_free_flight", "hyperspace_cruise"),
}, () => {
  const m = carried(rom00!, "space_free");
  const start = m.snapshot();
  const planets = planetsOutward(m.ram, REV00);
  assert.equal(planets.length, 5);
  for (const p of planets) {
    m.restore(start);
    const pilot = new Pilot(true, REV00);
    pilot.ask({ on: "pilot", do: "planet", index: p.index });
    drive(m, pilot, 6000);
    assert.equal(pilot.text, `In orbit round planet ${p.number}.`);
    assert.equal(m.ram[REV00.ram.IN_ORBIT], 1);
  }
  m.restore(start);
  const out = new Pilot(true, REV00);
  out.ask({ on: "pilot", do: "leave" });
  drive(m, out, 8000);
  assert.equal(out.state, "done", out.text);
  assert.equal(m.ram[REV00.ram.LOCATION_CLASS + 1], 3);
  // Fly here: from inside a system (two starts, three stars each) and in hyperspace.
  const failed: string[] = [];
  for (const name of ["space_free", "insystem_free_flight"]) {
    for (const [dx, dy] of [
      [6, 6],
      [-8, 2],
      [2, -8],
    ]) {
      const g = carried(rom00!, name);
      const target = { x: word(g, REV00.ram.SYSTEM_X) + dx, y: word(g, REV00.ram.SYSTEM_Y) + dy };
      const pilot = new Pilot(true, REV00);
      pilot.ask({ on: "pilot", do: "fly", ...target });
      drive(g, pilot, 9000);
      for (let f = 0; f < 120; f++) g.runFrame();
      const at = { x: word(g, REV00.ram.COORD_X), y: word(g, REV00.ram.COORD_Y) };
      if (
        pilot.state !== "done" ||
        !/^Arrived at /.test(pilot.text) ||
        at.x !== target.x ||
        at.y !== target.y ||
        g.ram[REV00.ram.LOCATION_CLASS + 1] !== 3
      )
        failed.push(`${name} ${dx},${dy}: ${pilot.text}`);
    }
  }
  assert.deepEqual(failed, []);
  const h = carried(rom00!, "hyperspace_cruise");
  const target = { x: word(h, REV00.ram.COORD_X) + 5, y: word(h, REV00.ram.COORD_Y) - 4 };
  const cruise = h.snapshot();
  const pilot = new Pilot(true, REV00);
  pilot.ask({ on: "pilot", do: "fly", ...target });
  drive(h, pilot, 3000);
  assert.equal(pilot.state, "done", pilot.text);
  for (let f = 0; f < 120; f++) h.runFrame();
  assert.deepEqual({ x: word(h, REV00.ram.COORD_X), y: word(h, REV00.ram.COORD_Y) }, target);
  // To the nearest star at least 4 away: at rest where the game's own flag says A enters.
  h.restore(cruise);
  const from = { x: word(h, REV00.ram.COORD_X), y: word(h, REV00.ram.COORD_Y) };
  const span = (s: { x: number; y: number }) => Math.max(Math.abs(s.x - from.x), Math.abs(s.y - from.y));
  const star = findStarTable(rom00!)!
    .stars.filter((s) => span(s) >= 4)
    .sort((a, b) => span(a) - span(b))[0];
  const toStar = new Pilot(true, REV00);
  toStar.ask({ on: "pilot", do: "fly", x: star.x, y: star.y, star: true });
  drive(h, toStar, 3000);
  assert.match(toStar.text, /press A to enter/);
  for (let f = 0; f < 120; f++) h.runFrame();
  assert.equal(word(h, REV00.ram.STAR_HERE), 1);
});

test("revision 00, orbit and the surface: Land from orbit, then the terrain routine agrees with the game's own picture while driving", {
  skip: have("orbit_planet_c"),
}, () => {
  const plain = carried(rom00!, "orbit_planet_c", true),
    wide = carried(rom00!, "orbit_planet_c", true);
  const view = new WideView(wide);
  view.viewWidth = 640;
  view.viewHeight = 416;
  view.panelsAtEdges = false;
  const pilots = [new Pilot(true, REV00), new Pilot(true, REV00)];
  const both = (pad: () => number[]) => {
    const p = pad();
    view.beforeFrame();
    plain.setButtons(0, p[0]);
    wide.setButtons(0, p[1]);
    plain.runFrame();
    wide.runFrame();
  };
  const fly = (limit: number) => {
    for (let f = 0; f < limit && pilots.some((p) => p.state === "working" || f === 0); f++)
      both(() => [pilots[0].pad(plain.ram, NONE), pilots[1].pad(wide.ram, NONE)]);
  };
  // Into orbit round the planet the ship is beside (a save does not keep the orbit), then Land.
  const at = { x: word(wide, REV00.ram.COORD_X), y: word(wide, REV00.ram.COORD_Y) };
  const near = planetsOutward(wide.ram, REV00)
    .slice()
    .sort((p, q) => Math.hypot(p.x - at.x, p.y - at.y) - Math.hypot(q.x - at.x, q.y - at.y))[0];
  for (const p of pilots) p.ask({ on: "pilot", do: "planet", index: near.index });
  fly(3000);
  assert.equal(pilots[1].text, `In orbit round planet ${near.number}.`);
  assert.equal(view.scene, "flight");
  assert.equal(decodeGameState(wide.ram, rom00!).location.inOrbit, true);
  assert.equal(pilots[1].view(wide.ram).commands.find((c) => c.id === "land")!.off, "");
  for (const p of pilots) p.ask({ on: "pilot", do: "command", id: "land" });
  fly(900);
  assert.equal(pilots[1].state, "done", pilots[1].text);
  // A takes the landing site; the ship lands; C then A leaves the ship in the terrain vehicle.
  const steps: [string, number][] = [
    ["", 120],
    ["A", 4],
    ["", 1100],
    ["C", 4],
    ["", 120],
    ["A", 4],
    ["", 200],
  ];
  for (const [button, frames] of steps)
    for (let f = 0; f < frames; f++) both(() => [button ? buttonMask(button) : 0, button ? buttonMask(button) : 0]);
  assert.equal(wide.ram[REV00.ram.LOCATION_CLASS + 1], 4, "on the surface");
  assert.equal(decodeGameState(wide.ram, rom00!).location.class, "surface");
  assert.ok(new Pilot(true, REV00).view(wide.ram).commands.every((c) => c.off === "the ship is on a planet"));
  const vw = (a: number) => (wide.vdp.vram[a & 0xffff] << 8) | wide.vdp.vram[(a + 1) & 0xffff];
  const plan = ["Up", "Up,Right", "Right", "Down"];
  let cells = 0,
    moved = 0;
  const from = [word(wide, REV00.ram.FINE_X), word(wide, REV00.ram.FINE_Y)];
  for (let f = 0; f < 160; f++) {
    const mask = buttonMask(plan[Math.floor(f / 40)]);
    both(() => [mask, mask]);
    const r = wideRenderer(wide)!;
    assert.ok(r.terrain, "terrain source is on while on the surface");
    assert.equal(view.scene, "surface");
    assert.deepEqual([r.outWidth, r.outHeight], [640, 416]);
    const reg = wide.vdp.reg;
    const nameA = (reg[2] & 0x38) << 10;
    const tableW = [32, 64, 32, 128][reg[16] & 3];
    const tableH = [32, 64, 32, 128][(reg[16] >> 4) & 3];
    const hs = vw((reg[13] & 0x3f) << 10) & 0x3ff;
    const vs = wide.vdp.vsram[0] & 0x3ff;
    const lagX = (((r.terrainScrollX - hs + 256) & 511) - 256) | 0;
    const lagY = (((vs - r.terrainScrollY + 256) & 511) - 256) | 0;
    for (let sy = 8; sy + 16 <= SCREEN_HEIGHT; sy += 8) {
      for (let sx = 8; sx + 16 <= SCREEN_WIDTH; sx += 8) {
        const wx = r.terrainWorldX + sx + lagX,
          wy = r.terrainWorldY + sy + lagY;
        const px = (sx - hs) & (tableW * 8 - 1),
          py = (sy + vs) & (tableH * 8 - 1);
        const entry = vw(nameA + (((py >> 3) * tableW + (px >> 3)) << 1));
        assert.equal(view.terrain.tile(wx >> 3, wy >> 3), entry, `frame ${f}: cell at screen (${sx}, ${sy})`);
        cells++;
      }
    }
    if (f % 20 === 19) {
      let differ = 0;
      for (let y = 0; y < SCREEN_HEIGHT; y++)
        for (let x = 0; x < SCREEN_WIDTH; x++)
          if (plain.renderer!.pixels[y * SCREEN_WIDTH + x] !== r.pixels[(r.top + y) * r.outWidth + r.left + x]) differ++;
      assert.equal(differ, 0, `frame ${f}: pixels differing in the middle`);
    }
  }
  if (word(wide, REV00.ram.FINE_X) !== from[0] || word(wide, REV00.ram.FINE_Y) !== from[1]) moved = 1;
  assert.ok(cells > 100000);
  assert.equal(moved, 1, "the vehicle drove, so the ground asked for was new ground");
  assert.ok(view.terrain.calls > 1000, `${view.terrain.calls} calls of the game's routine on the second machine`);
  assert.deepEqual(wide.ram, plain.ram, "the bigger picture did not disturb the game");
});
