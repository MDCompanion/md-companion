// BattleTech's mech status and missions: the reader follows the game's words on invented work
// RAM, and (with the player's ROM and the saved position on mission 5, skipped without them) reads
// what the game's own Status and Mission pages showed there: damage 74%, hit ratio 0%, the
// Gauss rifle, machine gun and LRM, and the two radar jammers as the objective now.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import {
  COUNTDOWN,
  DAMAGE,
  HEAT,
  KILLS,
  LIVES,
  MECH,
  MECH_OFF,
  MISSION,
  MISSIONS_OFF,
  MOST,
  RADAR_LEFT,
  WEAPON_ROUNDS,
  WEAPON_TYPES,
  readMech,
  readMissions,
} from "../status.ts";
import { btViews } from "../panels.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

const W = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

test("the mech: damage as the Status page works it out, heat the part of it that cools, weapons by the armoury's numbers", () => {
  const ram = new Uint8Array(0x10000);
  W(ram, MISSION, 4);
  assert.deepEqual([DAMAGE, HEAT, MOST], [0xd424, 0xd43e, 0xd42e]);
  W(ram, DAMAGE, 350);
  W(ram, HEAT, 97);
  W(ram, MOST, 150);
  W(ram, MECH + 0x160, 60);
  W(ram, MECH + 0x162, 41);
  // A held weapon's charge and the weapon's reach are not heat.
  W(ram, MECH + 0x1bc, 792);
  W(ram, MECH + 0x206, 288);
  [8, 0, 0xffff].forEach((t, i) => {
    W(ram, WEAPON_TYPES + i * 2, t);
  });
  [20, 346, 0].forEach((n, i) => {
    W(ram, WEAPON_ROUNDS + i * 2, n);
  });
  W(ram, LIVES, 2);
  W(ram, KILLS.mechs, 1);
  W(ram, KILLS.enemies, 6);
  W(ram, KILLS.buildings, 3);
  const v = readMech(ram, true);
  assert.equal(v.planet, "Comstar");
  assert.equal(v.mission, 5);
  assert.equal(v.damage, 74);
  assert.equal(v.heat, 16);
  assert.equal(v.hitRatio, 68);
  assert.deepEqual(
    v.weapons.map((w) => [w.button, w.name, w.rounds]),
    [
      ["A", "Gauss rifle", 20],
      ["B", "Machine gun", 346],
      ["C", "Lost", 0],
    ],
  );
  assert.deepEqual([v.lives, v.mechs, v.enemies, v.buildings], [2, 1, 6, 3]);
  W(ram, HEAT, 0);
  assert.deepEqual([readMech(ram, true).damage, readMech(ram, true).heat], [58, 0]);
  W(ram, DAMAGE, 600);
  assert.equal(readMech(ram, true).damage, 100);
  assert.deepEqual(readMech(ram, false), MECH_OFF);
  W(ram, MISSION, 9);
  assert.deepEqual(readMech(ram, true), MECH_OFF);
});

test("the missions: the first objective whose byte is 0 is the one now, counted ones say how many", () => {
  const ram = new Uint8Array(0x10000);
  W(ram, MISSION, 1);
  ram[0x4ec0] = 0xff;
  ram[0x4ec1] = 0xff;
  let v = readMissions(ram, true);
  assert.equal(v.planet, "Alshain");
  assert.equal(v.mission, 1);
  assert.deepEqual(
    v.objectives.map((o) => (o.done ? "done" : o.now ? "now" : "")),
    ["done", "done", "now", "", "", ""],
  );
  // Avon: all four bomb parts before the next.
  W(ram, MISSION, 2);
  ram[0x4ed9] = ram[0x4eda] = ram[0x4edc] = 0xff;
  v = readMissions(ram, true);
  assert.equal(v.objectives[0].count, "3 of 4");
  assert.equal(v.objectives[0].now, true);
  ram[0x4edb] = 0xff;
  v = readMissions(ram, true);
  assert.deepEqual([v.objectives[0].done, v.objectives[1].now], [true, true]);
  // Ridderkerk: the radar sites left in a word.
  W(ram, MISSION, 3);
  W(ram, RADAR_LEFT, 2);
  v = readMissions(ram, true);
  assert.equal(v.objectives[0].count, "3 of 5");
  ram[0x4ed4] = 0xff;
  assert.equal(readMissions(ram, true).objectives[0].count, "5 of 5");
  assert.deepEqual(readMissions(ram, false), MISSIONS_OFF);
});

const found = findGames().find((g) => g.known.game.id === "battletech");
const STATE = localPath("states/battletech/mission5_far.state");

test("on mission 5 the views say what the game's pause pages said", {
  skip: found && existsSync(STATE) ? false : "no BattleTech ROM or no saved position",
}, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  m.runFrame();
  const v = btViews()(m.ram);
  assert.equal(v.map.on, true);
  assert.equal(v.mech.planet, "Comstar");
  assert.equal(v.mech.damage, 74);
  assert.equal(v.mech.hitRatio, 0);
  assert.equal(v.mech.lives, 3);
  assert.deepEqual(
    v.mech.weapons.map((w) => w.name),
    ["Gauss rifle", "Machine gun", "LRM"],
  );
  assert.equal(v.missions.objectives[0].text, "Destroy the 2 radar jammers");
  assert.equal(v.missions.objectives[0].count, "0 of 2");
  assert.equal(v.missions.objectives[0].now, true);
});

test("the countdown: Satalice's launch sites show the seconds left while they are the objective now; none when the word is $FFFF", () => {
  const ram = new Uint8Array(0x10000);
  W(ram, MISSION, 0);
  W(ram, COUNTDOWN, 149);
  assert.equal(readMissions(ram, true).objectives[0].count, "149 s left");
  ram[0x4ed0] = 1; // both launch sites down: the countdown is no longer shown
  assert.equal(readMissions(ram, true).objectives[0].count, undefined);
  W(ram, MISSION, 2); // Avon: no countdown until the bomb is carried
  W(ram, COUNTDOWN, 0xffff);
  assert.equal(readMissions(ram, true).objectives[1].count, undefined);
  [0x4ed9, 0x4eda, 0x4edb, 0x4edc].forEach((at) => {
    ram[at] = 1;
  });
  W(ram, COUNTDOWN, 21);
  assert.equal(readMissions(ram, true).objectives[1].count, "21 s left");
});
