// The scene rule, the decoder and the text capture against the real game, at the saved test
// positions. These need a ROM in the library and the positions made by the route,
// which are game data and never in the repository: without them the tests are skipped.
// They assert on structure only: scene names, counts, lengths and hashes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState as decodeFile } from "../../../machine/src/state.ts";
import { decodeState, shopList } from "../decode.ts";
import { scene, sceneRulesFit, sceneText } from "../scene.ts";
import { boxMatchesCapture, readBox, readFont } from "../screen-text.ts";
import { TextCapture } from "../text.ts";
import { positionName, romFile } from "../tools/harness.ts";
import { localPath } from "../../shared/localdata.ts";

const DEV = localPath("runtime/dev");
const SCRIPTS = resolve(import.meta.dirname, "../scripts");
const romPath = romFile();
const rom = romPath ? new Uint8Array(readFileSync(romPath)) : null;

/** What each position is: the scene it must be named as, and what the decoder must find there. */
const EXPECTED: Record<string, { scene: string; party?: number; battle?: boolean; map?: number }> = {
  opening_logo: { scene: "opening" },
  title: { scene: "title" },
  file_select_text: { scene: "file-select (text)" },
  explore_indoors: { scene: "exploring", party: 1, map: 3 },
  conversation: { scene: "conversation", party: 1 },
  menu_field: { scene: "menu (field menu)" },
  menu_member_list: { scene: "menu (member list)" },
  menu_member_status: { scene: "menu (member status)" },
  menu_item_action: { scene: "menu (item action)" },
  menu_item_member_list: { scene: "menu (item list)" },
  menu_item_list: { scene: "menu (item list)" },
  explore_town: { scene: "exploring", party: 1, map: 3 },
  explore_second_map: { scene: "exploring", party: 3, map: 19 },
  explore_outdoors: { scene: "exploring", party: 3, map: 40 },
  battle_opening_scene: { scene: "battle-map (between turns) [ally]", battle: true },
  battle_start: { scene: "battle-map (moving) [ally]", party: 3, battle: true, map: 57 },
  battle_menu: { scene: "battle-map (menu) [ally]", battle: true },
  battle_enemy_turn: { scene: "battle-map (enemy acting) [enemy]", battle: true },
  battle_ally_turn: { scene: "battle-map (moving) [ally]", battle: true },
  battle_target: { scene: "battle-map (target) [ally]", battle: true },
  battle_scene: { scene: "battle-scene", battle: true },
  battle_message: { scene: "battle-map (message)", battle: true },
  battle_won: { scene: "transition", battle: false },
  after_battle: { scene: "exploring", party: 3, battle: false, map: 57 },
  battle_lost: { scene: "transition", battle: false, map: 3 },
  after_lost_battle: { scene: "exploring", battle: false, map: 3 },
  church_text: { scene: "church (text)" },
  church_menu: { scene: "church (menu)" },
  church_save_question: { scene: "church (text)" },
  church_saved: { scene: "exploring", map: 3 },
  battle_spell_menu: { scene: "battle-map", battle: true },
  battle_retreating: { scene: "battle-map", battle: true },
  after_retreat: { scene: "exploring", battle: false, map: 3 },
  town_after_scene: { scene: "exploring", party: 3, battle: false, map: 3 },
  shop_menu: { scene: "shop", map: 3 },
  shop_buy_list: { scene: "shop (buy list)", map: 3 },
  shop_bought: { scene: "shop (text)", map: 3 },
  shop_sold: { scene: "shop (text)", map: 3 },
  shop_bought_two: { scene: "shop (text)", map: 3 },
  shop_second_list: { scene: "shop (buy list)", map: 3 },
};

function listed(): string[] {
  const names: string[] = [];
  for (const script of ["opening", "lost", "retreat", "shop"]) {
    const file = resolve(SCRIPTS, `${script}.positions.json`);
    if (existsSync(file))
      names.push(...(JSON.parse(readFileSync(file, "utf8")) as { positions: { name: string }[] }).positions.map((p) => p.name));
  }
  return names;
}

function load(name: string): Genesis {
  const m = new Genesis(rom!, { battery: true, sound: true });
  m.restore(decodeFile(new Uint8Array(readFileSync(resolve(DEV, `${positionName(name)}.state`)))) as MachineState);
  return m;
}

const ready = rom !== null && listed().length > 0 && listed().every((n) => existsSync(resolve(DEV, `${positionName(n)}.state`)));
const skip = ready ? false : "needs the ROM and the test positions (local)";

test("every listed position has an expectation, and the scene rules fit this ROM", { skip }, () => {
  assert.ok(sceneRulesFit(rom!));
  for (const name of listed()) assert.ok(EXPECTED[name], `no expectation for position ${name}`);
  assert.ok(listed().length >= 30);
});

test("the scene is named rightly at every saved position, and never unknown", { skip }, () => {
  for (const name of listed()) {
    const said = sceneText(scene(load(name)));
    assert.ok(said.startsWith(EXPECTED[name].scene), `${name}: named "${said}", expected "${EXPECTED[name].scene}"`);
    assert.ok(!said.startsWith("unknown"), `${name}: unknown`);
  }
});

test("the decoder finds the party, the map and the battle at every saved position", { skip }, () => {
  for (const name of listed()) {
    const want = EXPECTED[name];
    const state = decodeState(load(name).ram);
    if (want.party !== undefined) assert.equal(state.party.length, want.party, `${name}: party size`);
    if (want.map !== undefined) assert.equal(state.map, want.map, `${name}: map`);
    if (want.battle !== undefined) assert.equal(state.battle !== null, want.battle, `${name}: battle`);
    for (const m of state.party) {
      assert.ok(m.hp <= m.hpMax && m.hpMax > 0 && m.hpMax < 200, `${name}: member ${m.index} hit points`);
      assert.ok(m.level >= 1 && m.level < 100 && m.name.length >= 1, `${name}: member ${m.index}`);
    }
    if (state.battle) {
      assert.ok(
        state.battle.units.some((u) => u.side === "ally"),
        `${name}: allies on the field`,
      );
      for (const u of state.battle.units)
        assert.ok(u.x < state.battle.area.width && u.y < state.battle.area.height, `${name}: unit ${u.combatant} inside the battle area`);
    }
  }
  // The first battle, as it starts: three allies, six enemies of one kind, the fastest ally first.
  const battle = decodeState(load("battle_start").ram).battle!;
  assert.equal(battle.index, 1);
  assert.deepEqual([battle.units.filter((u) => u.side === "ally").length, battle.units.filter((u) => u.side === "enemy").length], [3, 6]);
  assert.equal(new Set(battle.units.filter((u) => u.side === "enemy").map((u) => u.kind)).size, 1);
  assert.equal(battle.turn!.side, "ally");
  assert.equal(battle.order.length, 9);
  // After it is won: a level gained, money found, the battle marked done.
  const after = decodeState(load("after_battle").ram);
  assert.deepEqual(after.battlesDone, [1]);
  assert.equal(after.party[0].level, 2);
  assert.ok(after.money > decodeState(load("battle_start").ram).money);
});

test("text captured from a conversation equals the text box read back from its pixels", { skip }, () => {
  const m = load("explore_indoors");
  const lines: number[][] = [];
  const capture = new TextCapture(m, (line) => lines.push(line.symbols));
  assert.ok(capture.attached);
  const font = readFont(rom!, capture.hooks!.font);
  const blank = (s: number) => capture.letters[s] === " " || s >= 0xee;
  const script = JSON.parse(readFileSync(resolve(SCRIPTS, "opening.script.json"), "utf8")) as {
    events: { at: number; hold: number; buttons: string }[];
  };
  const masks = new Map<number, number>();
  const bit: Record<string, number> = { Up: 1, Down: 2, Left: 4, Right: 8, B: 16, C: 32, A: 64, Start: 128 };
  for (const e of script.events)
    for (let f = e.at; f < e.at + e.hold; f++)
      masks.set(
        f,
        e.buttons.split("+").reduce((v, b) => v | bit[b], 0),
      );
  let checked = 0;
  let agreed = 0;
  let waiting = false;
  // From the first control to the end of the first scripted conversation and a little beyond.
  while (m.frame < 3200) {
    m.setButtons(0, masks.get(m.frame) ?? 0);
    m.runFrame();
    const boxOpen = ((m.ram[0xaf6c] << 8) | m.ram[0xaf6d]) !== 0;
    const now =
      boxOpen &&
      capture.open !== null &&
      capture.open.symbols.length > 0 &&
      [0xf7, 0xfa].includes(capture.open.symbols[capture.open.symbols.length - 1]);
    if (now && !waiting) {
      checked++;
      const shown = [...lines.flat(), ...capture.open!.symbols];
      const box = readBox(m.ram, font);
      if (box.unreadable === 0 && boxMatchesCapture(box.lines, shown.slice(shown.lastIndexOf(0xfb) + 1), blank)) agreed++;
    }
    waiting = now;
  }
  assert.ok(checked >= 2, `waits checked: ${checked}`);
  assert.equal(agreed, checked);
  assert.ok(lines.length >= 2);
  assert.equal(capture.started, capture.finished);
});

test("the shop's index and its stock are read at both keepers' buy lists", { skip }, () => {
  const first = shopList(load("shop_buy_list").ram);
  const second = shopList(load("shop_second_list").ram);
  assert.equal(first.shop, 0);
  assert.equal(first.items.length, 5);
  assert.equal(second.shop, 15);
  assert.equal(second.items.length, 4);
  // Money moves by the prices: one bought, sold back at three quarters, two of another bought.
  assert.deepEqual(
    ["shop_buy_list", "shop_bought", "shop_sold", "shop_bought_two"].map((n) => decodeState(load(n).ram).money),
    [420, 280, 385, 145],
  );
});
