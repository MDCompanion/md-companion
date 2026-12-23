// SPOILERS: the local saved position (skipped without it) has the full title-code inventory in a
// Fire Shrine room. These checks use the documented menu controls from Sega's instruction manual,
// with no RAM writes to the running machine.
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { HP, HP_MAX, SP, SP_MAX, SPIRITS_MET, COMPANION, MISC, WEAPONS, WEAPON_CHOSEN, ROOM } from "../panels.ts";
import { readInventory, ITEM_CURSOR } from "../inventory.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { spiritCards } from "../spirits.ts";
import { BUILDS } from "../builds.ts";
import { romOf } from "./builds.ts";
import { liveMenus } from "./livemenus.ts";

const word = (ram: Uint8Array, at: number, value: number) => {
  ram[at] = value >>> 8;
  ram[at + 1] = value;
};

test("recovery uses the game's word shifts, clamps gains, and tests availability separately", () => {
  const ram = new Uint8Array(0x10000);
  word(ram, HP, 20);
  word(ram, HP_MAX, 103);
  word(ram, SP, 97);
  word(ram, SP_MAX, 103);
  ram.set([0x28, 0, 0x28, 0, 0x1a, 0, 0x22, 0], MISC);
  ram.set([1, 255, 3, 12], WEAPONS);
  ram[WEAPON_CHOSEN] = 1;
  ram[SPIRITS_MET] = 1;
  const read = () => readInventory(ram, [], "items");
  const inventory = read();
  assert.equal(inventory.items[0].copies, 2);
  assert.equal(inventory.items.length, 4);
  // floor(103/2) + floor(103/4) = 76, not floor(3*103/4) = 77.
  assert.deepEqual(
    inventory.items[0].recovery.map((r) => [r.resource, r.gain, r.excess, r.after]),
    [
      ["HP", 76, 0, 96],
      ["SP", 6, 70, 103],
    ],
  );
  assert.equal(inventory.items[2].unavailable, null);
  assert.equal(inventory.weapons[0].uses, null);
  assert.equal(inventory.weapons[1].equipped, true);
  word(ram, COMPANION, 0x18);
  assert.match(read().items[2].unavailable!, /Dismiss/);
  word(ram, SP, 103);
  assert.equal(read().items[3].unavailable, "Already full");
  word(ram, ROOM, 0x1000);
  assert.match(read().items[0].unavailable!, /here/);
});

const us = romOf(BUILDS[0]);
const state = localPath("states/beyond-oasis/fight.state");
const spiritState = localPath("states/beyond-oasis/spirit.state");
const skip = !us || !existsSync(state) || !existsSync(spiritState) ? "needs the US cartridge and fight position" : false;

const live = (position = state) => liveMenus(us!, decodeState(new Uint8Array(readFileSync(position))) as MachineState);

test("the live item cursor follows direct and ordinary pause menus, cancel and loaded menu states", { skip }, () => {
  const { m, view, tap, step, watch } = live();
  assert.equal(view().inventory?.menu, null);
  tap("Z");
  assert.equal(view().inventory?.menu, "items");
  assert.equal(pagePanels.follow!(view()), "items");
  assert.equal(view().inventory?.selected, 0);
  tap("Down");
  assert.equal(view().inventory?.selected, 4);
  assert.equal(m.ram[ITEM_CURSOR], 4);
  const selected = view().inventory!.items.find((i) => i.slot === 4)!;
  assert.equal(selected.id, 0x1e);
  assert.deepEqual(
    selected.recovery.map((r) => [r.gain, r.excess, r.after]),
    [[68, 2, 280]],
  );
  const capture = encodeState(m.snapshot());
  tap("A");
  assert.equal(view().inventory?.menu, null);
  assert.equal(pagePanels.follow!(view()), null);
  m.restore(decodeState(capture) as MachineState);
  watch.reset();
  step(2);
  assert.equal(view().inventory?.selected, 4);
  tap("A");
  const ordinary = live(spiritState);
  assert.equal(ordinary.view().inventory?.menu, null);
  ordinary.tap("Start");
  assert.equal(ordinary.view().inventory?.menu, null);
  ordinary.tap("Down");
  ordinary.tap("B");
  assert.equal(ordinary.view().inventory?.menu, "items");
  ordinary.tap("Right");
  assert.equal(ordinary.view().inventory?.selected, 1);
  ordinary.tap("A");
  assert.equal(ordinary.view().inventory?.menu, null);
  assert.deepEqual(ordinary.menuEvents, ["", "items", ""], "cursor movement never reports a false exit");
});

test("using the highlighted food consumes its slot and adds the precise predicted HP", { skip }, () => {
  const { m, tap, view } = live();
  tap("Z");
  tap("Down");
  const before = view().inventory!;
  const chosen = before.items.find((i) => i.slot === before.selected)!;
  const hp = chosen.recovery[0];
  assert.equal(chosen.id, 0x1e);
  assert.equal(hp.before, 212);
  assert.equal(hp.gain, 68);
  tap("B");
  assert.equal(u16(m.ram, HP), hp.after);
  assert.equal(m.ram[MISC + chosen.slot * 2], 0);
  assert.equal(view().inventory?.menu, null);
  assert.equal(view().inventory?.items.length, before.items.length - 1);
});

test("the weapon cursor compares the actual slot and the chosen weapon changes after B", { skip }, () => {
  const { m, view, tap } = live();
  tap("Y");
  assert.equal(view().inventory?.menu, "weapons");
  assert.equal(view().inventory?.selected, 0);
  tap("Right");
  const selected = view().inventory!.weapons.find((w) => w.slot === 1)!;
  assert.equal(selected.id, 5);
  assert.equal(selected.uses, 254);
  assert.equal(selected.equipped, false);
  tap("B");
  assert.equal(m.ram[WEAPON_CHOSEN], 1);
  assert.equal(view().inventory?.menu, null);
  assert.equal(view().inventory!.weapons.find((w) => w.equipped)?.id, selected.id);
});

test("the spirit reference only shows earned commands and flags insufficient SP", { skip }, () => {
  const { m, view, tap, step } = live();
  tap("Z");
  const call = view().inventory!.items[0];
  assert.equal(call.id, 0x1a);
  tap("B");
  step(200);
  assert.equal(u16(m.ram, COMPANION), 0x18);
  assert.equal(m.ram[MISC], 0);
  const status = view().status!;
  const active = spiritCards(status).find((card) => card.active)!;
  assert.equal(active.name, status.spirit);
  assert.ok(active.commands[0].cost);
  assert.equal(spiritCards({ ...status, met: [], spirit: null }).length, 0);
  assert.equal(spiritCards({ ...status, sp: 5 })[0].commands[0].low, true);
  // Five double-taps heal Ali and spend the known 20 SP per action, with normal drain.
  for (let i = 0; i < 5; i++) {
    step(3, "A");
    step(3);
    step(3, "A");
    step(120);
  }
  tap("Z");
  tap("Down");
  tap("Down");
  const quarter = view().inventory!.items.find((entry) => entry.slot === 8)!;
  assert.equal(quarter.id, 0x22);
  assert.deepEqual(
    quarter.recovery.map((r) => [r.before, r.max, r.gain, r.after]),
    [[156, 265, 66, 222]],
  );
  tap("B");
  assert.equal(u16(m.ram, SP), 222);
  assert.equal(m.ram[MISC + quarter.slot * 2], 0);
});

test("a bow shot actually reduces the displayed remaining uses", { skip }, () => {
  const { m, view, tap, step } = live(spiritState);
  tap("Y");
  tap("Right");
  tap("Right");
  const selected = view().inventory!.weapons.find((w) => w.slot === 2)!;
  assert.equal(selected.uses, 254);
  tap("B");
  step(60);
  tap("B");
  step(60);
  assert.equal(m.ram[WEAPONS + 5], 253);
  assert.equal(view().inventory!.weapons.find((w) => w.equipped)?.uses, 253);
});

test("combined recovery forecasts both bars independently and matches use", { skip }, () => {
  const { m, view, tap, step } = live();
  tap("Z");
  tap("B");
  step(200);
  for (let attempt = 0; attempt < 20 && view().inventory?.menu !== "items"; attempt++) tap("Z");
  assert.equal(view().inventory?.menu, "items");
  tap("Up");
  tap("Right");
  tap("Right");
  assert.equal(view().inventory?.selected, 14);
  const selected = view().inventory!.items.find((item) => item.slot === 14)!;
  assert.equal(selected.id, 0x28);
  assert.equal(view().inventory?.dyttoHealAvailable, true);
  assert.equal(selected.recovery.length, 2);
  const [hp, sp] = selected.recovery;
  assert.ok(hp.gain > 0 && sp.gain > 0);
  tap("B");
  assert.deepEqual([u16(m.ram, HP), u16(m.ram, SP)], [hp.after, sp.after]);
});
