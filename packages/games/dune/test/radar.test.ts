// Dune's Map panel waits for the game's radar (panels.ts radarOn, companion/pagepanels.ts
// waitsForRadar). The radar is the flag the game's own routine ($1A7FE) keeps in the player's
// house record: set with an Outpost built and power used no more than power made, cleared when
// either fails. Four cases from work RAM laid out as that routine leaves it (no Outpost; an
// Outpost with power; an Outpost short of power; the option off), and the saved state at the start
// of mission 1 read as it is (no Outpost there: skipped without the ROM or the state).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { DunePanelObserver } from "../artmap.ts";
import { HOUSE_FLAGS, PLAYER_HOUSE_RECORD, RADAR_ON, radarOn } from "../panels.ts";
import { DISPLAY_SETTINGS, waitsForRadar } from "../companion/pagepanels.ts";

const HOUSE = 0x4d56; // the Atreides record, as mission 1's state holds it
const BUILT = 0xe; // long, one bit a structure type; the Outpost is type 18
const MADE = 0x1a;
const USED = 0x1c;
const OUTPOST = 1 << 18;

const word = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));
const long = (ram: Uint8Array, at: number, v: number) => (word(ram, at, v >>> 16), word(ram, at + 2, v & 0xffff));

/** The player's house record with these structures and power, and the radar flag as $1A7FE sets it. */
function houseRam(built: number, made: number, used: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  long(ram, PLAYER_HOUSE_RECORD, 0x00ff0000 | HOUSE);
  long(ram, HOUSE + BUILT, built);
  word(ram, HOUSE + MADE, made);
  word(ram, HOUSE + USED, used);
  word(ram, HOUSE + HOUSE_FLAGS, 0x0f | ((built & OUTPOST) !== 0 && used <= made ? RADAR_ON : 0));
  return ram;
}

test("the map waits for a powered Outpost, as the game's radar does, unless the option is off", () => {
  const noOutpost = { radar: radarOn(houseRam(0x1300, 50, 30)) };
  const powered = { radar: radarOn(houseRam(0x1300 | OUTPOST, 100, 60)) };
  const short = { radar: radarOn(houseRam(0x1300 | OUTPOST, 50, 60)) };
  assert.equal(waitsForRadar(noOutpost, "on"), true, "no Outpost");
  assert.equal(waitsForRadar(powered, "on"), false, "an Outpost with power");
  assert.equal(waitsForRadar(short, "on"), true, "an Outpost short of power");
  assert.equal(waitsForRadar(noOutpost, "off"), false, "the option off");
  assert.equal(waitsForRadar(short, "off"), false, "the option off");
  assert.equal(radarOn(new Uint8Array(0x10000)), false, "no house record");
  const row = DISPLAY_SETTINGS[0]!;
  assert.equal(row.label, "Map needs a powered Outpost");
  assert.equal(row.normal, "on", "on by default, as the original");
});

test("the panel's views carry the radar from work RAM", () => {
  const o = new DunePanelObserver();
  o.take(1, houseRam(0x1300 | OUTPOST, 100, 60), []);
  assert.equal(o.views().radar, true);
  o.take(2, houseRam(0x1300 | OUTPOST, 50, 60), []);
  assert.equal(o.views().radar, false);
});

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");
const skip = found && existsSync(STATE) ? false : "no Dune ROM or no saved state";

test("at the start of mission 1 there is no Outpost and no radar, so the map waits", { skip }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  const r = m.ram;
  assert.equal((r[PLAYER_HOUSE_RECORD + 2] << 8) | r[PLAYER_HOUSE_RECORD + 3], HOUSE);
  assert.equal(r[HOUSE + BUILT + 1] & (OUTPOST >>> 16), 0, "no Outpost built");
  assert.equal(radarOn(r), false);
  assert.equal(waitsForRadar({ radar: radarOn(r) }, "on"), true);
});
