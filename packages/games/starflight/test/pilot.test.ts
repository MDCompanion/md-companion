// The touch bridge and "Fly here" (pilot.ts). With invented memory: where the bridge is, the way
// round a list, the directions, what a panel may ask. With local game files (skipped without
// them): the pilot's presses on the running game from the flight and orbit positions, by buttons
// only, as the player's input path gives them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { newUi } from "../companion/html.ts";
import { bridgeHtml } from "../companion/html/bridge.ts";
import { pickHtml } from "../companion/html/leads.ts";
import { decodeGameState } from "../core/index.ts";
import { game } from "../module.ts";
import { Pilot, isPilotAction } from "../pilot.ts";
import {
  THRUST,
  WELL,
  courseRound,
  directionTo,
  escapeBand,
  offCourse,
  pullOf,
  roomToPush,
  stepToward,
  turnToward,
} from "../pilot-course.ts";
import {
  BTN,
  COMMANDS,
  DOORS,
  bridgeOf,
  commandRefusal,
  corridorPlace,
  doorRefusal,
  flyRefusal,
  inRoom,
  localRefusal,
  pilotKnows,
  planetsOutward,
} from "../pilot-read.ts";
import type { SessionView } from "../session.ts";
import { ownRomFile } from "./ownfiles.ts";
import { REV01 } from "../addresses.ts";
import { findStarTable } from "../core/rom/stars.ts";
import { localPath } from "../../shared/localdata.ts";

const put16 = (ram: Uint8Array, a: number, v: number) => {
  ram[a] = v >> 8;
  ram[a + 1] = v & 0xff;
};
const put32 = (ram: Uint8Array, a: number, v: number) => {
  put16(ram, a, v >>> 16);
  put16(ram, a + 2, v & 0xffff);
};
/** Invented work RAM: in flight in a star system with nothing open. */
function flight(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[0xc4a1] = 2;
  put32(ram, 0xfff4, 0xb41c);
  put16(ram, 0x9572, 200);
  return ram;
}
function crewList(row: number): Uint8Array {
  const ram = flight();
  put32(ram, 0xfff4, 0xb4ac);
  put32(ram, 0xffe8, 0xc8ca);
  put32(ram, 0xffe4, 0x2664);
  ram[0xc4b2] = 1;
  put16(ram, 0x9392, row * 8);
  put16(ram, 0x9396, 32);
  put32(ram, 0x93b2, 0xc8f0);
  return ram;
}

test("the bridge is read only where it is surely known", () => {
  assert.deepEqual(bridgeOf(flight()), { where: "flight" });
  assert.deepEqual(bridgeOf(crewList(3)), { where: "crew", row: 3 });
  const nav = crewList(2);
  put32(nav, 0xffe8, 0xc8da);
  put32(nav, 0xffe4, 0xc938);
  put32(nav, 0xffe0, 0xc9b4);
  put32(nav, 0xffdc, 0x2664);
  put32(nav, 0x93b2, 0xcb10);
  put16(nav, 0x9396, 24);
  assert.deepEqual(bridgeOf(nav), { where: "station", station: 1, row: 2 });
  put16(nav, 0x9396, 32); // a list of another length is not the one measured
  assert.equal(bridgeOf(nav).where, "other");
  const message = flight();
  put32(message, 0xfff4, 0xb58e);
  assert.deepEqual(bridgeOf(message), { where: "other", why: "the game is showing a message" });
  const surface = flight();
  surface[0xc4a1] = 4;
  assert.deepEqual(bridgeOf(surface), { where: "other", why: "the ship is on a planet" });
  assert.equal(flyRefusal(surface), "the ship is on a planet");
  assert.equal(flyRefusal(flight()), "");
});

test("commands that need an orbit are refused without one", () => {
  const scan = COMMANDS.find((c) => c.id === "scan")!,
    map = COMMANDS.find((c) => c.id === "starmap")!;
  const ram = flight();
  assert.equal(commandRefusal(ram, map), "");
  assert.equal(commandRefusal(ram, scan), "only in orbit round a planet");
  ram[0xadd2] = 1;
  assert.equal(commandRefusal(ram, scan), "");
  const pilot = new Pilot(true);
  assert.equal(pilot.view(flight()).commands.find((c) => c.id === "land")!.off, "only in orbit round a planet");
  assert.equal(new Pilot(false).view(flight()).commands[0].off, "not for this copy of the game");
});

test("in hyperspace Up is pressed only while some axis can take its whole push under the cap", () => {
  // North: the push is 4 a frame and the cap 128 (the game's tables at $00BC8A and $007FE6).
  assert.equal(roomToPush(0, 0, -124, 128), true);
  assert.equal(roomToPush(0, 0, -125, 128), false);
  // North-east: 2 east (cap 90) and 3 north (-45 / 16 rounds down; cap -90).
  assert.equal(roomToPush(2, 88, -90, 128), true);
  assert.equal(roomToPush(2, 89, -87, 128), true);
  assert.equal(roomToPush(2, 89, -88, 128), false);
  // Sliding the other way: always room.
  assert.equal(roomToPush(4, -100, 0, 128), true);
});

test("the way round a list, the sixteen directions and the turn", () => {
  assert.equal(stepToward(0, 0, 5), 0);
  assert.equal(stepToward(0, 1, 5), BTN.Down);
  assert.equal(stepToward(0, 4, 5), BTN.Up); // round the end
  assert.equal(stepToward(1, 0, 2), BTN.Down);
  assert.equal(directionTo(0, 5), 0);
  assert.equal(directionTo(5, 0), 4);
  assert.equal(directionTo(0, -5), 8);
  assert.equal(directionTo(-5, 0), 12);
  assert.equal(directionTo(7, 5), 2);
  assert.ok(offCourse(7, 5, 2) < 0.5);
  assert.equal(offCourse(0, 5, 15), 1);
  assert.equal(turnToward(36, 4), 0);
  assert.equal(turnToward(36, 5), BTN.Right);
  assert.equal(turnToward(36, 3), BTN.Left);
  assert.equal(turnToward(120, 0), BTN.Right); // over the top
});

test("only what a panel may ask is taken, and a ROM we do not know gets no pilot", () => {
  assert.ok(isPilotAction({ on: "pilot", do: "command", id: "scan" }));
  assert.ok(isPilotAction({ on: "pilot", do: "fly", x: 125, y: 100 }));
  assert.ok(isPilotAction({ on: "pilot", do: "stop" }));
  assert.ok(!isPilotAction({ on: "pilot", do: "command", id: "distress" }));
  assert.ok(!isPilotAction({ on: "pilot", do: "fly", x: 1.5, y: 3 }));
  assert.ok(!isPilotAction({ on: "plan", body: {} }));
  assert.equal(pilotKnows(new Uint8Array(0x80000)), false);
  const pilot = new Pilot(false);
  pilot.ask({ on: "pilot", do: "command", id: "starmap" });
  assert.equal(pilot.pad(flight(), { buttons: 0, any: false }), 0);
});

test("a command is refused with one line, and the player's own press ends a job with nothing more pressed", () => {
  const pilot = new Pilot(true);
  pilot.ask({ on: "pilot", do: "command", id: "scan" });
  assert.equal(pilot.pad(flight(), { buttons: 0, any: false }), 0);
  assert.equal(pilot.state, "stopped");
  assert.equal(pilot.text, "Scan: only in orbit round a planet.");
  pilot.ask({ on: "pilot", do: "command", id: "starmap" });
  assert.equal(pilot.pad(flight(), { buttons: BTN.A, any: true }), 0); // the tap that asked is let go first
  assert.equal(pilot.pad(flight(), { buttons: 0, any: false }), BTN.C);
  assert.equal(pilot.pad(flight(), { buttons: BTN.Left, any: true }), 0);
  assert.equal(pilot.text, "Stopped: you pressed a button or a key.");
  assert.equal(pilot.pad(flight(), { buttons: 0, any: false }), 0);
});

test("the panels offer the bridge and Fly here only with a pilot", () => {
  const ui = newUi();
  const base = {
    status: {},
    state: null,
    campaign: { leads: [], visits: [], plan: null, objectives: [] },
    stars: [],
  } as unknown as SessionView;
  assert.match(bridgeHtml(base, ui), /beside the game/);
  const view = new Pilot(true).view(flight());
  const html = bridgeHtml({ ...base, pilot: view }, ui);
  assert.match(html, /data-station="0"[^>]*class="on"/);
  assert.match(html, /data-cmd="scan" disabled/);
  assert.match(html, /Not now: only in orbit round a planet\./);
  ui.station = 1;
  assert.match(bridgeHtml({ ...base, pilot: view }, ui), /data-cmd="starmap">Starmap/);
  ui.picked = { x: 132, y: 105, star: true, lead: null };
  assert.doesNotMatch(pickHtml(base, ui), /Fly here/);
  assert.match(pickHtml({ ...base, pilot: view }, ui), /data-pk="fly">Fly here/);
});

/** Invented work RAM: the crew in the starport corridor at a place on screen, the corridor scrolled by `scroll`. */
function corridor(x: number, scroll = 0): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[0xc4a1] = 1;
  put32(ram, 0xfff4, 0x6e44);
  put32(ram, 0xfff0, 0x13130);
  put16(ram, 0x85b8, x);
  put16(ram, 0x93ba, scroll & 0xffff);
  return ram;
}
/** Invented work RAM: in flight in a system whose table holds a star and three planets. */
function system(): Uint8Array {
  const ram = flight();
  const objects = [
    [114, 78],
    [53, 29],
    [162, 122],
    [114, 50],
  ];
  put16(ram, 0xaae6, objects.length);
  objects.forEach(([x, y], i) => {
    put16(ram, 0xa7e4 + 38 * i, x);
    put16(ram, 0xa7e6 + 38 * i, y);
  });
  return ram;
}

test("the corridor place is the walker's place less the corridor's scroll, and only in the corridor", () => {
  assert.equal(corridorPlace(corridor(228)), 228);
  assert.equal(corridorPlace(corridor(328, -19)), 347);
  const room = corridor(228);
  put32(room, 0xfff0, 0x13154); // in a room
  assert.equal(corridorPlace(room), null);
  assert.equal(doorRefusal(room), "only in the starport's corridor");
  assert.equal(doorRefusal(flight()), "only in the starport");
  assert.equal(new Set(DOORS.map((d) => d.x)).size, 5);
  // A walk: Right until the door's place, a moment still there, Up until the corridor is left,
  // then done when the room is on show; fast only while it is under way and asked to be.
  const pilot = new Pilot(true);
  const free = { buttons: 0, any: false };
  pilot.ask({ on: "pilot", do: "door", id: "personnel", fast: true });
  assert.equal(pilot.fast(), false, "not before the walk begins");
  assert.equal(pilot.pad(corridor(270), free), BTN.Right);
  assert.equal(pilot.fast(), true);
  assert.equal(pilot.view(corridor(270)).going, "personnel");
  assert.equal(pilot.pad(corridor(280), free), BTN.Left);
  for (let i = 0; i < 9; i++) assert.equal(pilot.pad(corridor(276), free), 0);
  assert.equal(pilot.pad(corridor(276), free), BTN.Up);
  assert.equal(pilot.pad(corridor(276), free), BTN.Up);
  const leaving = corridor(276);
  put32(leaving, 0xfff0, 0x12345); // the corridor's loop has returned; no room yet
  assert.equal(pilot.pad(leaving, free), 0);
  assert.equal(pilot.state, "working");
  assert.equal(pilot.pad(room, free), 0);
  assert.equal(pilot.state, "done");
  assert.equal(pilot.text, "In Personnel.");
  assert.equal(pilot.fast(), false, "back to the player's speed in the room");
  assert.ok(inRoom(room) && !inRoom(corridor(276)));
  // The player's own press stops it, and the speed with it.
  pilot.ask({ on: "pilot", do: "door", id: "dock", fast: true });
  assert.equal(pilot.pad(corridor(276), free), BTN.Right);
  assert.equal(pilot.fast(), true);
  assert.equal(pilot.pad(corridor(277), { buttons: 0, any: true }), 0);
  assert.equal(pilot.state, "stopped");
  assert.equal(pilot.fast(), false);
  // Not asked to be fast: never fast.
  pilot.ask({ on: "pilot", do: "door", id: "dock" });
  assert.equal(pilot.pad(corridor(276), free), BTN.Right);
  assert.equal(pilot.fast(), false);
  pilot.ask({ on: "pilot", do: "stop" });
  // A crew that does not move ends the walk after a second, and one that never arrives after WALK_FRAMES: fast ends with them.
  pilot.ask({ on: "pilot", do: "door", id: "dock", fast: true });
  let f = 0;
  for (; f < 200 && (pilot.state === "working" || f === 0); f++) pilot.pad(corridor(276), free);
  assert.equal(pilot.text, "Stopped: the crew does not move.");
  assert.ok(f < 70 && !pilot.fast());
  pilot.ask({ on: "pilot", do: "door", id: "dock", fast: true });
  for (f = 0; f < 3000 && (pilot.state === "working" || f === 0); f++) pilot.pad(corridor(276 + (f & 1)), free);
  assert.equal(pilot.text, "Stopped: the crew did not reach Docking Bay.");
  assert.ok(!pilot.fast());
  // A door that does not open: Up is given up after PRESS_TIMEOUT frames.
  pilot.ask({ on: "pilot", do: "door", id: "personnel", fast: true });
  for (f = 0; f < 300 && (pilot.state === "working" || f === 0); f++) pilot.pad(corridor(276), free);
  assert.equal(pilot.text, "Stopped: the door of Personnel did not open.");
  assert.ok(!pilot.fast());
  pilot.ask({ on: "pilot", do: "door", id: "dock" });
  assert.equal(pilot.pad(flight(), { buttons: 0, any: false }), 0);
  assert.equal(pilot.text, "Docking Bay: only in the starport.");
});

test("inside a system the planets are numbered from the star, and flights there are offered", () => {
  const ram = system();
  assert.deepEqual(
    planetsOutward(ram).map((p) => [p.number, p.index]),
    [
      [1, 3],
      [2, 2],
      [3, 1],
    ],
  );
  assert.equal(localRefusal(ram), "");
  const hyper = system();
  hyper[0xc4a1] = 3;
  assert.equal(localRefusal(hyper), "the ship is in hyperspace");
  assert.deepEqual(planetsOutward(hyper), []);
  assert.ok(isPilotAction({ on: "pilot", do: "planet", index: 2 }));
  assert.ok(isPilotAction({ on: "pilot", do: "leave" }));
  assert.ok(isPilotAction({ on: "pilot", do: "door", id: "trade" }));
  assert.ok(!isPilotAction({ on: "pilot", do: "planet", index: 0 })); // the star
  assert.ok(!isPilotAction({ on: "pilot", do: "door", id: "bank" }));
  const pilot = new Pilot(true);
  pilot.ask({ on: "pilot", do: "planet", index: 7 });
  pilot.pad(ram, { buttons: 0, any: false });
  assert.equal(pilot.text, "Leave the system: no such planet here.");
});

test("inside a system: the pull's reach, the way out of it, and the way round a body", () => {
  const bodies = [
    { index: 0, x: 114, y: 78 },
    { index: 1, x: 114, y: 50 },
    { index: 2, x: 97, y: 80 },
  ];
  assert.deepEqual(pullOf(bodies, { x: 117, y: 51 }), { index: 1, r2: 10 });
  assert.equal(pullOf(bodies, { x: 117, y: 51 }, 1), null); // the planet flown to is not a pull to leave
  assert.equal(pullOf(bodies, { x: 140, y: 60 }), null);
  // The game's thrust: four a frame on the axes, weaker on the diagonals, weakest to the south-east.
  assert.deepEqual(THRUST[0], [0, 4]);
  assert.deepEqual(THRUST[4], [4, 0]);
  assert.ok(Math.hypot(...THRUST[6]) < Math.hypot(...THRUST[14]));
  // Out of orbit round planet 2 (at the star's west) toward the east: not straight across the star.
  const band = escapeBand(bodies, { x: 97, y: 80 }, { x: 1, y: 0 });
  const a = (band * Math.PI) / 8,
    u = { x: Math.sin(a), y: Math.cos(a) };
  assert.ok(Math.abs(17 * u.y - -2 * u.x) >= WELL + 1, `band ${band} runs into the star`);
  assert.ok(u.x > 0, `band ${band} goes east`);
  // North from planet 1 the line meets the star: the course goes round it, well clear.
  const way = courseRound({ x: 114, y: 55 }, { x: 114, y: 300 }, bodies);
  assert.notDeepEqual(way, { x: 114, y: 300 });
  assert.ok(Math.hypot(way.x - 114, way.y - 78) >= 15);
  assert.deepEqual(courseRound({ x: 140, y: 55 }, { x: 140, y: 300 }, bodies), { x: 140, y: 300 }); // clear: straight on
});

test("the Bridge panel shows the doors in the corridor and the planets in a system", () => {
  const ui = newUi();
  const base = {
    status: {},
    state: null,
    campaign: { leads: [], visits: [], plan: null, objectives: [] },
    stars: [],
  } as unknown as SessionView;
  const doors = bridgeHtml({ ...base, pilot: new Pilot(true).view(corridor(228)) }, ui);
  assert.match(doors, /Starport rooms/);
  assert.match(doors, /data-rooms="1"[^>]*>Go to rooms: Fast</);
  ui.roomsFast = false;
  assert.match(bridgeHtml({ ...base, pilot: new Pilot(true).view(corridor(228)) }, ui), />Go to rooms: Normal speed</);
  assert.match(doors, /data-door="trade">Trade Depot/);
  assert.doesNotMatch(doors, /data-station/);
  const sys = bridgeHtml({ ...base, pilot: new Pilot(true).view(system()) }, ui);
  assert.match(sys, /data-planet="3">Planet 1/);
  assert.match(sys, /data-leave="1">Leave system/);
  assert.doesNotMatch(bridgeHtml({ ...base, pilot: new Pilot(true).view(flight()) }, ui), /Leave system|Starport rooms/);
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
/** Runs the pilot as the player's input path does, until its job ends; counts new presses. */
function drive(m: Genesis, pilot: Pilot, limit: number): { frames: number; presses: number } {
  let presses = 0,
    before = 0,
    frames = 0;
  for (; frames < limit; frames++) {
    const pad = pilot.pad(m.ram, { buttons: 0, any: false });
    if (pad && pad !== before) presses++;
    before = pad;
    m.setButtons(0, pad);
    m.runFrame();
    if (pilot.state !== "working") break;
  }
  return { frames, presses };
}

test("on the game: every command offered in flight is chosen on the game's own menu and the game then has it", {
  skip: have("space_free"),
}, () => {
  assert.ok(pilotKnows(rom));
  for (const c of COMMANDS.filter((x) => x.needs === "flight")) {
    const m = boot("space_free");
    assert.deepEqual(bridgeOf(m.ram), { where: "flight" });
    const pilot = new Pilot(true);
    pilot.ask({ on: "pilot", do: "command", id: c.id });
    const run = drive(m, pilot, 600);
    assert.equal(pilot.state, "done", `${c.id}: ${pilot.text}`);
    // C, to the station the shorter way round, A, to the row the shorter way round, A: nothing else.
    const rows = [4, 4, 2, 2, 1][c.station];
    const moves = Math.min(c.station, 5 - c.station) + Math.min(c.row, rows - c.row);
    assert.equal(run.presses, 3 + moves, c.id);
    // The row the game says was chosen is the command's (the two switches are back in flight already, the word cleared).
    if (bridgeOf(m.ram).where !== "flight") assert.equal((m.ram[0x9398] << 8) | m.ram[0x9399], c.row, c.id);
  }
});

test("on the game: in orbit the science and landing commands are offered and chosen; on the surface nothing is", {
  skip: have("orbit_planet_c") || have("surface_tv_start"),
}, () => {
  for (const id of ["scan", "logplanet", "land"]) {
    const m = boot("orbit_planet_c");
    const pilot = new Pilot(true);
    assert.equal(pilot.view(m.ram).commands.find((c) => c.id === id)!.off, "");
    pilot.ask({ on: "pilot", do: "command", id });
    drive(m, pilot, 600);
    assert.equal(pilot.state, "done", `${id}: ${pilot.text}`);
  }
  const surface = boot("surface_tv_start");
  const view = new Pilot(true).view(surface.ram);
  assert.ok(view.commands.every((c) => c.off === "the ship is on a planet"));
  assert.equal(view.flyOff, "the ship is on a planet");
});

test("on the game: Fly here crosses hyperspace by the pad, stops over the place, and stops for fuel and for the player", {
  skip: have("space_free"),
}, () => {
  // Out of the system by the pad (this heading gets clear of the planet), then at rest in hyperspace.
  const m = boot("space_free");
  for (let f = 0; f < 4000 && m.ram[0xc4a1] === 2; f++) {
    m.setButtons(0, BTN.Up);
    m.runFrame();
  }
  assert.equal(m.ram[0xc4a1], 3);
  for (let f = 0; f < 120; f++) {
    m.setButtons(0, 0);
    m.runFrame();
  }
  const at = () => ({ x: (m.ram[0xa7d4] << 8) | m.ram[0xa7d5], y: (m.ram[0xa7d6] << 8) | m.ram[0xa7d7] });
  const fuel = () => (m.ram[0x9572] << 8) | m.ram[0x9573];
  const start = m.snapshot();
  const from = at();
  const pilot = new Pilot(true);
  // The nearest star at least 4 away (the ROM's star table), as the map's card asks for it.
  const span = (s: { x: number; y: number }) => Math.max(Math.abs(s.x - from.x), Math.abs(s.y - from.y));
  const star = findStarTable(rom!)!
    .stars.filter((s) => span(s) >= 4)
    .sort((a, b) => span(a) - span(b))[0];
  const target = { x: star.x, y: star.y };
  pilot.ask({ on: "pilot", do: "fly", ...target, star: true });
  // It asks for fast forward while it flies, and no longer on the frame it arrives.
  assert.equal(pilot.fast(), false, "not before the flight begins");
  let flown = 0,
    asked = 0;
  for (; flown < 3000; flown++) {
    m.setButtons(0, pilot.pad(m.ram, { buttons: 0, any: false }));
    if (pilot.state !== "working") break;
    if (pilot.fast()) asked++;
    m.runFrame();
  }
  assert.equal(pilot.fast(), false, "the player's speed again on arrival");
  assert.ok(asked > flown * 0.9, `fast on ${asked} of ${flown} frames`);
  assert.equal(pilot.state, "done", pilot.text);
  assert.match(pilot.text, /press A to enter/);
  const stop = at();
  for (let f = 0; f < 120; f++) m.runFrame();
  assert.deepEqual(at(), stop); // at rest: in hyperspace the ship slides across the screen with the view still
  assert.ok(Math.abs(stop.x - target.x) <= 1 && Math.abs(stop.y - target.y) <= 1, `stopped at ${stop.x}, ${stop.y}`);
  assert.equal(m.ram[0xa7de + 1], 1); // the game's own flag: A enters the system here
  assert.equal(m.ram[0xc4a1], 3); // and still in hyperspace: entering is the player's A

  // Further than half the fuel reaches: it stops with half left.
  m.restore(start);
  const far = new Pilot(true);
  far.ask({ on: "pilot", do: "fly", x: from.x, y: from.y + 40 });
  drive(m, far, 3000);
  assert.equal(far.state, "stopped");
  assert.match(far.text, /half the fuel/);
  assert.equal(far.fast(), false);
  assert.ok(fuel() >= 95 && fuel() <= 100);

  // The player's press ends it at once, and nothing is held after.
  m.restore(start);
  const mine = new Pilot(true);
  mine.ask({ on: "pilot", do: "fly", x: from.x + 20, y: from.y });
  for (let f = 0; f < 60; f++) {
    m.setButtons(0, mine.pad(m.ram, { buttons: 0, any: false }));
    m.runFrame();
  }
  assert.equal(mine.state, "working");
  assert.equal(mine.fast(), true);
  // The game busy with something else (a copy of work RAM, the game itself untouched): not fast, at once.
  const paused = m.ram.slice();
  new DataView(paused.buffer).setUint32(REV01.ram.STACK_TOP, REV01.rom.HYPER_PAUSE);
  mine.pad(paused, { buttons: 0, any: false });
  assert.equal(mine.state, "working");
  assert.equal(mine.fast(), false);
  assert.equal(mine.pad(m.ram, { buttons: BTN.B, any: true }), 0);
  assert.equal(mine.state, "stopped");
  assert.equal(mine.fast(), false);
  assert.equal(mine.pad(m.ram, { buttons: 0, any: false }), 0);
});

/** The screen the companion names from the stack (core/ram/decode.ts). */
const screenOf = (m: Genesis) => decodeGameState(m.ram, m.rom).location.screen;

test("on the game: a tap on a room walks the crew to its door and goes in with Up; fast or not, the same frames", {
  skip: have("starport_corridor"),
}, () => {
  const m = boot("starport_corridor");
  const start = m.snapshot();
  const frames: Record<string, number> = {};
  for (const door of [DOORS[4], DOORS[0], DOORS[3], DOORS[1], DOORS[2]]) {
    for (const fast of [true, false]) {
      m.restore(start);
      const pilot = new Pilot(true);
      assert.equal(pilot.view(m.ram).doors.find((d) => d.id === door.id)!.off, "");
      pilot.ask({ on: "pilot", do: "door", id: door.id, fast });
      let wasFast = false;
      let n = 0;
      for (; n < 2000 && (n === 0 || pilot.state === "working"); n++) {
        m.setButtons(0, pilot.pad(m.ram, { buttons: 0, any: false }));
        wasFast ||= pilot.fast();
        m.runFrame();
      }
      assert.equal(pilot.state, "done", `${door.id}: ${pilot.text}`);
      assert.equal(wasFast, fast, door.id);
      assert.equal(pilot.fast(), false, `${door.id}: the player's speed again`);
      assert.ok(inRoom(m.ram), door.id);
      assert.equal(corridorPlace(m.ram), null, door.id);
      if (door.id === "operations") assert.equal(screenOf(m), "starport.operations");
      // The game frames are the same whether the walk was asked to be fast or not: only wall-clock time changes.
      if (fast) frames[door.id] = n;
      else assert.equal(n, frames[door.id], `${door.id}: same frames at either speed`);
    }
    // The room is the door's: what is drawn there settles into that room's own screen.
    for (let f = 0; f < 240; f++) m.runFrame();
    if (door.id === "dock") assert.equal(screenOf(m), "starport.dockingBay");
    else if (door.id === "operations") assert.equal(screenOf(m), "starport.operations");
    else assert.ok(inRoom(m.ram), door.id);
  }
  // Frames from the tap to the room (about 10 per 9 places walked, plus the door).
  console.log("frames to each room:", JSON.stringify(frames));
  assert.ok(Object.values(frames).every((n) => n > 20 && n < 1200));
  // The player's own press cancels it on the way, and fast with it.
  m.restore(start);
  const pilot = new Pilot(true);
  pilot.ask({ on: "pilot", do: "door", id: "dock", fast: true });
  for (let n = 0; n < 60; n++) {
    m.setButtons(0, pilot.pad(m.ram, { buttons: 0, any: false }));
    m.runFrame();
  }
  assert.equal(pilot.fast(), true);
  pilot.pad(m.ram, { buttons: BTN.Left, any: true });
  assert.equal(pilot.state as string, "stopped"); // not narrowed: ask() below changes it
  assert.equal(pilot.fast(), false);
  // A game that stops answering (the same picture of work RAM every frame) ends the walk by itself, and fast with it.
  const frozen = m.ram.slice();
  pilot.ask({ on: "pilot", do: "door", id: "dock", fast: true });
  for (let n = 0; n < 200 && (n === 0 || pilot.state === "working"); n++) pilot.pad(frozen, { buttons: 0, any: false });
  assert.equal(pilot.text, "Stopped: the crew does not move.");
  assert.equal(pilot.fast(), false);
});

test("on the game: inside a system the pilot flies to every planet into orbit, and out of the system", { skip: have("space_free") }, () => {
  const m = boot("space_free");
  const start = m.snapshot();
  const planets = planetsOutward(m.ram);
  assert.equal(planets.length, 5);
  const to = (n: number) => planets.find((p) => p.number === n)!.index;
  const there = new Pilot(true);
  there.ask({ on: "pilot", do: "planet", index: to(3) });
  drive(m, there, 3000);
  assert.equal(there.state, "done", there.text);
  assert.equal(there.text, "In orbit round planet 3.");
  assert.equal(m.ram[0xadd2], 1);
  assert.equal(m.ram[0xc4a1], 2);
  // Out of the system by the pad, straight away from the star.
  m.restore(start);
  const out = new Pilot(true);
  out.ask({ on: "pilot", do: "leave" });
  drive(m, out, 8000);
  assert.equal(out.state, "done", out.text);
  assert.equal(m.ram[0xc4a1], 3);
  // The ship starts held by planet 2's pull (thrust alone never gets clear of it): every other planet is reached by way of orbit round planet 2.
  for (const n of [1, 2, 4, 5]) {
    m.restore(start);
    const pilot = new Pilot(true);
    pilot.ask({ on: "pilot", do: "planet", index: to(n) });
    drive(m, pilot, 6000);
    assert.equal(pilot.text, `In orbit round planet ${n}.`);
  }
});

test("on the game: Fly here begun inside a system arrives from free flight, beside a planet and in orbit (12 flights)", {
  skip: have("space_free") || have("insystem_free_flight") || have("space_orbit_starport") || have("orbit_planet_c"),
}, () => {
  // Starts where a pull holds the ship, or where the course would cross a planet.
  const failed: string[] = [];
  let arrived = 0;
  for (const name of ["space_free", "insystem_free_flight", "space_orbit_starport", "orbit_planet_c"]) {
    for (const [dx, dy] of [
      [6, 6],
      [-8, 2],
      [2, -8],
    ]) {
      const m = boot(name);
      const system = { x: (m.ram[0xad10] << 8) | m.ram[0xad11], y: (m.ram[0xad12] << 8) | m.ram[0xad13] };
      const pilot = new Pilot(true);
      pilot.ask({ on: "pilot", do: "fly", x: system.x + dx, y: system.y + dy });
      drive(m, pilot, 9000);
      if (pilot.state === "done" && /^Arrived at /.test(pilot.text)) arrived++;
      else failed.push(`${name} ${dx},${dy}: ${pilot.text}`);
    }
  }
  assert.equal(arrived, 12, failed.join("; "));
});

test("on the game: Fly here from inside a system leaves it by the pad and crosses hyperspace to the star chosen", {
  skip: have("insystem_free_flight"),
}, () => {
  const m = boot("insystem_free_flight");
  const word = (a: number) => (m.ram[a] << 8) | m.ram[a + 1];
  assert.equal(m.ram[0xc4a1], 2); // inside a star system
  const system = { x: word(0xad10), y: word(0xad12) };
  const target = { x: system.x + 6, y: system.y + 6 };
  const pilot = new Pilot(true);
  assert.equal(pilot.view(m.ram).flyOff, "");
  // The system the ship is in is refused with a line.
  pilot.ask({ on: "pilot", do: "fly", ...system, star: true });
  assert.equal(pilot.pad(m.ram, { buttons: 0, any: false }), 0);
  assert.equal(pilot.state, "stopped");
  assert.match(pilot.text, /the ship is in that system/);
  pilot.ask({ on: "pilot", do: "fly", ...target });
  drive(m, pilot, 6000);
  assert.equal(pilot.state, "done", pilot.text);
  assert.match(pilot.text, /^Arrived at /); // no star stands there
  for (let f = 0; f < 120; f++) m.runFrame();
  assert.equal(m.ram[0xc4a1], 3); // in hyperspace
  assert.deepEqual({ x: word(0xa7d4), y: word(0xa7d6) }, target); // at rest on the place
});
