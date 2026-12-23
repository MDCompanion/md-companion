import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { helperBox } from "../../shared/rowhelper.ts";
import { helperLines } from "../companion/shophelper.ts";
import { shopPlace, shopShade, shopView } from "../shop.ts";
import { loadRom } from "../tools/sweep.ts";

const rom = loadRom();
const file = (name: string) => localPath("states/phantasy-star-4/" + name + ".state");
function at(name: string) {
  const machine = new Genesis(rom!, { sound: true, battery: true });
  machine.restore(decodeState(new Uint8Array(readFileSync(file(name)))) as MachineState);
  const ram = machine.ram;
  const view = () => shopView(ram, rom);
  function press(button: string, wait = 16) {
    machine.setButtons(0, buttonMask(button));
    machine.runFrame();
    machine.runFrame();
    machine.setButtons(0, 0);
    for (let i = 0; i < wait; i++) machine.runFrame();
  }
  return { ram, view, press };
}

test("a made-up offer uses the right hand, includes losses and rejects unrelated windows or revisions", () => {
  const r = new Uint8Array(65536),
    cart = new Uint8Array(0x300000);
  const mem = new DataView(r.buffer),
    data = new DataView(cart.buffer);
  mem.setUint16(0xef00, 12);
  mem.setUint16(0xec20, 24);
  mem.setUint32(0xec94, 0x69448);
  mem.setUint16(0xec90, 8);
  r[0xec9b] = 1;
  mem.setUint32(0xe3f0, 0x681a4);
  mem.setUint16(0xe3f4, 1);
  mem.setUint16(0xe3f8, 50);
  data.setUint16(0x18c, 0x3030);
  data.setUint32(0x650ea, 0x2aafb4);
  data.setUint32(0x65140, 0x2a8e28);
  cart.set([1, 255], 0x681a4);
  cart.set([1, 254, 2, 254, 3, 254], 0x2aafb4);
  const a = 0x2a8e28;
  data.setUint16(a + 20, 50);
  cart[a + 10] = 1;
  cart[a + 15] = 2;
  cart[a + 22 + 15] = 5;
  cart[a + 44 + 16] = 4;
  r.set([0, 255], 0xf40a);
  r.set([2, 2, 0, 0], 0xf54c);
  r[0xf518] = 10;
  const view = () => shopView(r, cart)!;
  assert.equal(view().affordable, false);
  assert.equal(view().members[0].canUse, false);
  cart[a + 9] = 1;
  assert.equal(view().members[0].slot, "Right");
  assert.deepEqual(view().members[0].changes, [{ stat: "ATK", now: 20, after: 17, difference: -3 }]);
  r[0xf54d] = 3;
  cart[a + 10] = 3;
  assert.deepEqual(view().members[0].replaces, ["B", "C"]);
  assert.deepEqual(
    view().members[0].changes.map((c) => c.difference),
    [-3, -4],
  );
  cart[a + 10] = 5;
  cart[a + 22 + 10] = 4;
  r[0xf54d] = 0;
  assert.deepEqual(view().members[0].replaces, ["B"]);
  cart[a + 12] = 255;
  r[0xf51b] = 8;
  assert.equal(view().members[0].changes.find((c) => c.stat === "MDF")?.after, 7);
  r[0xec9b] = 0;
  assert.equal(view(), null);
  r[0xec9b] = 1;
  cart[0x65140]++;
  assert.equal(view(), null);
});

for (const [state, person, slot] of [
  ["krup-weapon", 2, 2],
  ["mile-weapon", 1, 0],
] as const) {
  test(state + " purchase and Equip agree with every predicted change", { skip: !rom || !existsSync(file(state)) }, () => {
    const { ram, view, press } = at(state);
    if (state === "mile-weapon") {
      const first = view()!.members[1];
      assert.equal(first.slot, "Right");
      assert.ok(first.changes.some((c) => c.difference < 0));
      press("Down");
      press("Down");
    } else {
      assert.deepEqual(
        view()!.members.map((m) => m.canUse),
        [false, false, true, true],
      );
      assert.equal(view()!.members[3].equipped, true);
      assert.equal(view()!.worn, 1);
    }
    const offer = view()!,
      predicted = offer.members[person];
    assert.equal(offer.id, state === "krup-weapon" ? 15 : 8);
    assert.ok(predicted.changes.length);
    press("C", 160);
    press("C", 150);
    assert.equal(u32(ram, 0xf438), offer.meseta - offer.price);
    assert.ok(ram.subarray(0xf410, 0xf438).includes(offer.id));
    for (let i = 0; i < 4; i++) press("B", 140);
    assert.equal(view(), null);
    press("A", 95);
    for (let i = 0; i < 3; i++) press("Down");
    press("C", 80);
    for (let i = 0; i < person; i++) press("Down");
    press("C", 80);
    const base = 0xf500 + 128 * ram[0xf40a + person];
    assert.equal(ram[0xe300 + slot], offer.id);
    const offsets: Record<string, number> = { STR: 25, MNT: 28, AGI: 31, DEX: 34, ATK: 36, DEF: 40, MDF: 44 };
    function check() {
      for (const c of predicted.changes) {
        const offset = offsets[c.stat];
        assert.equal(offset < 36 ? ram[base + offset] : u16(ram, base + offset), c.after, c.stat);
      }
    }
    check();
    press("C", 60);
    press("B", 80);
    assert.equal(ram[base + 76 + slot], offer.id);
    if (state === "mile-weapon") assert.equal(ram[base + 77], 0);
    check();
  });
}

test("each Buy size and each Sell page match the cartridge window table", { skip: !rom }, () => {
  const ram = new Uint8Array(65536);
  const mem = new DataView(ram.buffer);
  mem.setUint16(0xef00, 12);
  mem.setUint16(0xec20, 24);
  mem.setUint32(0xec94, 0x69448);
  ram[0xec9b] = 1;
  for (let win = 7; win <= 52; win++) {
    const rows = rom![0x69448 + 8 * win + 1] / 2;
    mem.setUint16(0xec90, win);
    if (win < 13) mem.setUint16(0xe3f4, rows);
    else {
      ram[0xec9f] = 1;
      const page = rom![0x69448 + 8 * win + 2] - 18;
      mem.setUint16(0xe3e2, page);
      mem.setUint16(0xe3e4, rows - 1);
      mem.setUint16(0xe3e6, page);
    }
    ram[0xeca0] = rows - 1;
    assert.ok(shopPlace(ram, rom), "window " + win);
    ram[0xeca0] = rows;
    assert.equal(shopPlace(ram, rom), null);
  }
});

for (const [state, length] of [
  ["piata-item", 1],
  ["krup-item", 4],
  ["mile-weapon", 5],
  ["tonoe-weapon", 6],
] as const) {
  test(state + " follows every Buy row", { skip: !rom || !existsSync(file(state)) }, () => {
    const { ram, view, press } = at(state);
    const list = u32(ram, 0xe3f0);
    assert.equal(u16(ram, 0xe3f4), length);
    for (let row = 0; row < length; row++) {
      if (row) press("Down");
      const offer = view()!;
      assert.equal(offer.selling, false);
      assert.equal(offer.id, rom![list + row]);
      assert.equal(offer.price, u16(ram, 0xe3f8));
      const place = shopPlace(ram, rom)!;
      assert.equal(place.list.height, 16 * (length + 1));
      assert.equal(place.row.y, 56 + 16 * row);
    }
    press("B", 160);
    assert.equal(view(), null);
    assert.equal(shopPlace(ram, rom), null);
  });
}

test("Sell follows a full page, a single last item and the return", { skip: !rom || !existsSync(file("krup-sell")) }, () => {
  const { ram, view, press } = at("krup-sell");
  function check(page: number, row: number, rows: number) {
    const offer = view()!;
    assert.ok(offer.selling);
    assert.equal(offer.id, ram[0xf410 + 8 * page + row]);
    const place = shopPlace(ram, rom)!;
    assert.equal(place.list.height, 16 * (rows + 1));
    assert.equal(place.row.x, 8 * (19 + page));
    assert.equal(place.row.y, 24 + 16 * row);
  }
  check(0, 0, 8);
  for (let row = 1; row < 8; row++) {
    press("Down");
    check(0, row, 8);
  }
  press("Right", 150);
  check(1, 0, 1);
  press("Left", 150);
  check(0, 0, 8);
});

test("Krup item cursor, exit and sell quote", { skip: !rom || !existsSync(file("krup-item")) }, () => {
  const { view, press, ram } = at("krup-item");
  assert.equal(view()!.members.length, 0);
  assert.ok(view()!.effect);
  press("Down");
  const buy = view()!;
  assert.equal(buy.carried, 2);
  press("B", 160);
  assert.equal(view(), null);
  press("Down");
  press("C", 160);
  const sell = view()!;
  assert.ok(sell.selling);
  assert.equal(sell.id, buy.id);
  assert.equal(sell.price, buy.price >>> 1);
  press("C", 130);
  assert.equal(u16(ram, 0xe3f8), sell.price);
});

test("the game's gain and loss colours count only when clearly green or red and readable", () => {
  // Krup and Mile shops: palette entries 39 and 44.
  assert.equal(shopShade([34, 204, 34], "good"), "rgb(34,204,34)");
  assert.equal(shopShade([238, 34, 102], "bad"), "rgb(238,34,102)");
  // The same entries in battle: a dull green and black.
  assert.equal(shopShade([68, 102, 68], "good"), undefined);
  assert.equal(shopShade([0, 0, 0], "bad"), undefined);
  assert.equal(shopShade([0, 0, 0], "good"), undefined);
  // A grey, and bright colours of the wrong hue.
  assert.equal(shopShade([170, 170, 170], "good"), undefined);
  assert.equal(shopShade([170, 170, 170], "bad"), undefined);
  assert.equal(shopShade([238, 204, 34], "good"), undefined);
  assert.equal(shopShade([34, 204, 34], "bad"), undefined);
  assert.equal(shopShade([68, 204, 204], "bad"), undefined);
});

test("the shop helper's row is where the game draws the highlighted item, and lists only who can equip it", () => {
  for (const state of ["krup-weapon", "krup-item", "mile-weapon"]) {
    if (!rom || !existsSync(file(state))) continue;
    const machine = new Genesis(rom, { render: true });
    machine.restore(decodeState(new Uint8Array(readFileSync(file(state)))) as MachineState);
    for (let frame = 0; frame < 3; frame++) machine.runFrame();
    const place = shopPlace(machine.ram, rom)!;
    const row = machine.ram[0xeca0];
    assert.deepEqual(place.row, { x: 120, y: 56 + 16 * row, width: 152, height: 8 }, state);
    // Letters in the row, none in the blank line under it.
    const { pixels, outWidth } = machine.renderer!;
    const lit = (y: number) =>
      pixels
        .subarray(y * outWidth + place.row.x, y * outWidth + place.row.x + place.row.width)
        .some((v) => (v & 255) + ((v >> 8) & 255) + ((v >> 16) & 255) > 600);
    assert.ok(lit(place.row.y + 2), state);
    assert.ok(!lit(place.row.y + 12), state);
    const shop = shopView(machine.ram, rom)!;
    const picture = { left: 188.5, top: 0, width: 1543, height: 1080, gamePx: 1543 / 320 };
    const box = helperBox({ picture, place, screen: { width: 1920, height: 1080 }, dpr: 1 })!;
    assert.equal(box.form, "tall", state);
    assert.ok(box.left > picture.left + picture.width, state);
    if (state === "krup-weapon")
      assert.deepEqual(helperLines(shop), [
        {
          name: "Hahn",
          notes: [
            { text: "DEF ▲+1", tone: "good" },
            { text: "MDF ▲+1", tone: "good" },
          ],
        },
        { name: "Rune", notes: [{ text: "worn", tone: "worn" }] },
      ]);
    // Goods: no member equips them, so no box.
    if (state === "krup-item") assert.deepEqual(helperLines(shop), []);
    if (state === "mile-weapon") assert.ok(helperLines(shop).length > 0);
  }
});
