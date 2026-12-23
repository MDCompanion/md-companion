// Shining Force's panels: the roster's figures from a made-up record (no game data), and the shop
// helper's line of what an item would change for each member against what each holds now.

import { test } from "node:test";
import assert from "node:assert/strict";
import { changeLine, pagePanels } from "../companion/pagepanels.ts";
import {
  attackRange,
  COMBATANT_DATA,
  FORCE_MEMBER_FLAGS,
  FORCE_MEMBERS_DATA,
  OFF,
  readCombatants,
  readTurns,
  readViews,
} from "../panels.ts";
import type { ItemDef, Tables } from "../panels.ts";

const item = (index: number, name: string, kind: ItemDef["kind"], classes: number, adds: ItemDef["adds"], price: number): ItemDef => ({
  index,
  name,
  kind,
  classes,
  adds,
  price,
});
const items: ItemDef[] = [];
items[0] = item(0, "Medical Herb", "other", -1 >>> 0, {}, 10);
items[1] = item(1, "Short Sword", "weapon", 1 << 0, { attack: 5 }, 100);
items[2] = item(2, "Middle Sword", "weapon", 1 << 0, { attack: 8 }, 250);
items[3] = item(3, "Spear", "weapon", 1 << 1, { attack: 6 }, 150);
items[4] = item(4, "Speed Ring", "ring", -1 >>> 0, { agility: 3 }, 1000);
const tables: Tables = { items, classes: ["SDMN", "KNT"], spells: ["HEAL"] };

function ram(): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0x9c00] = 1;
  r[FORCE_MEMBER_FLAGS + 3] = 0b1001; // records 0 and 3
  r.set([0, 0, 0, 100], 0x9c8e);
  const put = (id: number, name: string, cls: number, atk: number, held: number[]) => {
    const a = FORCE_MEMBERS_DATA + id * 40;
    r.set(new TextEncoder().encode(name), a);
    r.set([cls, 1, atk, 4, 4, 6, 3, 0, 0, 12, 0, 3, 8, 8, 0, 0], a + 10);
    r.fill(0xff, a + 26, a + 34);
    r.set(held, a + 26);
  };
  put(0, "Max", 0, 6, [0x82, 0x00]); // Middle Sword equipped, a Medical Herb
  put(3, "Ken", 1, 7, [0x83]); // Spear equipped
  return r;
}

test("the roster: joined members only, with equipped items in their figures", () => {
  const v = readViews(ram(), tables);
  assert.equal(v.gold, 100);
  assert.deepEqual(
    v.members.map((m) => [m.name, m.classId, m.attack, m.hp, m.maxHp, m.items.length]),
    [
      ["Max", 0, 14, 3, 12, 2],
      ["Ken", 1, 13, 3, 12, 1],
    ],
  );
  assert.equal(readViews(new Uint8Array(0x10000), tables), OFF);
});

test("the shop helper: what an item changes, for whoever can equip it", () => {
  const members = readViews(ram(), tables).members;
  assert.equal(changeLine(items[1], members, tables), "Max -3 AT");
  assert.equal(changeLine(items[2], members, tables), "Max same");
  assert.equal(changeLine(items[3], members, tables), "Ken same");
  assert.equal(changeLine(items[4], members, tables), "Max +3 AG, Ken +3 AG");
  assert.equal(changeLine(items[0], members, tables), "");
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["roster", "shop", "map"],
  );
  assert.equal(pagePanels.quick?.panel, "roster");
});

test("turn order: the rest of the round from the game's list, skipping empty slots, none before a full round", () => {
  const r = new Uint8Array(0x10000);
  r.fill(0xff, COMBATANT_DATA, COMBATANT_DATA + 32 * 16);
  r.set([0, 1, 1], COMBATANT_DATA);
  r.set([0x80, 2, 2], COMBATANT_DATA + 16);
  const units = readCombatants(r);
  r.fill(0xff, 0x9c08, 0x9c48);
  r.set([0, 9, 1, 8, 2, 7, 0, 5], 0x9c08); // slot 2 is empty (a fallen foe)
  r[0x9c07] = 1;
  r[0xb53b] = 1;
  assert.deepEqual(readTurns(r, units), [1, 0]);
  r[0xb53b] = 0; // the list does not name the unit acting now
  assert.deepEqual(readTurns(r, units), []);
  r.fill(0, 0x9c08, 0x9c48); // the opening turn: no $FF yet
  r[0x9c07] = 0;
  assert.deepEqual(readTurns(r, units), []);
});

test("battle forecast: attack minus defence, the land effect the game reads (the slot numbered as the defence), 80% to 100%", () => {
  const r = new Uint8Array(0x10000);
  r.fill(0xff, COMBATANT_DATA, COMBATANT_DATA + 32 * 16);
  r.set([0, 2, 2, 14, 4], COMBATANT_DATA); // Max, slot 0: AT 14, DF 4
  r.set([0x80, 3, 2, 9, 6], COMBATANT_DATA + 16); // a foe, slot 1: AT 9, DF 6
  r.set([0x81, 5, 5, 9, 6], COMBATANT_DATA + 6 * 16); // slot 6, whose ground the game reads for a defence of 6
  r[0xbc53] = 8; // battle width
  r[0xacc0 + 5 * 8 + 5] = 2; // terrain number 2 under slot 6
  const rows = () => Array.from({ length: 8 }, () => new Array(16).fill(0));
  const landEffect = rows();
  landEffect[1][7] = 30;
  const t: Tables = { ...tables, moveTypes: [1, 1], landEffect, moveCost: rows(), terrainKinds: [0, 0, 7] };
  const units = readCombatants(r);
  // (14 - 6) less 30% is 5; the low roll is 80% of that.
  assert.deepEqual(attackRange(r, t, units, units[0], units[1], 8), [4, 5]);
  // No unit in slot 4 (Max's defence): the game would read an empty slot, so no figure.
  assert.equal(attackRange(r, t, units, units[1], units[0], 8), null);
  // The Land effect Tweak: the target's own square (terrain 0, no land effect) counts.
  assert.deepEqual(attackRange(r, t, units, units[0], units[1], 8, true), [6, 8]);
});
