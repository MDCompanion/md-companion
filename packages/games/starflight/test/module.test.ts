// Starflight's module. Recognition on images of our own (no game data); the title rules on a machine of
// our own; and, with local game files (skipped without them): power-on to the starport by buttons with
// Start as A on the title, on fresh save memory (every byte $FF), and the game's own save in flight and
// load after a power cycle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { computeChecksum, readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { ALL_GAMES, CATALOGUE, GAMES, gameFor, hasOwnFeatures } from "../../index.ts";
import { findGames } from "../../library.ts";
import { rank } from "../../identify.ts";
import { cartridgeImage } from "../../romfile.ts";
import { LOCATION_CLASS, PRODUCT_CODE, ROM_SIZE, SAVE_MEMORY, TITLE_STACK_TOP, game, identify, revisionOf } from "../module.ts";
import { localPath } from "../../shared/localdata.ts";

/** A cartridge image of our own with this game's header fields and nothing else. */
function image(options: { size?: number; serial?: string; region?: string; fix?: boolean } = {}): Uint8Array {
  const rom = new Uint8Array(options.size ?? ROM_SIZE);
  const put = (at: number, text: string, length: number) => {
    for (let i = 0; i < length; i++) rom[at + i] = i < text.length ? text.charCodeAt(i) : 0x20;
  };
  put(0x100, "SEGA GENESIS", 16);
  put(0x150, "STARFLIGHT", 48);
  put(0x180, options.serial ?? `GM ${PRODUCT_CODE} -01`, 14);
  put(0x1f0, options.region ?? "U", 16);
  rom[0x400] = 0x12;
  rom[0x401] = 0x34;
  if (options.fix ?? true) {
    const sum = computeChecksum(rom);
    rom[0x18e] = sum >> 8;
    rom[0x18f] = sum & 0xff;
  }
  return rom;
}

test("the module: its own id, the save memory the header leaves out, title rules, the wide view", () => {
  assert.equal(game.id, "starflight");
  assert.equal(game.title, "Starflight");
  assert.deepEqual(game.cartridge, { save: { start: 0x200001, end: 0x203fff, lane: "odd", battery: true } });
  // 8 KB: two slots of 2,048 bytes, each written twice.
  const cart = readCartridge(image(), game.cartridge);
  assert.deepEqual(cart.save, SAVE_MEMORY);
  assert.equal(readCartridge(image()).save, null, "the header declares none");
  assert.equal(typeof game.atTitle, "function");
  assert.equal(typeof game.titleReady, "function");
  assert.equal(typeof game.mapButtons, "function");
  assert.deepEqual(game.titleButtons, ["Start", "A"]);
  // The wide view (wideview.test.ts), the watchers (companion.test.ts), the Tweaks (landing.test.ts).
  assert.equal(typeof game.wideView, "function");
  assert.equal(typeof game.watch, "function");
  assert.deepEqual(
    game.houseRules?.map((r) => r.id),
    ["landing"],
  );
  assert.equal(game.sixButton, undefined);
});

test("the registry lists it once, as a module, after the others", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.equal(at, GAMES.length - 1);
  assert.equal(GAMES[at].path, "packages/games/starflight/module.ts");
  assert.equal(GAMES[at].exported, "game");
  assert.equal(GAMES[at].host, "packages/games/starflight/host.ts", "the PC host");
  assert.deepEqual(
    GAMES[at].pagePanels?.panels.map((p) => p.id),
    ["map", "bridge", "goals", "systems", "journal", "ship"],
  );
  assert.equal(hasOwnFeatures(GAMES[at]), true, "the wide view is a feature of its own");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
  assert.equal(gameFor(image()).known.game, game);
});

test("another cartridge is not this game", () => {
  assert.equal(identify(image({ serial: "GM T-50215 -01" })).support, "not-this-game");
  assert.equal(identify(new Uint8Array(64)).support, "not-this-game");
  assert.notEqual(gameFor(image({ serial: "GM 00000000-00" })).known.game, game);
});

test("an unknown copy with the right header is known but not verified, and names the revision its header claims", () => {
  const rev01 = identify(image());
  assert.equal(rev01.support, "known-unverified");
  assert.equal(rev01.version, "US, revision 01");
  assert.equal(rev01.checksumValid, true);
  assert.equal(rev01.extras, undefined);
  const rev00 = identify(image({ serial: `GM ${PRODUCT_CODE} -00` }));
  assert.equal(rev00.support, "known-unverified");
  assert.equal(rev00.version, "US, revision 00");
  assert.equal(rev00.extras, undefined, "the extras have addresses for both revisions (addresses.ts)");
  assert.equal(identify(image({ serial: `GM ${PRODUCT_CODE} -02` })).extras, false, "a header that names neither revision gets none");
  assert.equal(revisionOf(image({ serial: `GM ${PRODUCT_CODE} -02` })), null);
});

test("a wrong size or contents that fail the header's checksum are not supported", () => {
  const long = identify(image({ size: ROM_SIZE + 0x80000 }));
  assert.equal(long.support, "unsupported");
  assert.match(long.message, /overdump, a hack or a translation/);
  const changed = image();
  changed[0x1000] ^= 0xff;
  const bad = identify(changed);
  assert.equal(bad.support, "unsupported");
  assert.equal(bad.checksumValid, false);
});

test("title rules: Start is A while no game is in progress, the title listens only with its code running and the pad read", () => {
  const m = new Genesis(image());
  const start = buttonMask("Start");
  const a = buttonMask("A");
  const up = buttonMask("Up");
  // Location class 0: no game in progress.
  assert.equal(game.atTitle!(m), true);
  assert.equal(game.mapButtons!(m, start), a);
  assert.equal(game.mapButtons!(m, start | up), a | up);
  assert.equal(game.mapButtons!(m, up), up);
  m.ram[0xfff4] = (TITLE_STACK_TOP >>> 24) & 0xff;
  m.ram[0xfff5] = (TITLE_STACK_TOP >>> 16) & 0xff;
  m.ram[0xfff6] = (TITLE_STACK_TOP >>> 8) & 0xff;
  m.ram[0xfff7] = TITLE_STACK_TOP & 0xff;
  assert.equal(game.titleReady!(m, 1), true);
  assert.equal(game.titleReady!(m, 0), false, "the controller was not read");
  m.ram[0xfff7] ^= 2;
  assert.equal(game.titleReady!(m, 1), false, "another screen's code");
  m.ram[0xfff7] ^= 2;
  // The title menu sets the high byte to $FF when it lists saved games: still the title.
  m.ram[LOCATION_CLASS] = 0xff;
  assert.equal(game.atTitle!(m), true);
  // A game in progress (the starport is class 1): Start is Start.
  m.ram[LOCATION_CLASS + 1] = 1;
  assert.equal(game.atTitle!(m), false);
  assert.equal(game.titleReady!(m, 1), false);
  assert.equal(game.mapButtons!(m, start), start);
});

// ------------------------------------------------------------------ with local game files

/** The verified revision 01 file, from the ROM folders the library looks in, or null. */
function userRom(): Uint8Array | null {
  const found = findGames()
    .filter((g) => g.known.game === game)
    .flatMap((g) => [...(g.copies ?? [g])])
    .filter((c) => c.identity.support === "supported" && !!c.identity.version?.includes("revision 01"));
  return found.length ? cartridgeImage(new Uint8Array(readFileSync(found[0].path))) : null;
}
const rom = userRom();

/**
 * A local saved state in flight (local/runtime/dev, the player's ?dev= folder), made with its save
 * memory left out, so a machine that loads it keeps a fresh cartridge.
 */
const POSITION = localPath("runtime/dev/starflight_space_free.state");

function machine(battery?: Uint8Array): Genesis {
  return new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery });
}

/** Runs frames with the buttons a script holds, through the module's mapping as the player does. */
function run(
  m: Genesis,
  frames: number,
  presses: { at: number; hold: number; buttons: string }[],
  each?: (frame: number, padReads: number) => void,
): void {
  const first = m.frame;
  for (let i = 0; i < frames; i++) {
    let mask = 0;
    for (const p of presses) if (i >= p.at && i < p.at + p.hold) mask |= buttonMask(p.buttons);
    m.setButtons(0, game.mapButtons!(m, mask));
    const before = m.counts.get("pad: data port 1 read") ?? 0;
    m.runFrame();
    if (each) each(m.frame - first, (m.counts.get("pad: data port 1 read") ?? 0) - before);
  }
}

/** The mark the game writes at offset $7B0 of a valid slot copy ($1234). */
function marks(battery: Uint8Array): number[] {
  return [0, 0x800, 0x1000, 0x1800].map((o) => (battery[o + 0x7b0] << 8) | battery[o + 0x7b1]);
}

test("power-on to the starport by buttons on a fresh ($FF) save memory, with Start answering the title", {
  skip: rom ? false : "no verified Starflight revision 01 ROM in the ROM folders",
}, () => {
  assert.equal(gameFor(rom!).known.game, game);
  assert.equal(identify(rom!).version, "US/Europe, revision 01");
  const m = machine();
  assert.ok(m.battery && m.battery.length === 8192 && m.battery.every((b) => b === 0xff));
  let firstReady = -1;
  // Start (Enter) as A on the title:
  // title, new game, a captain's name of four letters, done, a few steps in the corridor.
  const presses = [
    { at: 900, hold: 3, buttons: "Start" },
    { at: 963, hold: 3, buttons: "A" },
    ...[1566, 1612, 1658, 1704].map((at) => ({ at, hold: 3, buttons: "A" })),
    ...[1589, 1635, 1681].map((at) => ({ at, hold: 3, buttons: "Right" })),
    { at: 1727, hold: 3, buttons: "B" },
    { at: 2270, hold: 90, buttons: "Right" },
    { at: 2390, hold: 60, buttons: "Left" },
  ];
  run(m, 2570, presses, (frame, reads) => {
    if (firstReady < 0 && game.titleReady!(m, reads)) firstReady = frame;
  });
  assert.ok(firstReady > 400 && firstReady < 900, `the title listened from frame ${firstReady}`);
  // In the starport (location class 1), a game in progress.
  assert.equal((m.ram[LOCATION_CLASS] << 8) | m.ram[LOCATION_CLASS + 1], 1);
  assert.equal(game.atTitle!(m), false);
  // The game looked at its save memory at start-up and on the title menu, found no save on $FF, and
  // left it so.
  assert.ok(m.batteryReads >= 12288, `${m.batteryReads} bytes read`);
  assert.ok(m.battery!.every((b) => b === 0xff));
  assert.deepEqual(marks(m.battery!), [0xffff, 0xffff, 0xffff, 0xffff]);
});

test("the game's own save in flight on a fresh save memory, then a power cycle and its load from the title menu", {
  skip: rom && existsSync(POSITION) ? false : "needs the ROM and local/runtime/dev/starflight_space_free.state",
}, () => {
  const m = machine();
  const state = decodeState(new Uint8Array(readFileSync(POSITION))) as MachineState;
  assert.equal(state.battery, null, "the position carries no save memory");
  m.restore(state);
  // Start opens the pause menu; the second row saves as game 1.
  run(m, 300, [
    { at: 30, hold: 4, buttons: "Start" },
    { at: 120, hold: 4, buttons: "Down" },
    { at: 160, hold: 4, buttons: "A" },
  ]);
  assert.deepEqual(marks(m.battery!), [0x1234, 0x1234, 0xffff, 0xffff], "slot 1 written twice, slot 2 untouched");
  // What the save holds of the crew and ship (RAM $FF99CB, 120 bytes) and the place.
  const crew = m.ram.slice(0x99cb, 0x99cb + 120);
  const place = [m.ram[0xad10], m.ram[0xad11], m.ram[0xad12], m.ram[0xad13]];
  const saved = m.battery!.slice();
  // Power cycle: a new machine with the cartridge's memory. Title, then the menu's second row.
  const again = machine(saved);
  run(again, 1500, [
    { at: 900, hold: 3, buttons: "Start" },
    { at: 960, hold: 3, buttons: "Down" },
    { at: 990, hold: 3, buttons: "A" },
  ]);
  assert.equal(again.ram[LOCATION_CLASS + 1], 2, "back in flight");
  assert.deepEqual([again.ram[0xad10], again.ram[0xad11], again.ram[0xad12], again.ram[0xad13]], place);
  assert.deepEqual(again.ram.slice(0x99cb, 0x99cb + 120), crew);
  assert.deepEqual(marks(again.battery!), [0x1234, 0x1234, 0xffff, 0xffff], "the save is still there");
});

test("of two verified copies, the one the module lists first is kept", () => {
  const base = { support: "supported" as const, version: "x", message: "", size: 0, crc32: "", sha1: "", checksumValid: true };
  assert.equal(rank(base), 2, "the first listed (revision 01) ranks as before");
  assert.ok(rank({ ...base, order: 1 }) < rank(base), "a later one (revision 00) ranks just below");
  assert.ok(rank({ ...base, order: 1 }) > rank(base, "japan"), "and still above another console's copy");
  assert.ok(rank({ ...base, order: 50 }, "europe") > rank({ ...base, support: "known-unverified" }), "never down to an unverified copy");
});
