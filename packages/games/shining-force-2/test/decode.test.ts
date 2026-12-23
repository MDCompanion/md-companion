// The decoder, the scene rule and the stack reader on small invented memory images: no game
// data, no dumps. Addresses come from memory-map.ts, so a wrong address there fails here only
// where two parts of the code disagree; the proof against the real game is the
// positions test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { camera, condition, decodeState, flag, party, shopList, squareOnScreen } from "../decode.ts";
import { FLAG, MAP } from "../memory-map.ts";
import { blankRam, put16, putRecord, setFlag } from "./images.ts";
import { layoutWord, mapPlane, walkable } from "../map.ts";
import { sceneFrom, turnSide } from "../scene.ts";
import { followsCall, stackChain } from "../stack.ts";

test("progress flags count from the top bit of the first byte", () => {
  const ram = blankRam();
  setFlag(ram, 0);
  setFlag(ram, 9);
  assert.equal(ram[MAP.flags.addr], 0x80);
  assert.equal(ram[MAP.flags.addr + 1], 0x40);
  assert.ok(flag(ram, 0) && flag(ram, 9) && !flag(ram, 1));
});

test("only members whose joined flag is set are decoded, though every record is filled in", () => {
  const ram = blankRam();
  for (let n = 0; n < 30; n++) putRecord(ram, MAP.allies.addr, n, { name: `N${n}`, cls: n, level: 1 + n });
  setFlag(ram, FLAG.joined + 0);
  setFlag(ram, FLAG.joined + 2);
  setFlag(ram, FLAG.active + 0);
  const members = party(ram);
  assert.deepEqual(
    members.map((m) => m.index),
    [0, 2],
  );
  assert.equal(members[1].name, "N2");
  assert.equal(members[1].class, 2);
  assert.equal(members[0].active, true);
  assert.equal(members[1].active, false);
  assert.equal(decodeState(ram).party.length, 2);
});

test("items, spells and conditions are unpacked from their bit fields", () => {
  const ram = blankRam();
  putRecord(ram, MAP.allies.addr, 0, { name: "AB", items: [0x00c7, 0x0000, 0x8005], spells: [0x0a, 0x41], attack: 6 });
  setFlag(ram, FLAG.joined);
  const m = party(ram)[0];
  assert.deepEqual(m.items, [
    { index: 0x47, equipped: true, broken: false },
    { index: 0, equipped: false, broken: false },
    { index: 5, equipped: false, broken: true },
  ]);
  assert.deepEqual(m.spells, [
    { index: 10, level: 1 },
    { index: 1, level: 2 },
  ]);
  assert.equal(m.attack, 9);
  assert.equal(m.base.attack, 6);
  const c = condition(0x0002 | (2 << 6) | (3 << 14));
  assert.ok(c.poisoned && !c.stunned);
  assert.equal(c.asleep, 2);
  assert.equal(c.attackUp, 3);
});

test("money, storage, map and position", () => {
  const ram = blankRam();
  put16(ram, MAP.money.addr, 0x0001);
  put16(ram, MAP.money.addr + 2, 0x86a0);
  put16(ram, MAP.storageCount.addr, 2);
  ram[MAP.storage.addr] = 12;
  ram[MAP.storage.addr + 1] = 0x7e;
  ram[MAP.map.addr] = 19;
  put16(ram, MAP.entities.addr, 5 * 384 + 192);
  put16(ram, MAP.entities.addr + 2, 7 * 384);
  ram[MAP.entities.addr + 16] = 3;
  const s = decodeState(ram);
  assert.equal(s.money, 100000);
  assert.deepEqual(s.storage, [12, 0x7e]);
  assert.equal(s.map, 19);
  assert.deepEqual(s.position, { x: 5.5, y: 7, facing: 3 });
  assert.equal(s.battle, null);
});

test("the camera follows the plane the map is on, and the screen starts 8 pixels below it", () => {
  const ram = blankRam();
  put16(ram, MAP.viewA.addr, 10 * 384);
  put16(ram, MAP.viewA.addr + 2, 2 * 384);
  put16(ram, MAP.viewB.addr, 20 * 384);
  put16(ram, MAP.viewB.addr + 2, 4 * 384);
  assert.equal(mapPlane(ram), 0);
  assert.deepEqual(camera(ram), { x: 480, y: 104, plane: "B" });
  ram[MAP.mapPlane.addr] = 0xff;
  assert.deepEqual(camera(ram), { x: 240, y: 56, plane: "A" });
  assert.ok(squareOnScreen({ x: 240, y: 56 }, 10, 3));
  assert.ok(!squareOnScreen({ x: 240, y: 56 }, 9, 3));
  assert.ok(!squareOnScreen({ x: 240, y: 56 }, 21, 3));
});

test("a battle: units with side, square and whether on screen; bystanders and the unmet left out; whose turn", () => {
  const ram = blankRam();
  ram[MAP.battle.addr] = 4;
  ram.set([2, 3, 16, 20], MAP.battleArea.addr);
  setFlag(ram, FLAG.joined + 0);
  putRecord(ram, MAP.allies.addr, 0, { name: "A", hp: 7, hpMax: 12, x: 1, y: 1 });
  putRecord(ram, MAP.allies.addr, 1, { name: "B", x: 2, y: 1 }); // on the field in memory but not joined: never shown
  putRecord(ram, MAP.enemies.addr, 0, { hpMax: 5, x: 3, y: 1, type: 39 });
  putRecord(ram, MAP.enemies.addr, 1, { hpMax: 5, x: 40, y: 40, type: 40 }); // far from the camera
  putRecord(ram, MAP.enemies.addr, 2, { hpMax: 5, x: 0xff, type: 41 }); // not on the field
  putRecord(ram, MAP.enemies.addr, 30, { hpMax: 0, hp: 0, x: 4, y: 4 }); // a bystander
  ram[MAP.allyEntity.addr] = 0;
  ram.fill(0xff, MAP.enemyEntity.addr, MAP.enemyEntity.addr + 32);
  ram[MAP.enemyEntity.addr] = 3;
  ram.set([0x80, 6, 0x00, 5], MAP.turnOrder.addr);
  ram[MAP.turnPosition.addr] = 2;
  const b = decodeState(ram).battle!;
  assert.equal(b.index, 4);
  assert.deepEqual(b.area, { x: 2, y: 3, width: 16, height: 20 });
  assert.deepEqual(
    b.units.map((u) => u.combatant),
    [0x00, 0x80, 0x81],
  );
  assert.deepEqual(
    b.units.map((u) => u.side),
    ["ally", "enemy", "enemy"],
  );
  assert.deepEqual(
    b.units.map((u) => u.onScreen),
    [true, true, false],
  );
  assert.equal(b.units[1].kind, 39);
  assert.equal(b.units[1].entity, 3);
  assert.equal(b.units[0].hp, 7);
  assert.deepEqual(b.order, [0x80, 0x00]);
  assert.deepEqual(b.turn, { place: 1, combatant: 0, side: "ally" });
  assert.equal(turnSide(ram), "ally");
  assert.equal(b.cursor, null);
});

test("the shop list is the generic list with its length", () => {
  const ram = blankRam();
  ram[MAP.shop.addr] = 6;
  put16(ram, MAP.listLength.addr, 3);
  ram.set([1, 2, 0x45], MAP.list.addr);
  assert.deepEqual(shopList(ram), { shop: 6, items: [1, 2, 0x45] });
});

test("the layout: block number, flags, and which squares can be walked on", () => {
  const ram = blankRam();
  put16(ram, (64 * 3 + 5) * 2, 0xc012);
  put16(ram, (64 * 3 + 6) * 2, 0x1033);
  assert.equal(layoutWord(ram, 5, 3) & 0x3ff, 0x12);
  assert.ok(!walkable(ram, 5, 3));
  assert.ok(walkable(ram, 6, 3));
  assert.ok(!walkable(ram, -1, 0));
});

// A made-up ROM with call instructions where the scene rules expect return addresses.
function madeUpRom(): Uint8Array {
  const rom = new Uint8Array(0x100400);
  const call = (ret: number) => {
    rom[ret - 4] = 0x4e;
    rom[ret - 3] = 0xb8;
  };
  for (const a of [
    0x0075ea, 0x0075e0, 0x025874, 0x023fea, 0x023b58, 0x022e70, 0x021296, 0x01037e, 0x01838c, 0x100182, 0x00735a, 0x0005de, 0x0205c4,
  ])
    call(a);
  return rom;
}

test("return addresses are told from other values on the stack", () => {
  const rom = madeUpRom();
  assert.ok(followsCall(rom, 0x0075ea));
  assert.ok(!followsCall(rom, 0x0075ec));
  assert.ok(!followsCall(rom, 0x0075eb));
  const ram = new Uint8Array(0x10000);
  // Outermost first from the bottom: $0075EA at $FFFC, a data long, then $025874.
  ram.set([0x00, 0x00, 0x75, 0xea], 0xfffc);
  ram.set([0x12, 0x34, 0x56, 0x78], 0xfff8);
  ram.set([0x00, 0x02, 0x58, 0x74], 0xfff4);
  assert.deepEqual(stackChain(ram, rom, 0xfffffff4), [0x0075ea, 0x025874]);
  assert.deepEqual(stackChain(ram, rom, 0xfffffff8), [0x0075ea]);
  assert.deepEqual(stackChain(ram, rom, 0x00ff8000), []);
});

test("scenes from the stack and memory together, and unknown when they disagree", () => {
  const ram = blankRam();
  assert.equal(sceneFrom([0x0075ea, 0x025874], ram).kind, "exploring");
  assert.deepEqual(sceneFrom([0x0075ea, 0x025886, 0x025be2, 0x0098bc, 0x021296, 0x01037e], ram), {
    kind: "menu",
    detail: "field menu",
    turn: null,
  });
  assert.equal(sceneFrom([0x0075ea, 0x025886, 0x025be2, 0x0098bc, 0x0212c4, 0x01321c], ram).detail, "member list");
  assert.equal(sceneFrom([0x0075ea, 0x025802, 0x002a32], ram).kind, "transition");
  assert.equal(sceneFrom([0x00723e, 0x100182], ram).kind, "title");
  assert.equal(sceneFrom([0x0070ea, 0x028168], ram).kind, "opening");
  assert.equal(sceneFrom([0x00735a, 0x000574, 0x00648c], ram).kind, "file-select");
  assert.equal(sceneFrom([0x0075ea, 0x025886, 0x051042, 0x020a36, 0x01037e], ram).kind, "church");
  // A shop: the keeper's menu, the buy list on screen, and the member list chosen from in a purchase.
  assert.deepEqual(sceneFrom([0x0075ea, 0x025886, 0x025bbc, 0x0476b2, 0x051106, 0x020098, 0x01037e], ram), {
    kind: "shop",
    detail: "",
    turn: null,
  });
  assert.equal(
    sceneFrom(
      [
        0x0075ea, 0x025886, 0x025bbc, 0x0476b2, 0x051106, 0x0200de, 0x00b920, 0x000574, 0x0200d2, 0x00b920, 0x0062ce, 0x006360, 0x0005de,
        0x014832,
      ],
      ram,
    ).detail,
    "buy list",
  );
  assert.equal(
    sceneFrom(
      [0x0075ea, 0x025886, 0x025bbc, 0x0476b2, 0x051106, 0x0200d2, 0x00b920, 0x000574, 0x0200d2, 0x00b920, 0x00626a, 0x0067cc, 0x000f10],
      ram,
    ).detail,
    "",
    "the question before the list",
  );
  assert.equal(
    sceneFrom([0x0075ea, 0x025886, 0x025bbc, 0x0476b2, 0x051106, 0x02017a, 0x01321c], ram).detail,
    "buying",
    "choosing who is to have it",
  );
  // What the interrupt handler calls is not part of the scene.
  assert.equal(sceneFrom([0x0075ea, 0x025874, 0x0005de, 0x000654, 0x0205c4], ram).kind, "exploring");
  // A text window outside battle.
  put16(ram, MAP.textWindow.addr, 1);
  assert.equal(sceneFrom([0x0075ea, 0x02587c, 0x025a92, 0x04756c, 0x000574, 0x00648c], ram).kind, "conversation");
  put16(ram, MAP.textWindow.addr, 0);
  assert.equal(sceneFrom([0x0075ea, 0x02587c, 0x025a92, 0x04756c], ram).kind, "scripted");
  // The exploring loop while memory says a battle is on: not named.
  ram[MAP.battle.addr] = 1;
  assert.equal(sceneFrom([0x0075ea, 0x025874], ram).kind, "unknown");
  // The battle loop.
  ram.set([0x02, 7, 0x84, 6], MAP.turnOrder.addr);
  ram[MAP.turnPosition.addr] = 0;
  assert.deepEqual(sceneFrom([0x0075e0, 0x023b58, 0x023fea, 0x024688, 0x022e70], ram), {
    kind: "battle-map",
    detail: "moving",
    turn: "ally",
  });
  assert.equal(sceneFrom([0x0075e0, 0x023b58, 0x023fea, 0x024794, 0x01037e], ram).detail, "menu");
  assert.equal(sceneFrom([0x0075e0, 0x023b58, 0x0241ce, 0x01838c], ram).kind, "battle-scene");
  // The player's turn routine while the turn order names an enemy: not named.
  ram[MAP.turnPosition.addr] = 2;
  assert.equal(sceneFrom([0x0075e0, 0x023b58, 0x023fea, 0x024688, 0x022e70], ram).kind, "unknown");
  assert.deepEqual(sceneFrom([0x0075e0, 0x023b58, 0x023f62, 0x023550], ram), { kind: "battle-map", detail: "enemy acting", turn: "enemy" });
  assert.equal(sceneFrom([0x0075e0, 0x023d0e, 0x047cec], ram).detail, "ending");
  assert.equal(sceneFrom([0x0075e0, 0x012345], ram).kind, "unknown");
  assert.equal(sceneFrom([], ram).kind, "unknown");
  assert.equal(sceneFrom([0x123456], ram).kind, "unknown");
});
