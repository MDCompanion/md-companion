// Wonder Boy in Monster World's companion and Tweaks: the views from invented memory; the names,
// prices and stats from the ROM; the Tweaks' bytes (the public Game Genie code decoded, the gold
// table's amounts); and (with local game files and saved positions, skipped without them) a hit on
// the snake ledge with "Hearts never lost" off and on, a coin with "More gold" off and on, and the
// shop helper on the boots shop's price question and after buying.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { shionAt } from "../artmap.ts";
import { computeChecksum, readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { patchFits } from "../../../machine/src/patch.ts";
import { game } from "../module.ts";
import { GOLD_PAIRS, GOLD_TABLE, HEARTS_NEVER_LOST, QUICK_BOOTS, QUICK_TEXT, moreGold } from "../houserules.ts";
import {
  RAM,
  cheaperPrice,
  emptyKept,
  knownLayout,
  plainName,
  price,
  quarters,
  readKept,
  romName,
  statsOf,
  thingNames,
  wbObserver,
} from "../status.ts";
import { boss, iconBytes } from "../companion/guide.ts";
import { heartsText, pagePanels } from "../companion/pagepanels.ts";
import { localPath } from "../../shared/localdata.ts";
import { jp, us } from "./roms.ts";

const POSITIONS = localPath("runtime/dev");
const position = (name: string) => join(POSITIONS, name);
const have = (...names: string[]) => names.every((n) => existsSync(position(n)));

const put = (b: Uint8Array, at: number, v: number) => ((b[at] = v >> 8), (b[at + 1] = v & 0xff));
const put32 = (b: Uint8Array, at: number, v: number) => (put(b, at, v >>> 16), put(b, at + 2, v & 0xffff));

/** Decodes a Genesis Game Genie code to its address and word (the published bit layout). */
function gameGenie(code: string): { at: number; word: number } {
  const ALPHA = "ABCDEFGHJKLMNPRSTVWXYZ0123456789";
  const ORDER = "ijklmnopIJKLMNOPABCDEFGHdefghabcQRSTUVWX";
  const bits = [...code.replace("-", "")].map((c) => ALPHA.indexOf(c).toString(2).padStart(5, "0")).join("");
  const bit = new Map([...ORDER].map((k, i) => [k, bits[i]]));
  const read = (keys: string) => parseInt([...keys].map((k) => bit.get(k)).join(""), 2);
  return { at: read("ABCDEFGHIJKLMNOPQRSTUVWX"), word: read("abcdefghijklmnop") };
}

test("hearts in quarters, our own labels, the cheaper towns' price and kept records read back defensively", () => {
  assert.equal(quarters(0x0300), 12);
  assert.equal(quarters(0x02c0), 11, "two hearts and three quarters");
  assert.equal(quarters(0x0240), 9);
  assert.equal(heartsText(11, 12), "2 and 3/4 of 3");
  assert.equal(heartsText(12, 12), "3 of 3");
  assert.equal(plainName(0x03), "Sword 5");
  assert.equal(plainName(0x1f), "Boots 1");
  assert.equal(plainName(0x20), "Magic 1");
  assert.equal(cheaperPrice(30), 25);
  assert.equal(cheaperPrice(80), 66);
  assert.deepEqual(readKept(null), emptyKept());
  assert.deepEqual(readKept({ visited: { 1: [0, 2, "x", -1] }, shops: { 2: [0x1d, 999] } }), {
    visited: { 1: [0, 2] },
    shops: { 2: [0x1d] },
  });
});

test("with no ROM of a known layout the panels say so; on the title and in the demo there is no game", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(wbObserver(null, emptyKept())(ram).on, false);
  assert.equal(wbObserver(new Uint8Array(0xc0000), emptyKept())(ram).otherVersion, true);
  if (jp) {
    assert.equal(knownLayout(jp), true, "the Japanese build is read too");
    assert.ok(!wbObserver(jp, emptyKept())(ram).otherVersion);
  }
  if (!us) return;
  put(ram, RAM.largest, 0x0300);
  assert.equal(wbObserver(us, emptyKept())(ram).on, true);
  ram[RAM.demo] = 0x80;
  assert.equal(wbObserver(us, emptyKept())(ram).on, false, "the attract demo");
});

test("the ROM's names, prices and stats (US/Europe file)", {
  skip: us ? false : "no US/Europe Wonder Boy in Monster World ROM found",
}, () => {
  const rom = us!;
  assert.equal(knownLayout(rom), true);
  const names = thingNames(rom);
  assert.equal(names.length, 0x41);
  for (const t of [0x03, 0x0e, 0x1d, 0x1e, 0x20, 0x2a]) assert.match(romName(rom, t)!, /^[A-Za-z][A-Za-z -]+$/);
  // Prices checked against the shop's own screen (the boots shop by the castle: 30) and public guides (Small Spear 80, Wood Shield 50).
  assert.equal(price(rom, 0x1d), 30);
  assert.equal(price(rom, 0x06), 80);
  assert.equal(price(rom, 0x16), 50);
  assert.equal(price(rom, 0x60), price(rom, 0x20), "$60-$65 are the magic's prices");
  // The new game's things (Gradius, Leather Armor, Cloth Boots) give attack 1, defence 1, speed 0, as the status screen draws.
  assert.deepEqual(statsOf(rom, [3, 6, 0x80, 6]), { ap: 1, dp: 1, sp: 0 });
  // A spear holds both hands: the shield's defence is left out.
  const shield = statsOf(rom, [3, 6, 6, 6]).dp - statsOf(rom, [3, 6, 0x80, 6]).dp;
  assert.ok(shield > 0);
  assert.equal(statsOf(rom, [6, 6, 6, 6]).dp, statsOf(rom, [6, 6, 0x80, 6]).dp);
});

test("the views from invented memory: hearts, gold, things owned and worn, magic, items, an offer believed only at the ROM's price", {
  skip: us ? false : "no US/Europe Wonder Boy in Monster World ROM found",
}, () => {
  const rom = us!;
  const ram = new Uint8Array(0x10000);
  put(ram, RAM.largest, 0x0400);
  put(ram, RAM.health, 0x0280);
  put32(ram, RAM.gold, 1234);
  ram[RAM.owned] = 0x48; // swords 3 and 6
  ram[RAM.owned + 3] = 0x60;
  ram.set([6, 6, 0x80, 5], RAM.worn);
  ram[RAM.usesLeft] = 2;
  ram[RAM.usesFull] = 3;
  ram[RAM.slots] = 0;
  ram[RAM.slots + 1] = 0xff;
  ram[0x959d] = 1;
  ram[RAM.potion] = 0xff;
  ram[RAM.items + 1] = 1;
  ram[RAM.area] = 2;
  const kept = emptyKept();
  let changes = 0;
  const observe = wbObserver(rom, kept, () => changes++);
  let v = observe(ram);
  const names = thingNames(rom);
  assert.equal(v.on, true);
  assert.equal(v.health, 10);
  assert.equal(v.largest, 16);
  assert.equal(v.gold, 1234);
  assert.deepEqual(v.slots[0], { kind: "Sword", owned: [names[3], names[6]], worn: names[6] });
  assert.equal(v.slots[2].worn, null);
  assert.deepEqual(v.magic, [{ name: names[0x20], left: 2, full: 3 }]);
  assert.deepEqual(v.quick, [names[0x20], null]);
  assert.deepEqual(v.items, [
    { name: names[0x2a], count: 1 },
    { name: names[0x31], count: 1 },
  ]);
  assert.deepEqual(v.visited, [{ area: 2, rooms: [0] }]);
  assert.equal(changes, 1);
  // In a shop, talking: an offer at a price the ROM does not give is not believed.
  ram[RAM.place] = 0x18;
  ram[RAM.message] = 0xc0;
  ram[RAM.house] = 4;
  ram[RAM.offerThing] = 0x16;
  put32(ram, RAM.offerPrice, 49);
  assert.equal(observe(ram).shop.offer, null);
  put32(ram, RAM.offerPrice, 50);
  v = observe(ram);
  assert.equal(v.shop.offer?.name, names[0x16]);
  assert.equal(v.shop.offer?.afford, true);
  assert.ok(v.shop.offer!.change!.then.dp === v.shop.offer!.change!.now.dp, "with a spear the shield adds no defence");
  assert.deepEqual(kept.shops, { 4: [0x16] });
  // A cheaper town's 5/6 is believed too; when the talk ends the offer goes and the list stays.
  ram[RAM.cheaper] = 1;
  put32(ram, RAM.offerPrice, 41);
  assert.equal(observe(ram).shop.offer?.price, 41);
  ram[RAM.message] = 0;
  v = observe(ram);
  assert.equal(v.shop.offer, null);
  assert.deepEqual(v.shop.seen, [{ name: names[0x16], price: 41, afford: true }]);
});

test("Tweaks: the Game Genie code's place, the hearts patch and the gold table on the US/Europe file; the US/Europe patches refused on the Japan file", {
  skip: us ? false : "no US/Europe Wonder Boy in Monster World ROM found",
}, () => {
  const rom = us!;
  const gg = gameGenie("AMTA-AA7E");
  assert.deepEqual(gg, { at: 0xe0a4, word: 0x6002 }, "a short branch over the next instruction");
  assert.equal(HEARTS_NEVER_LOST.edits[0].at, gg.at);
  // The branch skips the 4-byte `sub.w d0,$DA00(a4)` there; the patch makes it a `tst.w` of the same place.
  assert.deepEqual([...rom.subarray(0xe0a4, 0xe0a8)], [0x91, 0x6c, 0xda, 0x00]);
  assert.equal(patchFits(rom, HEARTS_NEVER_LOST), true);
  for (const factor of [2, 4]) {
    const patch = moreGold(factor);
    assert.equal(patchFits(rom, patch), true);
    const after = patch.edits[0].put;
    // Every amount the patched table can give is `factor` times one the game gives, and the reverse.
    for (let i = 0; i < GOLD_PAIRS.length; i++) {
      const [mask, least] = GOLD_PAIRS[i];
      const m2 = (after[i * 4] << 8) | after[i * 4 + 1];
      const l2 = (after[i * 4 + 2] << 8) | after[i * 4 + 3];
      const was = new Set<number>();
      const now = new Set<number>();
      for (let r = 0; r < 0x10000; r += 1) {
        was.add((r & mask) + least);
        now.add((r & m2) + l2);
      }
      assert.deepEqual(
        [...now].sort((a, b) => a - b),
        [...was].map((x) => x * factor).sort((a, b) => a - b),
        `pair ${i} at x${factor}`,
      );
      assert.ok(Math.max(...now) < 0x8000);
    }
    assert.equal(patch.edits[0].at, GOLD_TABLE);
  }
  if (jp) {
    assert.equal(patchFits(jp, HEARTS_NEVER_LOST), false);
    assert.equal(patchFits(jp, moreGold(2)), false);
  }
});

/** A machine at one of the local saved positions, with these patches on. */
function machineAt(
  name: string,
  patches: { id: string; edits: readonly { at: number; expect: readonly number[]; put: readonly number[] }[] }[] = [],
): Genesis {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  for (const p of patches) assert.equal(m.applyPatch(p), "done");
  m.restore(decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState);
  return m;
}

function press(m: Genesis, script: [string, number][]): void {
  for (const [buttons, frames] of script) {
    const mask = buttons ? buttonMask(buttons) : 0;
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mask);
      m.runFrame();
    }
  }
  m.setButtons(0, 0);
}

const needPlay =
  (!us && "no US/Europe Wonder Boy in Monster World ROM found") ||
  (!have("k_cliff.state") && "no saved position k_cliff.state (on top of the cliff at the start)");

test("a hit from the snake: two hearts and three quarters left normally, three with Hearts never lost", { skip: needPlay || false }, () => {
  const walk: [string, number][] = [
    ["", 20],
    ["Right", 60],
    ["", 60],
  ];
  const plain = machineAt("k_cliff.state");
  press(plain, walk);
  assert.equal(quarters((plain.ram[RAM.health] << 8) | plain.ram[RAM.health + 1]), 11);
  const kept = machineAt("k_cliff.state", [HEARTS_NEVER_LOST]);
  press(kept, walk);
  assert.equal(quarters((kept.ram[RAM.health] << 8) | kept.ram[RAM.health + 1]), 12);
  // The hit still happened: Shion was knocked back to the same place.
  const x = (m: Genesis) => (m.ram[0xc800] << 8) | m.ram[0xc801];
  assert.equal(x(kept), x(plain));
});

test("the snake's coin: 2 gold normally, 2 or 4 doubled, 8 at four times (always a multiple)", { skip: needPlay || false }, () => {
  const fight: [string, number][] = [
    ["", 40],
    ["Right", 30],
    ["B", 2],
    ["", 12],
    ["B", 2],
    ["", 12],
    ["B", 2],
    ["", 30],
    ["Right", 40],
    ["", 30],
  ];
  const gold = (m: Genesis) =>
    ((m.ram[RAM.gold] << 24) | (m.ram[RAM.gold + 1] << 16) | (m.ram[RAM.gold + 2] << 8) | m.ram[RAM.gold + 3]) >>> 0;
  const plain = machineAt("k_cliff.state");
  press(plain, fight);
  assert.equal(gold(plain), 2);
  const twice = machineAt("k_cliff.state", [moreGold(2)]);
  press(twice, fight);
  assert.ok([2, 4].includes(gold(twice)), `${gold(twice)}`);
  const four = machineAt("k_cliff.state", [moreGold(4)]);
  press(four, fight);
  assert.equal(gold(four), 8);
});

const needShop =
  (!us && "no US/Europe Wonder Boy in Monster World ROM found") ||
  (!have("k_shoplist.state", "k_bought.state") && "no saved positions k_shoplist.state and k_bought.state (the first boots shop)");

test("the shop helper at the boots shop's price question, and the status after buying", { skip: needShop || false }, () => {
  const names = thingNames(us!);
  const ramOf = (name: string) =>
    new Uint8Array((decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState).ram as ArrayLike<number>);
  const kept = emptyKept();
  const observe = wbObserver(us!, kept);
  const asking = observe(ramOf("k_shoplist.state"));
  assert.equal(asking.shop.inside, true);
  assert.deepEqual(
    asking.shop.offer && { name: asking.shop.offer.name, price: asking.shop.offer.price, afford: asking.shop.offer.afford },
    { name: names[0x1d], price: 30, afford: true },
  );
  assert.equal(asking.gold, 38);
  const after = observe(ramOf("k_bought.state"));
  assert.equal(after.gold, 8);
  assert.deepEqual(after.slots[3].owned, [names[0x1d], names[0x1e]]);
  assert.equal(after.shop.offer, null);
  assert.deepEqual(after.shop.seen, [{ name: names[0x1d], price: 30, afford: false }]);
  // The panels' logic keeps what it learnt under one name.
  const keptNow: Record<string, unknown> = {};
  const logic = pagePanels.open!({ rom: us!, kept: {}, keep: (n, v) => (keptNow[n] = JSON.parse(JSON.stringify(v))) });
  logic.observe(ramOf("k_shoplist.state"));
  assert.deepEqual(Object.keys(keptNow), ["wbmw.json"]);
  assert.equal(pagePanels.follow!(asking), "shop");
  assert.equal(pagePanels.follow!(after), null);
});

test("each Tweak preserves the cartridge sum alone and together, and can be taken off", {
  skip: us ? false : "no US/Europe ROM",
}, () => {
  const rom = us!;
  const sum = readCartridge(rom, game.cartridge).checksum;
  assert.equal(computeChecksum(rom), sum);
  for (const gold of [moreGold(2), moreGold(4)]) {
    const m = new Genesis(rom);
    for (const patch of [gold, HEARTS_NEVER_LOST, QUICK_BOOTS, QUICK_TEXT]) {
      if (jp) assert.equal(patchFits(jp, patch), false);
      assert.equal(m.applyPatch(patch), "done");
      assert.equal(computeChecksum(m.rom), sum);
    }
    for (const patch of [gold, HEARTS_NEVER_LOST, QUICK_BOOTS, QUICK_TEXT]) {
      assert.equal(m.removePatch(patch.id), "done");
      assert.equal(computeChecksum(m.rom), sum);
    }
    assert.deepEqual(m.rom, rom);
  }
});

const saved = (name: string) => localPath(`states/wonder-boy-in-monster-world/${name}.state`);
const missing = (name: string) => (!us ? "no US/Europe ROM" : !existsSync(saved(name)) && "no saved position " + name);
function atRoom(name: string, patch?: RomPatch) {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(saved(name)))) as MachineState);
  if (patch) assert.equal(m.applyPatch(patch), "done");
  return m;
}

test("the crab still knocks Shion back with Hearts on, and faster boots take effect in the next room", {
  skip: missing("beachend"),
}, () => {
  const normal = atRoom("beachend");
  const safe = atRoom("beachend", HEARTS_NEVER_LOST);
  for (const m of [normal, safe]) press(m, [["Right", 160]]);
  const view = wbObserver(us, emptyKept());
  assert.equal(view(normal.ram).health, 8);
  assert.equal(view(safe.ram).health, 12);
  assert.deepEqual(shionAt(normal.ram), shionAt(safe.ram));

  for (const patch of [undefined, QUICK_BOOTS]) {
    const m = atRoom("beachend", patch);
    press(m, [
      ["Right", 51],
      ["Right+C", 35],
      ["Right", 133],
    ]);
    assert.equal(m.ram[RAM.room], 3);
    const [x] = shionAt(m.ram);
    press(m, [["Right", 40]]);
    assert.equal(shionAt(m.ram)[0] - x, patch ? 50 : 40);
  }
});

test("the first mushroom coin in Alsedo Cave uses the selected gold table", { skip: missing("alsedo-cave") }, () => {
  const view = wbObserver(us, emptyKept());
  // The larger masks use different random bits. The set of possible amounts
  // scales exactly (tested above), but the same roll can select another one.
  for (const [patch, amount] of [
    [undefined, 4],
    [moreGold(2), 10],
    [moreGold(4), 16],
  ] as const) {
    const m = atRoom("alsedo-cave", patch);
    const before = view(m.ram).gold;
    for (let i = 0; i < 16; i++)
      press(m, [
        ["B", 3],
        ["", 13],
      ]);
    for (let i = 0; i < 14; i++)
      press(m, [
        ["Right", 10],
        ["B", 2],
        ["", 14],
      ]);
    assert.equal(view(m.ram).gold - before, amount);
  }
});

test("the cave panels follow a loaded position, including the Ocarina and the next closed door", {
  skip: missing("cave-heart") || missing("alsedo-cave"),
}, () => {
  const logic = pagePanels.open!({ rom: us!, kept: {}, keep() {} });
  const m = atRoom("cave-heart");
  const v = logic.observe(m.ram);
  assert.equal(v.health, 16);
  assert.equal(v.quick[0], thingNames(us)[0x28]);
  assert.ok(v.items.some((item) => item.name === v.quick[0]));
  assert.match(v.goal ?? "", /Door 3/);
  assert.deepEqual([v.map?.width, v.map?.height], [1024, 384]);
  const earlier = logic.observe(atRoom("alsedo-cave").ram);
  assert.match(earlier.goal ?? "", /Find the Ocarina/);
  assert.equal(earlier.quick[0], null);
});

test("Instant text reaches the same page and still waits for input before the next price", { skip: missing("purapril-shop") }, () => {
  const normal = atRoom("purapril-shop");
  const instant = atRoom("purapril-shop", QUICK_TEXT);
  if (jp) assert.equal(patchFits(jp, QUICK_TEXT), false);
  assert.equal(computeChecksum(instant.rom), computeChecksum(normal.rom));
  const v = wbObserver(us, emptyKept());
  for (const m of [normal, instant])
    press(m, [
      ["Up", 6],
      ["", 160],
      ["Left", 51],
      ["", 20],
      ["Up", 6],
      ["", 10],
    ]);
  assert.equal(normal.ram[RAM.message] & 1, 0);
  assert.equal(instant.ram[RAM.message] & 1, 1);
  for (const m of [normal, instant]) {
    press(m, [["", 190]]);
    assert.equal(m.ram[RAM.message] & 1, 1);
    assert.equal(v(m.ram).shop.offer, null);
  }
  // The two message lines, without the flashing continue marker.
  const lines = (m: Genesis) => {
    const start = (m.vdp.reg[3] & 0x3e) * 1024;
    return [4, 5, 6, 7].map((row) => m.vdp.vram.slice(start + row * 64, start + row * 64 + 40));
  };
  assert.deepEqual(lines(instant), lines(normal));
  for (const m of [normal, instant]) {
    press(m, [
      ["A", 3],
      ["", 205],
      ["A", 3],
      ["", 200],
    ]);
    const offer = v(m.ram);
    assert.equal(offer.shop.offer?.price, 2500);
    assert.equal(offer.gold, 373);
    assert.equal(m.ram[RAM.message] & 1, 1);
  }
});

test("the shop icon uses the four cartridge tiles on the counter and compares against worn gear", {
  skip: missing("marine-boots") || missing("pyramid-magic"),
}, () => {
  const m = atRoom("marine-boots");
  assert.deepEqual(iconBytes(us!, 0x1b), m.vdp.vram.slice(0x7f8 * 32, 0x7fc * 32));
  assert.equal(iconBytes(us!, 0x26), null);
  const logic = pagePanels.open!({ rom: us!, kept: {}, keep() {} });
  const asking = logic.observe(m.ram);
  assert.equal(asking.guide?.icons[asking.shop.offer!.name].length, 256);
  assert.equal(asking.guide?.shops[0].price, 300);
  const late = atRoom("pyramid-magic");
  const gear = logic.observe(late.ram);
  const trident = gear.guide!.gear[0].find((it) => it.name === thingNames(us!)[5])!;
  assert.equal(gear.stats.dp, 2);
  assert.equal(trident.stats.dp, 1);
  assert.equal(gear.guide!.shops[0].price, 300);
  assert.equal(gear.shop.offer, null);
});

test("a falling knight gauge, then a load back to the start of combat", { skip: missing("sewer-knight") }, () => {
  const m = atRoom("sewer-knight");
  const saved = m.snapshot();
  assert.equal(boss(m.ram)?.health[0], 192);
  for (let i = 0; i < 4; i++)
    press(m, [
      ["Down+B", 3],
      ["Down", 9],
    ]);
  assert.equal(boss(m.ram)?.health[0], 168);
  m.restore(saved);
  assert.equal(boss(m.ram)?.health[0], 192);
});
test("the counter is readable before asking and a bought pair of boots disappears", {
  skip: missing("marine-boots") || missing("purapril-shop"),
}, () => {
  const m = atRoom("marine-boots");
  const logic = pagePanels.open!({ rom: us!, kept: {}, keep() {} });
  const stock = () => logic.observe(m.ram).guide!.counter;
  assert.deepEqual(
    stock().map((x) => x.price),
    [300, 500, 50],
  );
  for (let j = 0; j < 18; j++)
    press(m, [
      ["A", 3],
      ["", 35],
    ]);
  assert.equal(logic.observe(m.ram).gold, 19);
  assert.deepEqual(
    stock().map((x) => x.price),
    [500, 50],
  );
  const town = atRoom("purapril-shop");
  assert.equal(logic.observe(town.ram).guide!.counter.length, 0);
  press(town, [
    ["Up", 6],
    ["", 160],
  ]);
  const seen = logic.observe(town.ram);
  assert.equal(seen.shop.offer, null);
  assert.equal(pagePanels.follow!(seen), "shop");
  assert.deepEqual(
    seen.guide!.counter.map((x) => x.price),
    [2500, 2000],
  );
  assert.ok(seen.guide!.shops.some((x) => x.price === 300 && x.house === 10));
});

test("the game cursor selects a preview, the pack follows Item and Magic, and reloading forgets the selection", {
  skip: missing("pyramid-magic"),
}, () => {
  const m = atRoom("pyramid-magic");
  const logic = pagePanels.open!({ rom: us!, kept: {}, keep() {} });
  const observe = () => logic.observe(m.ram);
  const saved = m.snapshot();
  assert.equal(observe().guide?.menu, undefined);
  press(m, [
    ["Start", 4],
    ["", 90],
  ]);
  const choices = m.snapshot();
  assert.equal(pagePanels.follow!(observe()), "gear");
  press(m, [
    ["A", 3],
    ["", 55],
    ["Down", 3],
    ["", 20],
  ]);
  const selection = observe().guide!;
  assert.deepEqual(selection.menu, { tab: 0, choice: 1 });
  assert.equal(selection.gear[0][1].name, thingNames(us!)[5]);
  assert.equal(selection.gear[0][1].worn, false);
  assert.equal(selection.gear[0][1].stats.dp, 1);
  assert.equal(selection.gear[0][1].spear, true);
  const trident = m.snapshot();
  // The next item is on the list, but the game refuses to wear it at full size.
  press(m, [
    ["Down", 3],
    ["", 20],
    ["A", 3],
    ["", 80],
  ]);
  const blocked = observe();
  assert.equal(blocked.guide!.menu?.choice, 2);
  assert.equal(blocked.guide!.gear[0][2].pygmy, true);
  assert.deepEqual(blocked.guide!.gear[0][2].stats, blocked.stats);
  assert.equal(blocked.slots[0].worn, thingNames(us!)[3]);
  m.restore(trident);
  press(m, [
    ["A", 3],
    ["", 80],
  ]);
  assert.equal(observe().slots[0].worn, thingNames(us!)[5]);
  assert.deepEqual(observe().stats, selection.gear[0][1].stats);
  m.restore(choices);
  press(m, [
    ["Down", 3],
    ["", 20],
    ["Down", 3],
    ["", 20],
  ]);
  assert.equal(observe().guide!.menu?.tab, 4);
  assert.equal(pagePanels.follow!(observe()), "pack");
  press(m, [
    ["Right", 3],
    ["", 20],
    ["A", 3],
    ["", 55],
  ]);
  assert.equal(observe().guide!.menu?.tab, 5);
  m.restore(saved);
  assert.equal(observe().guide?.menu, undefined);
});

test("the route marks the correct music block, the secret passage and both living heads", {
  skip: missing("cave-heart") || missing("four-palms") || missing("gragg-and-glagg") || missing("myconid"),
}, () => {
  const logic = pagePanels.open!({ rom: us!, kept: {}, keep() {} });
  const get = (name: string) => logic.observe(atRoom(name).ram).guide!;
  assert.deepEqual(get("cave-heart").target, { label: "Third tune", x: 353, y: 304 });
  assert.equal(get("cave-heart").ocarinaSide, "Left");
  assert.deepEqual(get("four-palms").target, { label: "Secret door", x: 144, y: 112 });
  assert.deepEqual(get("gragg-and-glagg").battle?.health, [512, 512]);
  const m = atRoom("myconid", HEARTS_NEVER_LOST);
  assert.equal(boss(m.ram)?.health[0], 256);
  press(m, [
    ["A", 4],
    ["", 65],
  ]);
  for (let i = 0; i < 2; i++)
    press(m, [
      ["Right+C", 5],
      ["Right+B", 3],
      ["", 10],
      ["B", 3],
      ["", 17],
    ]);
  assert.equal(boss(m.ram)?.health[0], 224);
});
