// A fight in space (core/ram/combat.ts) and the Ship panel's combat lines (companion/html/ship.ts
// combatHtml). With a ROM in the library and saved fights (skipped without them): the numbers the game
// itself showed in those fights, read through the panel's own code.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { decodeGameState } from "../core/ram/decode.ts";
import type { Combat } from "../core/ram/combat.ts";
import { combatHtml } from "../companion/html/ship.ts";
import { followPanel } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { ownRomFile } from "./ownfiles.ts";

const fight: Combat = {
  look: 14,
  shields: 0,
  shieldsRaised: false,
  armor: 0,
  damage: 72,
  systems: [50, 100, 100, 100, 60, 100],
  enemies: [
    {
      type: "Scout ship",
      weapon: "Photon torpedo",
      hitPoints: 68,
      full: 70,
      destroyed: false,
      from: { x: 40, y: -20 },
      facing: null,
      picture: null,
    },
    { type: "Warship", weapon: "Lance", hitPoints: -3, full: 600, destroyed: true, from: { x: -60, y: 10 }, facing: null, picture: null },
  ],
  enemyShieldsRaised: true,
  enemyWeaponsArmed: true,
};

test("the combat lines: shown only in a fight, with each system and enemy, and the panel follows to Ship", () => {
  const view = (combat: Combat | null) => ({ state: { combat, location: { class: "hyperspace" } } }) as never;
  assert.equal(combatHtml(view(null)), "");
  assert.equal(followPanel(view(null)), "map");
  assert.equal(followPanel(view(fight)), "ship");
  const html = combatHtml(view(fight));
  assert.match(html, /<div class="k">Shields<\/div><div class="v">lowered</);
  assert.match(html, /<span>Hull<\/span><b>50<\/b>/);
  assert.match(html, /<span>Shield<\/span><b>60<\/b>/);
  assert.match(html, /<td>Scout ship<\/td><td>Photon torpedo<\/td><td>68 \/ 70<\/td>/);
  assert.match(html, /<td>Warship<\/td><td>Lance<\/td><td>destroyed<\/td>/);
  assert.match(html, /shields raised, weapons armed/);
});

// ---- local game files

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const read = (name: string) => {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(localPath("states/starflight/" + name)))) as MachineState);
  return decodeGameState(m.ram, m.rom);
};
const needs = (...names: string[]) =>
  !rom
    ? "needs a ROM in the library"
    : names.every((n) => existsSync(localPath("states/starflight/" + n)))
      ? false
      : "needs the saved fights";

test("in hyperspace with no one about there is no fight", { skip: !rom ? "needs a ROM in the library" : false }, () => {
  // The Trade Depot position is in the starport: never a fight.
  if (existsSync(localPath("states/starflight/trade_depot.state"))) assert.equal(read("trade_depot.state").combat, null);
});

test("in the saved fights: the game's own Repair and Analysis numbers, through the panel's code", {
  skip: needs("encounter.state", "fight_shields_hit.state", "fight_damaged.state"),
}, () => {
  // The encounter's start: one scout, its Analysis "scout ship, shield class 3, shields raised,
  // photon torpedo, disarmed"; our shields down, armour 80, every system at 100.
  const start = read("encounter.state").combat!;
  assert.ok(start);
  assert.equal(start.enemies.length, 1);
  // Where it is from our ship (1/64 pixels, as the game keeps it) and its sensor picture, as read from the game.
  assert.deepEqual(start.enemies[0], {
    type: "Scout ship",
    weapon: "Photon torpedo",
    hitPoints: 70,
    full: 70,
    destroyed: false,
    from: { x: -71.90625, y: -1.265625 },
    facing: 0,
    picture: 15,
  });
  assert.equal(start.enemyShieldsRaised, true);
  assert.equal(start.enemyWeaponsArmed, false);
  assert.equal(start.shieldsRaised, false);
  assert.equal(start.armor, 80);
  assert.deepEqual(start.systems, [100, 100, 100, 100, 100, 100]);
  // One hit each way: the scout 70 to 68 and armed; our raised shields 80 down to 49.
  const hit = read("fight_shields_hit.state").combat!;
  assert.equal(hit.enemies[0].hitPoints, 68);
  assert.equal(hit.enemyWeaponsArmed, true);
  assert.equal(hit.shieldsRaised, true);
  assert.equal(hit.shields, 49);
  // Shields lowered: armour gone, then Hull 50 and Shield 60 on the Repair screen; damage 8 per 10 lost.
  const hurt = read("fight_damaged.state").combat!;
  assert.equal(hurt.armor, 0);
  assert.deepEqual(hurt.systems, [50, 100, 100, 100, 60, 100]);
  assert.equal(hurt.damage, 72);
  assert.match(combatHtml({ state: { combat: hurt } } as never), /<span class="low">72<\/span>/);
});
