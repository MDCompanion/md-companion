// The readers behind the second screen: unpacking, the forecast sums, and what the ROM and a saved
// battle give (those skip without the local ROM and positions).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { unpackKosinski } from "../../shared/kosinski.ts";
import { u16 } from "../../shared/bytes.ts";
import { abilityWords, damage, healing } from "../abilities.ts";
import { battleOf } from "../battle.ts";
import { areasOf, doorsOf, mapHeader } from "../doors.ts";
import { tablesFit, techAt, techName } from "../romdata.ts";
import { bagOf, combosOf, sheetsOf } from "../sheets.ts";
import { loadRom } from "../tools/sweep.ts";
import { PS4PanelObserver } from "../artmap.ts";
import { choices, displayGuidance } from "../guidance.ts";
import { playerSettings } from "../../../player/settings.ts";
import { NO_GAME } from "../../../machine/src/game.ts";
import { questsHtml } from "../companion/questspanel.ts";
import { BAG } from "../sheets.ts";

test("Kosinski: plain bytes, a short copy and the end mark", () => {
  // Flags 1,1 (two plain bytes), 0,0 + count bits 1,0 (copy 4 from 2 back), 0,1 + end mark.
  const packed = Uint8Array.from([0x93, 0x00, 0x41, 0x42, 0xfe, 0x00, 0xf0, 0x00]);
  assert.deepEqual(Array.from(unpackKosinski(packed, 0)!), [0x41, 0x42, 0x41, 0x42, 0x41, 0x42]);
  assert.equal(unpackKosinski(packed.subarray(0, 5), 0), null, "data that runs off the end");
});

test("the damage and healing sums give a low, middle and high result", () => {
  // Attack 40, power 0, weakness 2 (as usual), defence 10: ((roll + 8) * 40 >> 6) + 40, halved by the weakness, less 10.
  assert.deepEqual(damage(40, 0, 2, 10), { low: 12, middle: 30, high: 47 });
  assert.equal(damage(40, 0, 0, 10).high, 1, "an immune target still shows the floor of 1");
  assert.deepEqual(healing(20, 10), { low: 21, middle: 30, high: 38 });
  assert.equal(abilityWords({ effect: 1, cost: 3, target: 1, where: 1, power: 24, against: 7, element: 3 }), "Fire damage, one enemy");
});

const rom = loadRom();
const noRom = rom && tablesFit(rom) ? false : "no ROM: local/config.json or the ROM it names is absent";
function position(name: string): Uint8Array | null {
  const path = localPath(`runtime/dev/${name}.state`);
  if (!rom || !existsSync(path)) return null;
  const m = new Genesis(rom);
  const s = decodeState(readFileSync(path)) as { machine?: unknown };
  m.restore((s.machine ?? s) as Parameters<Genesis["restore"]>[0]);
  return m.ram;
}

test("IV's independent display choices persist and invalid settings fall back safely", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
  });
  const open = () =>
    playerSettings({
      game: NO_GAME,
      place: { extraSettings: displayGuidance.map((s) => ({ ...s, page: "second" as const })) },
      query: new URLSearchParams(),
    });
  try {
    const p = open();
    assert.deepEqual(choices, { quests: "journal", guidance: "off", abilities: "learned" });
    p.remember("phantasy-star-4.quests", "off");
    p.remember("phantasy-star-4.guidance", "full");
    p.remember("phantasy-star-4.abilities", "ready");
    open();
    assert.deepEqual(choices, { quests: "off", guidance: "full", abilities: "ready" });
    p.remember("phantasy-star-4.guidance", "bad");
    open();
    assert.equal(choices.guidance, "off");
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
    for (const row of displayGuidance) row.changed(row.normal);
  }
});

test("first visit, story, battle and returning from a full guide all hide unearned detail", { skip: noRom }, () => {
  const start = position("town");
  const battle = position("ps4_battle_field");
  const story = position("opening_text");
  if (!start || !battle || !story) return;
  const obs = new PS4PanelObserver(rom);
  const view = (ram: Uint8Array) => {
    obs.take(1, ram, []);
    return obs.views();
  };
  const size = { width: 1280, height: 960, mm: 8 };
  const [jobs, guide, arts] = displayGuidance;
  try {
    for (const ram of [start, story, battle]) {
      const v = view(ram);
      assert.equal(v.goal, undefined);
      assert.equal(questsHtml(v.more!, size), "");
      assert.deepEqual(v.more!.doors, []);
      assert.deepEqual(v.more!.combos, []);
      assert.ok(v.more!.sheets.every((s) => !s.learns.length));
      assert.doesNotMatch(JSON.stringify(v), /Ranch Owner|Find Alys|Firestorm|Tinkerbell|Aiedo|Principal/);
    }
    assert.deepEqual(view(battle).more!.battle!.combos, []);
    jobs!.changed("off");
    guide!.changed("next");
    assert.ok(view(start).goal);
    assert.deepEqual(obs.views().more!.doors, []);
    guide!.changed("full");
    assert.ok(obs.views().more!.doors.length);
    assert.equal(questsHtml(obs.views().more!, size), "");
    jobs!.changed("full");
    guide!.changed("off");
    assert.match(questsHtml(obs.views().more!, size), /Ranch Owner/);
    assert.equal(obs.views().goal, undefined);
    arts!.changed("all");
    assert.ok(obs.views().more!.sheets[0]!.learns.length);
    assert.equal(view(battle).more!.battle!.combos.length, 14);
    arts!.changed("ready");
    assert.deepEqual(
      obs.views().more!.combos,
      combosOf(rom!, battle).filter((c) => c.ready),
    );
    jobs!.changed("journal");
    assert.equal(questsHtml(view(start).more!, size), "");
    const bag = new Uint8Array(0x10000);
    bag[BAG] = 145;
    assert.doesNotMatch(JSON.stringify(bagOf(rom!, bag, false)), /Rocky|guild/i);
    assert.match(JSON.stringify(bagOf(rom!, bag)), /Rocky/);
  } finally {
    for (const row of displayGuidance) row.changed(row.normal);
  }
});

test("the ROM's tables: a technique's name and figures", { skip: noRom }, () => {
  assert.equal(techName(rom!, 1), "Foi");
  assert.equal(techName(rom!, 4), "Wat");
  assert.deepEqual(techAt(rom!, 1), { effect: 1, cost: 3, target: 1, where: 1, power: 24, against: 7, element: 3 });
});

test("a town's ways out and walkable areas come from its header", { skip: noRom }, () => {
  const ram = position("ps4map_town");
  if (!ram) return;
  const map = u16(ram, 0xec28);
  assert.deepEqual(mapHeader(rom!, map)!.sizes, [32, 32, 32, 32]);
  const areas = areasOf(rom!, map)!;
  assert.deepEqual([areas.width, areas.height], [64, 64]);
  const doors = doorsOf(rom!, map);
  assert.equal(doors.length, 7);
  assert.equal(doors[0]!.edge, "bottom", "the town's way out to the field is its bottom edge");
  assert.equal(doors[0]!.to, 0);
});

test("a saved battle: the party's sheets, the bag, the combinations and the enemies", { skip: noRom }, () => {
  const ram = position("ps4_battle_field");
  if (!ram) return;
  assert.deepEqual(
    sheetsOf(rom!, ram, null).map((s) => s.name),
    ["Alys", "Chaz", "Hahn"],
  );
  assert.equal(bagOf(rom!, ram).meseta, 1014);
  assert.equal(combosOf(rom!, ram).length, 14);
  const view = battleOf(rom!, ram);
  assert.deepEqual(
    view.foes.map((f) => [f.name, f.hp, f.hpMax]),
    [
      ["Monsterfly", 20, 20],
      ["Monsterfly", 20, 20],
      ["Crawler", 30, 30],
    ],
  );
  assert.equal(view.party.length, 3);
  assert.equal(view.fighting, false);
  assert.ok(view.reward.exp > 0 && view.reward.meseta > 0);
  // After a round the asked slot stays at 5; with the menu open again nobody is fighting, and the old commands are gone.
  const later = ram.slice();
  later.set([0, 5, 0, 2], 0x4106);
  const menu = battleOf(rom!, later);
  assert.equal(menu.fighting, false);
  assert.ok(menu.party.every((m) => m.command === ""));
  later.set([0, 5, 0, 0], 0x4106);
  assert.equal(battleOf(rom!, later).fighting, true);
});
