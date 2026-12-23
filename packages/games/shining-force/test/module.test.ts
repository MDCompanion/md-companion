// Shining Force: the module has a wide view and is known by the verified file only; and, with a local
// game file and the saved state at the start of Battle 1 (skipped without them), the ROM's tables
// and work RAM read as the game holds them there.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { battleReady } from "../bot/play.ts";
import { game } from "../module.ts";
import { readCombatants, readTables, readViews } from "../panels.ts";

test("the module is listed, has a wide view and knows only the verified file", () => {
  assert.ok(GAMES.some((k) => k.game.id === "shining-force" && k.pagePanels));
  assert.equal(game.title, "Shining Force");
  assert.equal(typeof game.wideView, "function");
  // Another file with the same header serial is not taken for this game: the panels' addresses were checked on the verified one.
  const rom = new Uint8Array(0x180000);
  rom.set(new TextEncoder().encode("SEGA GENESIS    "), 0x100);
  rom.set(new TextEncoder().encode("GM MK-1312 -00"), 0x180);
  assert.notEqual(game.identify(rom).support, "supported");
});

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
const battle1 = localPath("states/shining-force/battle1.state");

test("the ROM's tables: item, class and spell names, equip figures and prices", { skip: !romFile ? "no Shining Force ROM" : false }, () => {
  const t = readTables(cartridgeImage(new Uint8Array(readFileSync(romFile!))))!;
  assert.equal(t.items.length, 63);
  assert.deepEqual(
    [29, 30, 45, 53, 10].map((i) => [t.items[i].name, t.items[i].kind, t.items[i].adds, t.items[i].price]),
    [
      ["Short Sword", "weapon", { attack: 5 }, 100],
      ["Middle Sword", "weapon", { attack: 8 }, 250],
      ["Spear", "weapon", { attack: 6 }, 150],
      ["Wooden Staff", "weapon", { attack: 4 }, 80],
      ["Power Ring", "ring", { attack: 4 }, 1000],
    ],
  );
  assert.deepEqual(t.classes.slice(0, 8), ["SDMN", "KNT", "WARR", "SKNT", "MAGE", "MONK", "HEAL", "ACHR"]);
  assert.deepEqual([t.spells[0], t.spells[9], t.spells[13]], ["HEAL", "BLAZE", "EGRESS"]);
  assert.equal(readTables(new Uint8Array(0x30000)), null);
});

test("the start of Battle 1: the Force, coins and combatants are the game's own", {
  skip: !romFile ? "no Shining Force ROM" : !existsSync(battle1) ? "no saved state battle1" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { sound: true, battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(battle1))) as never);
  m.runFrame();
  assert.ok(battleReady(m.ram));
  const views = readViews(m.ram, readTables(rom));
  assert.equal(views.gold, 100);
  assert.deepEqual(
    views.members.map((p) => [p.name, views.classes![p.classId], p.level, p.attack]),
    [
      ["Max", "SDMN", 1, 14],
      ["Ken", "KNT", 1, 13],
      ["Luke", "WARR", 1, 14],
      ["Tao", "MAGE", 1, 8],
      ["Lowe", "HEAL", 1, 10],
      ["Hans", "ACHR", 1, 14],
    ],
  );
  // Attack with the equipped weapon is the combatant table's, which the battle uses.
  const units = readCombatants(m.ram);
  for (const p of views.members) assert.equal(units.find((u) => !u.enemy && u.entity === p.id)?.attack, p.attack, p.name);
  assert.equal(units.filter((u) => u.enemy).length, 8);
  const max = views.members[0];
  assert.deepEqual(max.items, [{ item: 30, equipped: true }]);
  assert.deepEqual(
    max.spells.map((s) => [views.spells![s.spell], s.level]),
    [["EGRESS", 1]],
  );
});
