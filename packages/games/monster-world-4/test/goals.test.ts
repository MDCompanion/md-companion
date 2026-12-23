import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { validateGoals } from "../../shared/goals.ts";
import { localPath } from "../../shared/localdata.ts";
import { AREA_WORD, FLAG_BASE, GOALS, GoalTracker, PEPE_STAGE, evaluateMonsterWorld4Goals } from "../goals.ts";
import { observer } from "../panels.ts";
import { areaName, roomName } from "../rooms.ts";
import { room } from "../status.ts";

function memory(): PanelStore {
  const records = new Map<string, Uint8Array>();
  return {
    async get(k) {
      return records.get(k) ?? null;
    },
    async set(k, v) {
      records.set(k, v);
    },
    async keys(prefix) {
      return [...records.keys()].filter((k) => k.startsWith(prefix));
    },
  };
}

function setFlag(ram: Uint8Array, id: number): void {
  ram[FLAG_BASE + (id >> 3)] |= 1 << (id & 7);
}

function setArea(ram: Uint8Array, area: number): void {
  ram[AREA_WORD] = (area >> 8) & 0xff;
  ram[AREA_WORD + 1] = area & 0xff;
}

test("story goals validate cleanly with no cycles or missing refs", () => {
  assert.deepEqual(validateGoals(GOALS), []);
  assert.equal(GOALS[GOALS.length - 1]?.complete, null);
});

test("every playable area and key room has a real place name", () => {
  for (const area of [0, 1, 4, 5, 6, 7, 8, 10, 12, 13, 14, 15, 16, 17]) {
    assert.ok(areaName(area), `area ${area} should be named`);
    assert.ok(!roomName(area, 0).startsWith("Area "), `area ${area} room 0 should not fall back to Area number`);
    assert.ok(!roomName(area, 99).startsWith("Area "), `area ${area} fallback room should still name its area`);
  }
  assert.equal(roomName(0, 0), "Estafan Village");
  assert.equal(roomName(0, 1), "Asha’s house");
  assert.equal(roomName(0, 2), "Clifftop");
  assert.equal(roomName(0, 6), "Estafan Road · Save point");
  assert.equal(roomName(0, 8), "Grandmother’s room");
  assert.equal(roomName(1, 6), "Rapadagna · Elemental Gate Hall");
  assert.equal(roomName(1, 8), "Rapadagna · Central Square");
  assert.equal(roomName(4, 8), "Royal Palace · Throne Hall");
  assert.equal(roomName(5, 2), "Altar of Courage");
  assert.equal(roomName(12, 0), "Underground Fort · Entrance");
  assert.equal(roomName(13, 1), "Tower of Silence · Save room");
  assert.equal(roomName(14, 17), "Stream Sanctuary · Save room");
  assert.equal(roomName(15, 2), "Handera Volcano · Save room");
  assert.equal(roomName(16, 14), "Sky Castle · Save room");
  assert.equal(roomName(17, 71), "Ice Pyramid 1 · Save room");
  assert.equal(roomName(17, 28), "Ice Pyramid 2 · Save room");
  assert.equal(roomName(17, 69), "Ice Pyramid 3 · Save room");
});

const villageMini = localPath("states/monster-world-4/village-mini.state");
const grandmotherState = localPath("states/monster-world-4/grandmother.state");
const crystalMenuState = localPath("states/monster-world-4/crystal-menu.state");
const hasStates = existsSync(villageMini) && existsSync(grandmotherState);

test("opening goals tick from real saved states across Japan, fan English and Genesis Mini", { skip: !hasStates }, async () => {
  for (const name of ["village-mini", "village-japan", "village-fan"]) {
    const path = localPath(`states/monster-world-4/${name}.state`);
    if (!existsSync(path)) continue;
    const ram = (decodeState(new Uint8Array(readFileSync(path))) as MachineState).ram;
    assert.equal(room(ram)?.name, "Estafan Village");
    const v = evaluateMonsterWorld4Goals(ram);
    assert.equal(v.goals.find((g) => g.id === "father")?.state, "done");
    assert.equal(v.goals.find((g) => g.id === "father")?.doneHow, "game");
    assert.equal(v.current?.id, "mother");
  }

  const grandRam = (decodeState(new Uint8Array(readFileSync(grandmotherState))) as MachineState).ram;
  assert.equal(room(grandRam)?.name, "Grandmother’s room");
  const grandView = evaluateMonsterWorld4Goals(grandRam);
  assert.equal(grandView.done, 3);
  assert.equal(grandView.current?.id, "crystal");

  if (existsSync(crystalMenuState)) {
    const crystalRam = (decodeState(new Uint8Array(readFileSync(crystalMenuState))) as MachineState).ram;
    assert.equal(room(crystalRam)?.name, "Asha’s house");
    const crystalView = evaluateMonsterWorld4Goals(crystalRam);
    assert.equal(crystalView.done, 4);
    assert.equal(crystalView.current?.id, "raise_tower");
  }
});

test("story progression advances through all four spirits, Underground Fort and manual final step", () => {
  const ram = new Uint8Array(65536);
  ram[PEPE_STAGE] = 0xff;
  assert.equal(evaluateMonsterWorld4Goals(ram).current?.id, "father");

  for (const f of [0x110, 0x111, 0x113, 0x112, 0x3ec]) setFlag(ram, f);
  assert.equal(evaluateMonsterWorld4Goals(ram).current?.id, "tower_silence");

  setArea(ram, 1);
  assert.equal(evaluateMonsterWorld4Goals(ram).current?.id, "hatch_pepe");

  ram[PEPE_STAGE] = 1;
  assert.equal(evaluateMonsterWorld4Goals(ram).current?.id, "earth_gate");

  setFlag(ram, 0x127);
  assert.equal(evaluateMonsterWorld4Goals(ram).current?.id, "earth_spirit");

  setFlag(ram, 0x10b);
  assert.equal(evaluateMonsterWorld4Goals(ram).current?.id, "moon_gate");

  setFlag(ram, 0x128);
  setFlag(ram, 0x10c);
  setFlag(ram, 0x129);
  setFlag(ram, 0x10d);
  setFlag(ram, 0x12a);
  setFlag(ram, 0x10e);
  assert.equal(evaluateMonsterWorld4Goals(ram).current?.id, "enter_fort");

  setFlag(ram, 0x3e9);
  const beforeFinal = evaluateMonsterWorld4Goals(ram);
  assert.equal(beforeFinal.current?.id, "final_boss");
  assert.equal(beforeFinal.current?.manual, true);

  const tracker = new GoalTracker();
  assert.equal(tracker.apply({ type: "tick", id: "final_boss" }), true);
  const doneView = tracker.view(ram);
  assert.equal(doneView.current, null);
  assert.equal(doneView.done, GOALS.length);
  assert.equal(doneView.goals.find((g) => g.id === "final_boss")?.doneHow, "player");
});

test("manual ticks and hints persist across observer reloads", { skip: !hasStates }, async () => {
  const store = memory();
  const ram = (decodeState(new Uint8Array(readFileSync(villageMini))) as MachineState).ram;

  const first = await observer(store);
  first.take(1, ram, []);
  assert.equal(first.views().goals?.current?.id, "mother");
  first.act?.({ goals: { type: "hint", id: "mother" } });
  first.act?.({ goals: { type: "tick", id: "mother" } });
  assert.equal(first.views().goals?.goals.find((g) => g.id === "mother")?.hintShown, true);
  assert.equal(first.views().goals?.goals.find((g) => g.id === "mother")?.doneHow, "player");
  assert.equal(first.views().goals?.current?.id, "grandmother");

  const reopened = await observer(store);
  reopened.take(2, ram, []);
  assert.equal(reopened.views().goals?.goals.find((g) => g.id === "mother")?.doneHow, "player");
  assert.equal(reopened.views().goals?.current?.id, "grandmother");

  reopened.act?.({ goals: { type: "untick", id: "mother" } });
  assert.equal(reopened.views().goals?.current?.id, "mother");
});
