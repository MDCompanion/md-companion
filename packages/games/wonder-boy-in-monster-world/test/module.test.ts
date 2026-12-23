// Wonder Boy in Monster World: the layer reader follows the measured format on an invented room;
// and (with a local game file, skipped without it) buttons reach the opening, where the playfield
// matches, the wide view grows, the middle of its picture is the console's and work RAM stays equal
// to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { ALL_GAMES, CATALOGUE, GAMES, namedByProduct } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { monsterWorld } from "../../catalogue/games.ts";
import { game } from "../module.ts";
import { watch, roomPixels, shionAt, musicDoor } from "../artmap.ts";
import { wbLogic } from "../companion/pagepanels.ts";
import { HEARTS_NEVER_LOST } from "../houserules.ts";
import { reachHotta, reachKnight, reachRuins } from "../bot/reach.ts";
import { emptyKept, RAM, wbObserver } from "../status.ts";
import {
  FAR_LAYER,
  HUD_LINES,
  HUD_SPLIT,
  LAYER,
  type MonsterWorldWideView,
  farPieces,
  inPlay,
  layerEntry,
  levelEntry,
  outsideRoom,
  planeMismatches,
  playfieldMismatches,
  viewOrigin,
} from "../wideview.ts";
import { us } from "./roms.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

function putWord(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

function putLong(mem: Uint8Array, at: number, value: number): void {
  putWord(mem, at, (value >> 16) & 0xffff);
  putWord(mem, at + 2, value & 0xffff);
}

test("the module is the catalogue line with a wide view and Tweaks: same id, title and answers", () => {
  assert.equal(game.id, "wonder-boy-in-monster-world");
  assert.equal(game.title, monsterWorld.title);
  assert.deepEqual(
    game.houseRules?.map((r) => r.id),
    ["hearts", "gold", "boots", "messages"],
  );
  assert.equal(monsterWorld.houseRules, undefined);
  assert.equal(monsterWorld.wideView, undefined);
  assert.equal(typeof game.wideView, "function");
  assert.deepEqual(game.cartridge, monsterWorld.cartridge);
  const found = findGames().find((g) => g.known.game.id === "wonder-boy-in-monster-world");
  if (found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
    assert.deepEqual(game.identify(rom), monsterWorld.identify(rom));
  }
});

test("the registry lists it once, as a module, and the chooser uses the product name", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at > GAMES.findIndex((g) => g.game.id === "shining-force-2"));
  assert.equal(GAMES[at].path, "packages/games/wonder-boy-in-monster-world/module.ts");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
  assert.equal(namedByProduct(GAMES[at]), true);
});

test("the layer reader: a chunk, an empty chunk, the one-band flag, and cells outside the room", () => {
  const rom = new Uint8Array(0x3000);
  const ram = new Uint8Array(0x10000);
  putWord(rom, 0x25ca, 0);
  putWord(ram, LAYER + 0x22, 0x9000);
  putWord(ram, LAYER + 0x44, 3);
  putWord(ram, LAYER + 0x46, 12 * 64);
  putLong(ram, LAYER + 0x10, 0x00ff8000);
  putLong(ram, LAYER + 0x14, 0x00ff8100);
  for (let i = 0; i < 4; i++) putWord(ram, 0x8008 + i * 2, 0x1000 + i);
  for (let i = 0; i < 4; i++) putWord(ram, 0x8108 + i * 2, 0x2000 + i);
  putWord(ram, 0x5000, 0x0001);
  ram[0x9000] = 0;
  assert.equal(levelEntry(rom, ram, 0, 0), 0x1000);
  assert.equal(levelEntry(rom, ram, 1, 0), 0x1001);
  assert.equal(levelEntry(rom, ram, 0, 1), 0x1002);
  assert.equal(levelEntry(rom, ram, 1, 1), 0x1003);
  putWord(ram, 0x5000, 0x0101);
  assert.equal(levelEntry(rom, ram, 0, 0), 0x2000, "bits 8 and 9 pick the block table");
  putWord(ram, 0x5000, 0);
  assert.equal(levelEntry(rom, ram, 0, 0), 0, "a block word of 0 is empty");
  putWord(ram, 0x5000, 0x0001);
  ram[0x9000] = 0x80;
  assert.equal(levelEntry(rom, ram, 0, 0), 0, "a map byte with bit 7 is an empty chunk");
  ram[0x9000] = 0;
  ram[0x9008] = 0x80;
  assert.equal(levelEntry(rom, ram, 0, 24), 0, "row 12 is the next band of chunks");
  ram[LAYER] = 2;
  assert.equal(levelEntry(rom, ram, 0, 24), 0x1000, "flag bit 1 keeps every row in the first band");
  assert.equal(levelEntry(rom, ram, -1, 0), 0);
  assert.equal(levelEntry(rom, ram, 8, 0), 0, "past the largest column");
  assert.equal(levelEntry(rom, ram, 0, 26), 0, "past the largest row");
});

test("a repeating far layer wraps by whole chunks; cells past plane A's room are covered", () => {
  const rom = new Uint8Array(0x3000);
  const ram = new Uint8Array(0x10000);
  putWord(rom, 0x25ca, 0);
  putWord(ram, FAR_LAYER + 0x22, 0x9000);
  putWord(ram, FAR_LAYER + 0x44, 32);
  putWord(ram, FAR_LAYER + 0x46, 11 * 64);
  putLong(ram, FAR_LAYER + 0x10, 0x00ff8000);
  for (let i = 0; i < 4; i++) putWord(ram, 0x8008 + i * 2, 0x3000 + i);
  putWord(ram, 0x5000, 0x0001);
  ram[0x9000] = 0;
  ram[0x9001] = 0x80;
  ram[0x9002] = 0;
  ram[FAR_LAYER + 1] = 4;
  assert.equal(layerEntry(rom, ram, FAR_LAYER, 64, 0), 0x3000, "block column 32 is column 0 again, not a 33rd column");
  assert.equal(layerEntry(rom, ram, FAR_LAYER, -64, 0), 0x3000, "and to the left");
  ram[FAR_LAYER + 1] = 2;
  assert.equal(layerEntry(rom, ram, FAR_LAYER, 66, 0), 0, "a kind that does not repeat ends");
  putWord(ram, LAYER + 0x44, 15);
  putWord(ram, LAYER + 0x46, 11 * 64);
  assert.equal(outsideRoom(ram, 31, 23), false);
  assert.equal(outsideRoom(ram, 32, 0), true);
  assert.equal(outsideRoom(ram, -1, 0), true);
  assert.equal(outsideRoom(ram, 0, 24), true);
});

test("only the west gate repeats a single pair of far columns", () => {
  const rom = new Uint8Array(0x3000);
  const ram = new Uint8Array(0x10000);
  ram[RAM.area] = 5;
  ram[RAM.room] = 1;
  ram[FAR_LAYER + 1] = 1;
  putWord(ram, FAR_LAYER + 0x22, 0x9000);
  putWord(ram, FAR_LAYER + 0x44, 15);
  putLong(ram, FAR_LAYER + 0x10, 0x00ff8000);
  putWord(ram, 0x5000 + 30, 1);
  putWord(ram, 0x8008, 0x321);
  putWord(ram, 0x800a, 0x456);
  const tile = (x: number) => layerEntry(rom, ram, FAR_LAYER, x, 0);
  assert.deepEqual([tile(32), tile(33), tile(34), tile(-1)], [0x321, 0x456, 0, 0]);
  ram[RAM.room] = 2;
  assert.equal(tile(32), 0);
  ram[RAM.room] = 1;
  ram[FAR_LAYER + 1] = 2;
  assert.equal(tile(32), 0);
});

test("a kind 5 cave wall repeats after 16 block rows, while the near layer keeps its bounds", () => {
  const rom = new Uint8Array(0x3000);
  const ram = new Uint8Array(0x10000);
  putWord(ram, 0x5000, 1);
  putWord(ram, 0x8008, 0x3123);
  ram[0x9008] = 0x80;
  for (const record of [LAYER, FAR_LAYER]) {
    putWord(ram, record + 0x22, 0x9000);
    putWord(ram, record + 0x44, 32);
    putWord(ram, record + 0x46, 16 * 64);
    putLong(ram, record + 0x10, 0x00ff8000);
    ram[record + 1] = 5;
  }
  assert.equal(layerEntry(rom, ram, FAR_LAYER, 0, 32), 0x3123);
  assert.equal(layerEntry(rom, ram, FAR_LAYER, 0, 24), 0);
  assert.equal(layerEntry(rom, ram, FAR_LAYER, 0, 64), 0x3123);
  assert.equal(layerEntry(rom, ram, LAYER, 0, 64), 0);
});

test("the view's position comes from the chip's scroll; the camera word only picks the window", () => {
  const machine = new Genesis(new Uint8Array(0x3000), { render: drawWide });
  const reg = machine.vdp.reg;
  reg[11] = 0;
  reg[13] = 0x3c;
  reg[16] = 1;
  reg[18] = 8;
  putWord(machine.ram, LAYER + 4, 0x1000 + 600);
  putWord(machine.ram, LAYER + 6, 0x1000 + 16);
  const table = 0x3c << 10;
  putWord(machine.vdp.vram, table, -599 & 0x3ff);
  machine.vdp.vsram[0] = (16 - 64) & 0x3ff;
  const at = viewOrigin(machine, 0)!;
  assert.equal(at.x, 599, "the camera has moved on a pixel; the chip still shows 599");
  assert.equal(at.y, -48, "the window covers the top 64 lines");
});

test("the view is in play only while the playfield matches the layer", () => {
  const machine = new Genesis(new Uint8Array(0x3000), { render: drawWide });
  const reg = machine.vdp.reg;
  reg[2] = 0;
  reg[11] = 0;
  reg[12] = 0;
  reg[16] = 1;
  reg[17] = 0;
  reg[18] = 0;
  putWord(machine.ram, LAYER + 0x22, 0x9000);
  putWord(machine.ram, LAYER + 0x44, 15);
  putWord(machine.ram, LAYER + 0x46, 11 * 64);
  putWord(machine.ram, LAYER + 4, 0x1000);
  putWord(machine.ram, LAYER + 6, 0x1000);
  assert.equal(inPlay(machine), true, "an empty picture matches an empty layer");
  putWord(machine.ram, LAYER + 0x22, 0);
  assert.equal(inPlay(machine), false, "no chunk map yet");
  putWord(machine.ram, LAYER + 0x22, 0x9000);
  reg[11] = 3;
  assert.equal(inPlay(machine), true, "per-line scroll whose lines all agree");
  machine.vdp.vram[100 * 4 + 1] = 5;
  assert.equal(inPlay(machine), false, "per-line horizontal scroll that differs on a playfield line");
  machine.vdp.vram[100 * 4 + 1] = 0;
  reg[11] = 0;
  reg[12] = 2;
  assert.equal(inPlay(machine), false, "interlaced");
  reg[12] = 0;
  machine.vdp.vram[0] = 0x00;
  machine.vdp.vram[1] = 0x01;
  assert.ok(playfieldMismatches(machine) > 0);
  assert.equal(inPlay(machine), false, "plane A differs from the layer");
});

for (const [name, buttons] of [
  ["cave-heart", "Right"],
  ["myconid", "A"],
  ["sewer-knight", "Left"],
] as const) {
  const path = localPath(`states/wonder-boy-in-monster-world/${name}.state`);
  test(`${name}: both planes agree, the bar stays intact at the edges and RAM is untouched`, {
    skip: !us ? "no US/Europe ROM" : !existsSync(path) && "no saved position " + name,
  }, () => {
    const state = decodeState(new Uint8Array(readFileSync(path))) as MachineState;
    const atPosition = () => {
      const m = new Genesis(us!, { render: drawWide, sound: false, cartridge: readCartridge(us!, game.cartridge) });
      m.renderer!.spriteLimit = false;
      m.restore(state);
      return m;
    };
    const plain = atPosition();
    const wide = atPosition();
    const rules = game.wideView!(wide) as MonsterWorldWideView;
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    const far = new Int16Array(96 * 4);
    let frames = 0;
    for (let i = 0; i < 150; i++) {
      rules.beforeFrame();
      for (const m of [plain, wide]) {
        m.setButtons(0, i < (buttons === "A" ? 4 : 90) ? buttonMask(buttons) : 0);
        m.runFrame();
      }
      const r = wide.renderer!,
        p = plain.renderer!;
      assert.deepEqual(wide.ram, plain.ram);
      if (!r.left) continue;
      frames++;
      if (rules.built) assert.ok(farPieces(rules.scratch!.ram, wide.ram, far) >= 0);
      assert.equal(planeMismatches(wide, 0), 0);
      assert.equal(planeMismatches(wide, 1), 0);
      if (i % 10 !== 0) continue;
      assert.equal(r.outWidth, 640);
      assert.equal(rules.topPanel, HUD_LINES);
      assert.equal(rules.topPanelInMiddle, false);
      for (let y = 0; y < 224; y++) {
        for (let x = 0; x < 256; x++) {
          const dx: number = y < HUD_LINES ? (x < HUD_SPLIT ? x : r.outWidth - 256 + x) : r.left + x;
          const dy = y < HUD_LINES ? y : r.top + y;
          assert.equal(r.pixels[dy * r.outWidth + dx], p.pixels[y * p.width + x]);
        }
      }
    }
    assert.ok(frames >= 85, `wide for ${frames} frames`);
  });
}

// Each comparison starts from a snapshot. Letting the two renderers advance cannot
// change the buttons or timing of the next leg of the route.
function checkRoom(state: MachineState, gate: boolean) {
  function restore() {
    const m = new Genesis(us!, { render: drawWide, sound: false, cartridge: readCartridge(us!, game.cartridge) });
    m.renderer!.spriteLimit = false;
    m.restore(state);
    m.setButtons(0, 0);
    return m;
  }
  const plain = restore();
  const wide = restore();
  const rules = game.wideView!(wide) as MonsterWorldWideView;
  if (gate) assert.equal(rules.tile(1, 2, 8), 0, "no background before the plane has been checked");
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const far = new Int16Array(96 * 4);
  let frames = 0;
  let builds = 0;
  let pieces = 0;
  for (let i = 0; i < 150; i++) {
    rules.beforeFrame();
    plain.runFrame();
    wide.runFrame();
    assert.deepEqual(wide.ram, plain.ram);
    const p = plain.renderer!;
    const r = wide.renderer!;
    if (!r.left) continue;
    frames++;
    assert.equal(planeMismatches(wide, 0), 0);
    assert.equal(planeMismatches(wide, 1), 0);
    if (gate) {
      // All 24 cells past the layer must match the live plane, and nothing repeats farther out.
      let filled = 0;
      for (let y = 0; y < 20; y++)
        for (const x of [32, 33]) {
          const tile = rules.tile(1, x, y);
          assert.equal(tile, layerEntry(us!, wide.ram, FAR_LAYER, x - 2, y));
          if (tile) filled++;
        }
      assert.equal(filled, 24);
      assert.equal(rules.tile(1, 34, 8), 0);
    }
    if (rules.built) {
      builds++;
      assert.ok(farPieces(rules.scratch!.ram, wide.ram, far) >= 0);
    }
    pieces += rules.extraCount;
    if (i % 10) continue;
    assert.equal(r.outWidth, 640);
    assert.equal(rules.topPanel, HUD_LINES);
    assert.equal(rules.topPanelInMiddle, false);
    for (let y = 0; y < 224; y++) {
      const row = y * p.width;
      const dest: number = (y < HUD_LINES ? y : y + r.top) * r.outWidth;
      for (const [x, end, offset] of y < HUD_LINES
        ? [
            [0, HUD_SPLIT, 0],
            [HUD_SPLIT, 256, r.outWidth - 256],
          ]
        : [[0, 256, r.left]]) {
        assert.deepEqual(r.pixels.subarray(dest + x + offset, dest + end + offset), p.pixels.subarray(row + x, row + end));
      }
    }
  }
  assert.ok(frames >= 85);
  assert.ok(builds > 0);
  return pieces;
}

const laterHints: Record<string, RegExp> = {
  knight: /knight's feet/,
  rescued: /left door/,
  tower: /Climb the tower/,
  castle: /first woman/,
  "town door open": /princess/,
  downstairs: /Descend/,
  "west gate": /into Purapril/,
  purapril: /East inn/,
  jungle: /jungle/,
  lilypad: /Leave Lilypad/,
  "axe throwers": /axe throwers/,
  hotta: /captors/,
  "captors fled": /Return east/,
  "return crossing": /Return east/,
};

const knight = localPath("states/wonder-boy-in-monster-world/sewer-knight.state");
test("from the knight to Hotta without Tweaks: hints on reload and the wide picture in every room", {
  skip: !us ? "no US/Europe ROM" : !existsSync(knight) && "no sewer knight position",
}, () => {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(knight))) as MachineState);
  const view = wbObserver(us, emptyKept());
  const seen = new Set<string>();
  const hints = new Set<string>();
  let extras = 0;
  reachHotta(m, (place) => {
    const saved = m.snapshot();
    const status = view(saved.ram);
    if (laterHints[place]) {
      assert.match(status.goal ?? "", laterHints[place], place);
      hints.add(place);
    }
    if (place === "rested") {
      assert.equal(status.gold, 136);
      assert.equal(status.health, 16);
    }
    if (place === "captors fled") assert.equal(status.gold, 194);
    const key = [status.area, status.room].join("/");
    if (!seen.has(key)) {
      extras += checkRoom(saved, place === "west gate");
      seen.add(key);
    }
  });
  assert.deepEqual(hints, new Set(Object.keys(laterHints)));
  assert.equal(seen.size, 13);
  assert.ok(extras > 0);
  m.restore(decodeState(new Uint8Array(readFileSync(knight))) as MachineState);
  assert.match(view(m.ram).goal ?? "", laterHints.knight);
});

const ruinsHints: Record<string, RegExp> = {
  "lilypad return": /Hotta's sister/,
  "hotta joins": /right with Hotta/,
  "ruins approach": /break the wall/,
  "ruins door": /Up at the Ruins door/,
  "dark ruins": /raised switch/,
  "bat passage": /opening to the giant bat/,
  "giant bat": /Fight the giant bat/,
  lamp: /Lamp back/,
  "back with lamp": /ladder beside the switch/,
  boulder: /low path right/,
  "skull passage": /right ladder/,
  "upper switch": /Jump on the upper switch/,
  "upper switch down": /right to the silver blocks/,
  "silver blocks": /Cut the silver blocks/,
  "hidden door": /before the weak floor/,
  "heart room": /another heart/,
  "ruins heart": /drop through the floor/,
  "after heart": /lower floor/,
  "return ladder": /ladder over the pit/,
  "arrow ladder": /arrow volleys/,
  "large skulls": /chest above the skulls/,
  "ruins elixir": /crumbling pillar/,
  "floor switch": /Climb again/,
  "east slope": /below the high exit/,
  "spear passage": /left past the spears/,
  "last blocks": /last blocks/,
  "shield door": /hidden door for the Hard Shield/,
  "shield room": /Open the Hard Shield/,
  "hard shield": /Equip the Hard Shield/,
  "shield worn": /Return east past the traps/,
  "back with shield": /towards the torches/,
  "past spears": /narrow switch/,
  "four torches": /2, 3, 1, 4/,
  "torches lit": /pit right of the fourth/,
  "gragg and glagg": /both heads/,
};

// Feed settled snapshots through the same watcher and observer as the page.
// Keep the watcher between two pictures of a room to catch a stale doorway.
function panelReader(m: Genesis) {
  const logic = wbLogic({ rom: us, kept: {}, keep() {} });
  const feed = watch(m, {
    push(kind, fields, data) {
      logic.event!({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) });
    },
  });
  return () => {
    for (let i = 0; i < 150; i++) feed.afterFrame();
    const v = logic.observe(m.ram);
    assert.ok(v.gameStyle?.frame && v.gameStyle.glyphs);
    assert.match(v.gameStyle.accents ?? "", /heart=.*gold=/);
    assert.equal(v.shop.offer, null);
    const map = v.map!;
    assert.ok(map.on, `map of ${v.area}/${v.room}`);
    assert.deepEqual([map.width, map.height], roomPixels(m.ram));
    assert.deepEqual([map.x, map.y], shionAt(m.ram));
    assert.ok(map.seen.length);
    assert.ok(v.visited.find((entry) => entry.area === v.area)?.rooms.includes(v.room));
    return map;
  };
}

function press(m: Genesis, ...holds: [number, string?][]) {
  for (const [frames, keys = ""] of holds) {
    m.setButtons(0, buttonMask(keys));
    for (let i = 0; i < frames; i++) m.runFrame();
  }
}

test("Lilypad and the Ruins without Tweaks, from the knight to the opening hit by Gragg and Glagg", {
  skip: !us ? "no US/Europe ROM" : !existsSync(knight) && "no sewer knight position",
}, () => {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(knight))) as MachineState);
  const read = wbObserver(us, emptyKept());
  const panels = panelReader(m);
  const hints = new Set<string>();
  const rooms = new Set<number>();
  const compare = new Set([
    "bat passage",
    "lamp",
    "boulder",
    "hidden door",
    "ruins heart",
    "above arrows",
    "shield door",
    "shield room",
    "east slope",
    "past spears",
    "four torches",
  ]);
  const refresh = new Map([
    ["ruins approach", "ruins door"],
    ["dark ruins", "back with lamp"],
    ["silver blocks", "hidden door"],
    ["ruins elixir", "floor switch"],
    ["last blocks", "shield door"],
    ["four torches", "torches lit"],
  ]);
  let before: ReturnType<typeof panels> | undefined;
  let opening = "";
  reachRuins(m, (place) => {
    const saved = m.snapshot();
    const v = read(saved.ram);
    if (ruinsHints[place]) {
      assert.match(v.goal ?? "", ruinsHints[place], place);
      hints.add(place);
    }
    if (place === "hotta joins") assert.equal(v.health, 16);
    if (place === "lamp") assert.ok(v.items.some((i) => i.name === "Lamp"));
    if (place === "ruins heart") assert.equal(v.largest, 20);
    if (place === "ruins elixir") assert.ok(v.items.some((i) => i.name === "Elixir"));
    if (place === "hard shield") assert.equal(v.stats.dp, 1);
    if (place === "shield worn") {
      assert.equal(v.slots[2].worn, "Hard Shield");
      assert.equal(v.stats.dp, 2);
    }
    if (compare.has(place) || refresh.has(place) || place === refresh.get(opening)) {
      const map = panels();
      if (place === refresh.get(opening) && before) {
        assert.notEqual(map.key, before.key, place);
        assert.ok(
          before.seen.every((c) => map.seen.includes(c)),
          place,
        );
        refresh.delete(opening);
        opening = "";
      }
      if (refresh.has(place)) {
        before = map;
        opening = place;
      }
    }
    if (compare.has(place)) {
      assert.equal(v.area, 7);
      checkRoom(saved, false);
      rooms.add(v.room);
    }
  });
  assert.deepEqual(rooms, new Set([0, 1, 2, 4, 5, 6, 7, 8, 9, 12, 13]));
  assert.deepEqual(hints, new Set(Object.keys(ruinsHints)));
  assert.equal(refresh.size, 0);
  const fight = read(m.ram);
  assert.deepEqual([fight.health, fight.largest, fight.gold], [2, 20, 224]);
  assert.deepEqual(fight.magic, [{ name: "Fire Storm", left: 0, full: 6 }]);
  press(m, [3, "A"], [132, "Right"]);
  assert.equal(read(m.ram).health, 0);
});

const twins = localPath("states/wonder-boy-in-monster-world/gragg-and-glagg.state");
test("Gragg and Glagg without Tweaks, jumping towards either head with the Hard Shield", {
  skip: !us ? "no US/Europe ROM" : !existsSync(twins) && "no Gragg and Glagg position",
}, () => {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  const start = decodeState(new Uint8Array(readFileSync(twins))) as MachineState;
  const read = wbObserver(us, emptyKept());
  const fight = read(start.ram);
  assert.deepEqual([fight.area, fight.room, fight.health, fight.gold], [7, 10, 2, 224]);
  assert.equal(fight.slots[0].worn, "Gradius");
  assert.equal(fight.slots[2].worn, "Hard Shield");
  assert.deepEqual(fight.magic, [{ name: "Fire Storm", left: 0, full: 6 }]);
  // Wait on the middle platform before jumping and slashing at one head.
  // Stop at the first lethal hit instead of waiting for the death animation.
  for (const [side, jumps, last, frame, x, y] of [
    ["Left", 2, 1, 148566, 214, 103],
    ["Right", 4, 19, 148658, 366, 64],
  ] as const) {
    m.restore(start);
    press(m, [3, "A"], [120]);
    for (let i = 0; i < jumps; i++) press(m, [24, side + "+C"], [3, side + "+B"], [10, side]);
    if (last > 1) press(m, [last - 1, side + "+C"]);
    assert.equal(read(m.ram).health, 2);
    press(m, [1, side + "+C"]);
    assert.equal(read(m.ram).health, 0);
    assert.deepEqual([m.frame, ...shionAt(m.ram)], [frame, x, y]);
    for (const head of [RAM.twins, RAM.twins + 4]) {
      assert.deepEqual(Array.from(m.ram.subarray(head, head + 2)), [2, 0]);
    }
  }
});

test("Hearts Never lost only for panel and wide checks beyond the first hit, through the Trident and Marine Boots to the sea", {
  skip: !us ? "no US/Europe ROM" : !existsSync(twins) && "no Gragg and Glagg position",
}, () => {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(twins))) as MachineState);
  assert.equal(m.applyPatch(HEARTS_NEVER_LOST), "done");
  const read = wbObserver(us, emptyKept());
  const panels = panelReader(m);
  const goal = (pattern: RegExp) => {
    const saved = m.snapshot();
    const v = read(saved.ram);
    assert.match(v.goal ?? "", pattern);
    return v;
  };
  const run = (...holds: [number, string?][]) => press(m, ...holds);
  const repeat = (times: number, ...holds: [number, string?][]) => {
    for (let i = 0; i < times; i++) run(...holds);
  };
  goal(/both heads/);
  run([3, "A"], [132, "Right"]);
  assert.equal(read(m.ram).health, 2);
  repeat(570, [3, "Right+B"], [9, "Right"]);
  repeat(850, [3, "Left+B"], [9, "Left"]);
  run([170, "Right"], [228]);
  assert.equal(goal(/Trident chest/).room, 10);
  checkRoom(m.snapshot(), false);
  const before = panels();
  run([155, "Left"], [20], [8, "Up"], [160]);
  repeat(8, [3, "A"], [30]);
  assert.ok(goal(/middle door/).slots[0].owned.includes("Trident"));
  assert.notEqual(panels().key, before.key);
  run([136, "Right"], [120], [8, "Up"], [240]);
  assert.equal(goal(/right door/).room, 11);
  checkRoom(m.snapshot(), false);
  panels();
  run([144, "Right"], [30], [6, "Up"], [240]);
  goal(/west to Lilypad/);
  run([410, "Left"], [30]);
  assert.equal(goal(/Marine Boots for 300/).gold, 319);
  repeat(4, [26, "Left+C"], [16, "Left"]);
  run([9, "Left"]);
  repeat(4, [24, "Left+C"], [16, "Left"]);
  run([30]);
  const street = m.snapshot();
  run([116, "Left"], [20], [5, "Up"], [160], [6, "Up"], [240]);
  repeat(2, [3, "A"], [210]);
  const shield = read(m.ram).shop;
  assert.deepEqual([shield.house, shield.offer?.name, shield.offer?.price], [9, "Shell Shield", 200]);
  m.restore(street);
  run([28, "Right"], [20], [5, "Up"], [160], [4, "Right"], [20], [5, "Up"], [240]);
  assert.equal(read(m.ram).shop.offer, null, "the inn's old price is not a boots offer");
  run([3, "A"], [210], [3, "A"], [150]);
  const boots = read(m.ram).shop;
  assert.deepEqual([boots.house, boots.offer?.name, boots.offer?.price, boots.offer?.afford], [10, "Marine Boots", 300, true]);
  assert.deepEqual([boots.offer?.change?.now.sp, boots.offer?.change?.then.sp], [0, 1]);
  repeat(18, [3, "A"], [35]);
  run([5, "Down"], [180]);
  const bought = goal(/stump shortcut/);
  assert.ok(bought.slots[3].owned.includes("Marine Boots"));
  assert.equal(bought.gold, 19);
  panels();
  repeat(6, [26, "Right+C"], [16, "Right"]);
  run([19, "Right"], [30], [26, "Right+C"], [18, "Right"], [30], [5, "Up"], [240]);
  assert.equal(goal(/right door to Purapril/).room, 4);
  panels();
  checkRoom(m.snapshot(), false);
  run([144, "Right"], [26, "Right+C"], [22, "Right"], [25], [6, "Up"], [240]);
  goal(/inn level/);
  panels();
  run([648, "Right"], [20], [30, "Up+C"], [500, "Up"]);
  repeat(4, [26, "Left+C"], [16, "Left"]);
  run([157, "Left"], [20], [46, "Left"]);
  repeat(4, [26, "Left+C"], [16, "Left"]);
  run([53, "Left"], [20], [30, "Up+C"], [420, "Up"], [412, "Left"], [26, "Left+C"], [390, "Left"], [20]);
  assert.equal(goal(/west across the bridge/).room, 2);
  panels();
  checkRoom(m.snapshot(), false);
  run([480, "Left"], [30]);
  goal(/right to the beach/);
  panels();
  run([550, "Right"], [50]);
  goal(/Equip the Trident/);
  panels();
  checkRoom(m.snapshot(), false);
  run([4, "Start"], [90], [3, "A"], [55], [3, "Down"], [20], [3, "A"], [30], [3, "A"], [30], [4, "Start"], [120]);
  assert.equal(goal(/Put on Marine Boots/).slots[0].worn, "Trident");
  run([4, "Start"], [90], [3, "Down"], [20], [3, "Right"], [20], [3, "A"], [55], [3, "A"], [30], [3, "A"], [30], [4, "Start"], [120]);
  const equipped = goal(/water to the right/);
  assert.equal(equipped.slots[3].worn, "Marine Boots");
  assert.deepEqual(equipped.stats, { ap: 3, dp: 1, sp: 4 });
  run([340, "Right"], [200, "Down"]);
  const sea = goal(/wooden platforms/);
  assert.deepEqual([sea.area, sea.room], [1, 5]);
  checkRoom(m.snapshot(), false);
  panels();
  // Step 9a. Cross to the Alsedo side for the approach from the east.
  const swim = (direction: string, n: number) => repeat(n, [3, direction + "+C"], [4, direction]);
  const shore = (room: number, pattern: RegExp) => {
    const v = goal(pattern);
    assert.deepEqual([v.area, v.room], [1, room]);
    panels();
    checkRoom(m.snapshot(), false);
  };
  run([900, "Right"], [30]);
  swim("Up", 20);
  run([60, "Left"]);
  swim("Up", 15);
  repeat(18, [7, "Right+C"], [5, "Right"]);
  run([156, "Right"]);
  swim("Up", 5);
  run([160, "Right"], [90]);
  repeat(50, [4, "Right+C"], [5, "Right"]);
  shore(6, /surface/);
  repeat(115, [3, "Right+B"], [9, "Right"]);
  swim("Up", 12);
  swim("Left+Up", 10);
  swim("Right+Up", 42);
  swim("Up", 35);
  swim("Right+Up", 30);
  repeat(5, [26, "Right+C"], [14, "Right"]);
  shore(3, /over the wooden roof/);
  run([550, "Right"], [20]);
  repeat(6, [26, "Right+C"], [14, "Right"]);
  shore(4, /Dive/);
  repeat(12, [26, "Right+C"], [14, "Right"]);
  shore(7, /low tunnel/);
  swim("Left+Up", 9);
  run([202, "Left"]);
  swim("Left+Up", 15);
  run([300, "Left"]);
  swim("Left+Up", 36);
  assert.deepEqual([m.ram[RAM.area], m.ram[RAM.room], ...shionAt(m.ram)], [1, 6, 1497, 336]);
  assert.match(read(m.ram).goal ?? "", /guarded chest/);
  m.restore(street);
  goal(/Marine Boots for 300/);
});

const alsedoSea = localPath("states/wonder-boy-in-monster-world/alsedo-sea.state");
test("Hearts Never lost for panels and wide checks from Alsedo through the Pygmy gear and Poseidon's shrine to the pyramid bridge", {
  skip: !us ? "no US/Europe ROM" : !existsSync(alsedoSea) && "no Alsedo sea position",
}, () => {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(alsedoSea))) as MachineState);
  assert.equal(m.applyPatch(HEARTS_NEVER_LOST), "done");
  const read = wbObserver(us, emptyKept());
  const panels = panelReader(m);
  const run = (...holds: [number, string?][]) => press(m, ...holds);
  const repeat = (times: number, ...holds: [number, string?][]) => {
    for (let i = 0; i < times; i++) run(...holds);
  };
  const checked = new Set<string>();
  const at = (area: number, room: number, hint: RegExp) => {
    const state = m.snapshot();
    const v = read(state.ram);
    const key = `${area}/${room}`;
    assert.deepEqual([v.area, v.room], [area, room], `frame ${m.frame}`);
    assert.match(v.goal ?? "", hint, `${key} at ${m.frame}: ${v.goal}`);
    if (!checked.has(key)) {
      checkRoom(state, false);
      checked.add(key);
    }
    return { ...v, picture: panels().key };
  };

  // 9a. Come down onto the shelf before crossing west. The rock floor
  // at the bottom runs into the post.
  at(1, 7, /one shelf above/);
  repeat(14, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([220, "Left"]);
  repeat(10, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([40, "Left"], [90]);
  assert.deepEqual(shionAt(m.ram), [75, 272]);
  run([270, "Left"]);
  at(1, 6, /sloping wood/);
  run([330, "Left"]);
  at(1, 6, /Rise one shelf/);
  repeat(24, [3, "Left+B"], [9, "Left"]);
  repeat(4, [3, "Up+C"], [4, "Up"]);
  run([113, "Right"]);
  repeat(15, [3, "Up+C"], [4, "Up"]);
  repeat(10, [3, "Left+Up+C"], [4, "Left+Up"]);
  repeat(16, [3, "Up+C"], [4, "Up"]);
  repeat(5, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(22, [3, "Up+C"], [4, "Up"]);
  repeat(14, [3, "Left+Up+C"], [4, "Left+Up"]);
  const chest = m.snapshot();
  at(1, 3, /under the roof/);
  repeat(3, [3, "Left+B"], [9, "Left"]);
  run([7, "Left"], [21], [10, "Up"], [180]);
  assert.equal(m.ram[RAM.owned + 1], 0xc0);
  assert.ok(at(1, 3, /retrace/).slots[1].owned.includes("Pygmy Armor"));
  assert.match(read(chest.ram).goal ?? "", /under the roof/);

  // Reverse the bends and climb to the village. Go through the statues again.
  repeat(5, [3, "A"], [30]);
  run([54, "Right"], [165, "Down"], [36, "Left"], [70, "Down"], [70, "Right"], [145, "Down"], [165, "Left"], [95, "Down"]);
  repeat(32, [3, "Right+B"], [9, "Right"]);
  repeat(36, [3, "Right+Down+B"], [9, "Right+Down"]);
  run([230, "Right"]);
  repeat(20, [3, "Right+Up+C"], [4, "Right+Up"]);
  run([200, "Right"]);
  repeat(24, [3, "Up+C"], [4, "Up"]);
  repeat(48, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(25, [24, "Right+C"], [16, "Right"]);
  repeat(4, [3, "Left+Up+C"], [4, "Left+Up"]);
  repeat(14, [3, "Up+C"], [4, "Up"]);
  repeat(90, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(13, [26, "Right+C"], [14, "Right"]);
  repeat(18, [3, "Up+C"], [4, "Up"]);
  repeat(27, [3, "Right+Up+C"], [4, "Right+Up"]);
  run([300, "Right"]);
  at(1, 7, /retrace/);
  repeat(16, [3, "Up+C"], [4, "Up"]);
  repeat(26, [3, "Right+Up+C"], [4, "Right+Up"]);
  run([80, "Right"]);
  at(1, 4, /retrace/);
  run([263, "Right"], [24, "Right+C"], [205, "Right"], [20]);
  at(2, 0, /between the statues/);
  run([5, "Up"], [130]);
  at(2, 1, /tree ladder/);
  run([120, "Left"], [28, "Left+C"], [180, "Left"], [20], [260, "Down"], [27, "Left"], [20]);
  at(2, 3, /foot of the ladder/);
  run([5, "Up"], [170]);
  at(2, 4, /west into the sewers/);
  run([540, "Left"]);
  repeat(35, [19, "Left+C"], [13, "Left"]);
  at(4, 0, /west through the sewers/);
  repeat(30, [18, "Left+C"], [3, "Left+B"], [9, "Left"]);
  at(4, 8, /west through the sewers/);
  repeat(104, [18, "Left+C"], [3, "Left+B"], [9, "Left"]);
  run([60]);
  at(4, 6, /staggered platforms/);
  run([19, "Right"], [19], [24, "Right+C"], [20], [24, "Left+C"], [20], [28, "Left+C"], [180, "Left"], [24, "Left+C"], [130, "Left"]);
  repeat(20, [18, "Left+C"], [3, "Left+B"], [9, "Left"]);
  run([500, "Left"]);
  at(4, 7, /western pool/);
  repeat(8, [3, "Left+Up+C"], [4, "Left+Up"]);
  repeat(30, [3, "Left+B"], [9, "Left"]);
  run([30, "Left"], [210, "Down"]);
  at(8, 0, /spiked balls/);
  run([920, "Right"]);
  at(8, 3, /west wall/);
  repeat(9, [3, "Left+Up+C"], [4, "Left+Up"]);
  repeat(24, [3, "Up+C"], [4, "Up"]);
  run([65]);
  repeat(8, [3, "Left+Up+C"], [4, "Left+Up"]);
  at(8, 1, /jump left/);
  repeat(19, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([130, "Left"]);
  repeat(87, [3, "Left+B"], [9, "Left"]);
  run([30]);
  at(8, 7, /Pygmy Sword chest/);
  run([6, "Up"], [190]);
  assert.equal(m.ram[RAM.owned], 0xa8);
  assert.ok(at(8, 7, /four palms/).slots[0].owned.includes("Pygmy Sword"));

  // 9b. Jump onto the last two high platforms, then past the hut.
  repeat(5, [3, "A"], [30]);
  repeat(10, [26, "Right+C"], [14, "Right"]);
  repeat(200, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(5, [30, "Right+C"], [10, "Right"]);
  repeat(45, [3, "Up+C"], [4, "Up"]);
  run([40], [6, "Right"], [30, "Right+C"], [15, "Right"], [30, "Right+C"], [180, "Right"]);
  at(8, 6, /four palms/);
  repeat(47, [26, "Right+C"], [14, "Right"]);
  at(8, 5, /four palms/);
  repeat(18, [3, "Up+C"], [4, "Up"]);
  repeat(125, [3, "Right+Up+C"], [4, "Right+Up"]);
  at(8, 2, /four palms/);
  repeat(16, [26, "Right+C"], [14, "Right"]);
  repeat(61, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(12, [3, "Left+Up+C"], [4, "Left+Up"]);
  repeat(11, [3, "Up+C"], [4, "Up"]);
  run([45], [14, "Right"], [28, "Right+C"], [14, "Right"], [28, "Right+C"], [165, "Right"]);
  repeat(2, [3, "Right+B"], [9, "Right"]);
  run([18]);
  repeat(40, [3, "B"], [9]);
  repeat(52, [3, "Right+Down+B"], [9, "Right+Down"]);
  run([20], [123, "Left"], [20]);
  at(8, 8, /two pairs/);
  assert.deepEqual(shionAt(m.ram), [144, 112]);
  run([6, "Up"], [225]);
  at(8, 8, /Amulet chest/);
  run([21, "Right"], [20], [6, "Up"], [180]);
  assert.equal(m.ram[RAM.items + 2], 1);
  assert.ok(at(8, 8, /return to the palms/).items.some((i) => i.name === "Amulet"));
  repeat(5, [3, "A"], [30]);
  run([21, "Left"], [20], [6, "Up"], [220]);
  at(8, 8, /left to the sea/);

  // 9c-d. Dive just west of the last pair of platforms.
  repeat(5, [26, "Left+C"], [14, "Left"]);
  run([44, "Left"], [395, "Down"], [22, "Left"], [360]);
  at(8, 5, /bottom into the shrine/);
  run([200, "Right"]);
  at(9, 1, /top passage/);
  run([510, "Right"]);
  const both = at(9, 2, /upper passage/).picture;
  repeat(8, [3, "Right+Up+C"], [4, "Right+Up"]);
  run([96, "Right"]);
  repeat(8, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(80, [3, "Right+B"], [9, "Right"]);
  run([190, "Left"], [230, "Down"]);
  assert.equal(m.ram[RAM.ruins], 1);
  const lower = at(9, 2, /near the ceiling/).picture;
  assert.notEqual(lower, both);
  repeat(58, [3, "Right+Up+C"], [3, "Right+Up+B"], [6, "Right+Up"]);
  repeat(36, [3, "Left+B"], [9, "Left"]);
  assert.equal(m.ram[RAM.ruins], 3);
  assert.notEqual(at(9, 2, /middle passage/).picture, lower);
  repeat(12, [3, "Up+C"], [4, "Up"]);
  repeat(9, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(27, [3, "Right+B"], [9, "Right"]);
  run([20], [30, "Right"], [20], [8, "Up"], [175]);
  assert.equal(at(9, 2, /sink past the fans/).largest, 24);
  repeat(4, [3, "A"], [30]);
  run([252, "Left"]);
  repeat(17, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([240, "Down"], [240, "Left"]);
  // 9e. The second pair clears the west passage to Return.
  const junction = at(9, 3, /above the junction/).picture;
  run([205, "Left"]);
  repeat(18, [3, "Up+C"], [4, "Up"]);
  repeat(30, [3, "Left+Up+C"], [3, "Left+Up+B"], [6, "Left+Up"]);
  run([16, "Right"]);
  repeat(20, [3, "Up+C"], [4, "Up"]);
  repeat(9, [3, "Left+B"], [9, "Left+Up"]);
  assert.equal(m.ram[RAM.ruins], 7);
  const lowerPath = at(9, 3, /lower globe/).picture;
  assert.notEqual(lowerPath, junction);
  run([236, "Down"], [25, "Right"], [155, "Down"]);
  repeat(42, [3, "Right+B"], [9, "Right"]);
  assert.equal(m.ram[RAM.ruins], 15);
  assert.notEqual(at(9, 3, /Return chest/).picture, lowerPath);
  run([72, "Left"]);
  repeat(12, [3, "Up+C"], [4, "Up"]);
  repeat(23, [3, "Left+Up+C"], [4, "Left+Up"]);
  repeat(29, [3, "Up+C"], [4, "Up"]);
  repeat(30, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([420, "Left"]);
  repeat(40, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([160, "Left"], [30], [6, "Up"], [180]);
  assert.ok(at(9, 3, /stopped fans/).magic.some((spell) => spell.name === "Return" && spell.full === 1 && spell.left === 1));
  repeat(4, [3, "A"], [30]);
  repeat(35, [3, "Right+Up+C"], [4, "Right+Up"]);
  run([80, "Right"], [275, "Down"]);
  repeat(22, [3, "Right+Up+C"], [4, "Right+Up"]);
  run([44, "Down"], [28, "Right"], [280, "Down"], [310, "Left"], [24, "Right"]);
  repeat(10, [3, "Up+C"], [4, "Up"]);
  repeat(34, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([29, "Left"]);
  repeat(26, [3, "Left+C"], [4, "Left"]);
  repeat(42, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([260, "Down"], [25, "Right"], [420, "Down"], [390, "Left"], [180]);
  at(9, 4, /long passage/);

  // 9f. Rise on the right, follow the bends down, then rise at the left.
  repeat(221, [3, "Right+Up+C"], [3, "Right+Up+B"], [6, "Right+Up"]);
  at(9, 7, /winding passage/);
  repeat(112, [3, "Left+Up+C"], [3, "Left+Up+B"], [6, "Left+Up"]);
  run([110, "Down"]);
  repeat(68, [3, "Right+B"], [9, "Right"]);
  run([120, "Down"]);
  repeat(62, [3, "Left+B"], [9, "Left"]);
  run([125, "Down"]);
  repeat(58, [3, "Right+B"], [9, "Right"]);
  run([120, "Down"]);
  repeat(75, [3, "Left+B"], [9, "Left"]);
  repeat(52, [3, "Up+C"], [4, "Up"]);
  repeat(24, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(74, [3, "Right+Up+C"], [3, "Right+Up+B"], [6, "Right+Up"]);
  at(9, 6, /right and dive/);
  repeat(56, [3, "Right+B"], [9, "Right"]);
  run([470, "Down"]);
  const floor = at(9, 5, /bottom passage/).picture;
  repeat(70, [3, "Left+B"], [9, "Left"]);
  repeat(38, [3, "Up+C"], [3, "Up+B"], [6, "Up"]);
  run([45]);
  repeat(130, [3, "Left+B"], [9, "Left"]);
  run([75]);
  repeat(45, [3, "Right+B"], [9, "Right"]);
  repeat(42, [3, "Right+Up+C"], [3, "Right+Up+B"], [6, "Right+Up"]);
  run([470, "Right"], [200, "Down"]);
  at(9, 5, /giant fish/);
  assert.equal(m.ram[RAM.ruins], 15);
  repeat(150, [3, "Left+B"], [9, "Left"]);
  assert.equal(m.ram[RAM.ruins], 31);
  assert.notEqual(at(9, 5, /opening on the left/).picture, floor);
  repeat(58, [3, "Left+Up+C"], [4, "Left+Up"]);
  run([350, "Left+Down"], [23, "Right"], [530, "Down"]);
  at(9, 8, /right to Poseidon/);
  assert.equal(m.ram[RAM.purapril], 0x9b);
  run([505, "Right"]);
  repeat(80, [3, "A"], [30]);
  run([480, "Left"]);
  assert.equal(m.ram[RAM.purapril], 0xbb);
  at(9, 8, /back up/);

  // 9g. Back through the squid passage. The upper fan is now clear.
  repeat(39, [3, "Up+C"], [4, "Up"]);
  repeat(55, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(25, [3, "Up+C"], [4, "Up"]);
  repeat(68, [3, "Left+Up+C"], [3, "Left+Up+B"], [6, "Left+Up"]);
  repeat(62, [3, "Right+Up+C"], [3, "Right+Up+B"], [6, "Right+Up"]);
  run([55, "Down"], [110, "Right"]);
  repeat(26, [3, "Up+C"], [4, "Up"]);
  repeat(10, [3, "Right+Up+C"], [4, "Right+Up"]);
  repeat(30, [3, "Up+C"], [4, "Up"]);
  run([164, "Right"], [128, "Left"], [230, "Down"]);
  at(9, 5, /Oasis Boots chest/);
  repeat(36, [3, "Up+C"], [4, "Up"]);
  run([50, "Left"]);
  repeat(19, [3, "Left+C"], [4, "Left"]);
  run([225, "Down"], [25], [6, "Up"], [180]);
  repeat(5, [3, "A"], [30]);
  const boots = at(9, 5, /Cast Return/);
  assert.equal(m.ram[RAM.owned + 3], 0x4c);
  assert.ok(boots.slots[3].owned.includes("Oasis Boots"));
  assert.equal(boots.slots[3].worn, "Marine Boots");
  run(
    [4, "Start"],
    [90],
    [3, "Down"],
    [20],
    [3, "Down"],
    [20],
    [3, "Right"],
    [20],
    [3, "A"],
    [55],
    [3, "Right"],
    [20],
    [3, "Down"],
    [20],
    [3, "Down"],
    [20],
    [3, "A"],
    [30],
    [3, "A"],
    [30],
    [4, "Start"],
    [90],
  );
  assert.equal(m.ram[RAM.slots], 5);
  run([2, "A"], [6, "A+Left"], [500]);
  const inn = read(m.snapshot().ram);
  assert.deepEqual([inn.area, inn.room, inn.shop.house], [6, 1, 8]);
  assert.equal(m.ram[RAM.usesLeft + 5], 0);
  assert.match(inn.goal ?? "", /stump shortcut/);

  // 10a. From the last inn, take the same shortcut as on the beach trip.
  run([13, "Right"], [20], [5, "Down"], [165]);
  at(6, 1, /stump shortcut/);
  repeat(10, [26, "Right+C"], [14, "Right"]);
  run([20], [10, "Left"], [20], [5, "Up"], [240]);
  at(6, 4, /right door/);
  run([96, "Right"], [26, "Right+C"], [6, "Right"], [25], [6, "Up"], [240]);
  at(5, 0, /right ladder/);
  run([432, "Right"], [20], [30, "Up+C"], [500, "Up"], [24, "Left+C"], [28], [26, "Left+C"], [70, "Left"]);
  repeat(6, [26, "Left+C"], [14, "Left"]);
  run([103, "Left"], [24], [30, "Up+C"], [440, "Up"], [26, "Right+C"], [29, "Right"], [25]);
  at(5, 0, /Put on the Oasis Boots/);
  const street = m.snapshot();
  run([6, "Up"], [160]);
  const counter = m.snapshot();
  const ask = (frames: number) => {
    run([frames, "Left"], [20], [6, "Up"], [200], [3, "A"], [205], [3, "A"], [200]);
    const { shop, gold } = read(m.snapshot().ram);
    assert.equal(gold, 373);
    assert.equal(shop.house, 19);
    assert.equal(shop.offer?.afford, false);
    return shop.offer!;
  };
  const excalibur = ask(51);
  assert.deepEqual([excalibur.name, excalibur.price], ["Excalibur", 2500]);
  assert.deepEqual(excalibur.change?.then, { ap: 4, dp: 2, sp: 1 });
  m.restore(counter);
  const steel = ask(30);
  assert.deepEqual([steel.name, steel.price], ["Steel Shield", 2000]);
  assert.equal(steel.change?.then.dp, 1, "the two-handed Trident still occupies both hands");
  m.restore(street);
  run([4, "Start"], [90], [3, "Down"], [20], [3, "Right"], [20], [3, "A"], [55], [3, "A"], [30], [3, "A"], [30], [4, "Start"], [120]);
  assert.equal(at(5, 0, /Maugham Desert/).slots[3].worn, "Oasis Boots");
  repeat(12, [26, "Right+C"], [14, "Right"]);
  at(5, 1, /Maugham Desert/);
  run([400, "Right"]);
  at(5, 3, /Maugham Desert/);
  repeat(22, [26, "Right+C"], [14, "Right"]);
  assert.equal(at(10, 5, /scorpions/).stats.sp, 6);
  repeat(54, [15, "Right+C"], [3, "Right+B"], [16, "Right"]);
  repeat(115, [3, "Right+B"], [8, "Right"]);
  at(10, 0, /sand pit/);
  repeat(16, [24, "Right+C"], [14, "Right"]);
  at(10, 1, /Strike the bats/);
  assert.deepEqual(shionAt(m.ram), [229, 299]);
  // 10b. From the sand, ride the lift to the two high belts and the Quake chest.
  repeat(12, [3, "Left+B"], [9, "Left"]);
  run([100]);
  repeat(28, [3, "Right+B"], [9, "Right"]);
  repeat(7, [26, "Right+C"], [12, "Right"]);
  run([25, "Right+C"], [4, "Right"], [26], [27, "C"], [77]);
  at(10, 1, /two short conveyors/);
  repeat(3, [26, "Right+C"], [14, "Right"]);
  run([15, "Right"], [25, "Right+C"], [24, "Right"], [20, "Right+C"], [150, "Right"], [22], [6, "Up"], [175]);
  repeat(5, [3, "A"], [30]);
  assert.deepEqual(
    at(10, 1, /back left/).magic.find((spell) => spell.name === "Quake"),
    { name: "Quake", left: 3, full: 3 },
  );
  repeat(5, [26, "Left+C"], [14, "Left"]);
  run(
    [26, "Left+C"],
    [64, "Left"],
    [26, "Left+C"],
    [65, "Left"],
    [26, "Left+C"],
    [31, "Left"],
    [46],
    [26, "Left+C"],
    [10, "Left"],
    [8],
    [26, "Left+C"],
    [32, "Left"],
    [26, "Left+C"],
    [93, "Left"],
    [25, "Left+C"],
    [25, "Left"],
  );
  repeat(5, [26, "Left+C"], [12, "Left"]);
  // The diving bats leave lifts behind. Alternate left and right as each rises.
  at(10, 1, /Strike the bats/);
  repeat(2, [3, "Left+B"], [9, "Left"]);
  repeat(6, [3, "B"], [9]);
  run([17, "Left"], [23, "Left+C"]);
  repeat(8, [3, "Left+B"], [9, "Left"]);
  run([22, "Left+C"], [21, "Left"], [8, "Right"], [3, "Right+B"], [90], [72, "Right"], [9, "Left"], [3, "Left+B"], [113]);
  repeat(2, [26, "Left+C"], [12, "Left"]);
  run([26, "Left+C"], [12], [26, "C"], [23], [15, "Right"], [22, "Right+C"], [54], [16, "Left"], [19, "Left+C"], [17]);
  assert.deepEqual(shionAt(m.ram), [85, 353]);
  run(
    [3, "B"],
    [26],
    [14, "Right"],
    [18, "Right+C"],
    [75],
    [3, "B"],
    [129],
    [15, "Left"],
    [19, "Left+C"],
    [23],
    [3, "B"],
    [187],
    [15, "Right"],
    [16, "Right+C"],
    [34],
    [11, "Left"],
    [39],
  );
  assert.deepEqual(shionAt(m.ram), [131, 24]);
  run([24, "C"], [155, "Right"]);
  at(10, 0, /east to the well/);

  // 10c. Jump off the very top of the ladder for Shield. Swim with the Trident.
  repeat(14, [24, "Right+C"], [14, "Right"]);
  repeat(50, [3, "Right+B"], [9, "Right"]);
  at(10, 3, /ladder in the well/);
  repeat(4, [26, "Right+C"], [14, "Right"]);
  run([15, "Right"], [24], [70, "Down"], [130]);
  at(10, 2, /Shield chest/);
  run([26, "Left+C"], [43, "Left"], [21], [6, "Up"], [180]);
  repeat(5, [3, "A"], [30]);
  const shieldMagic = at(10, 2, /Equip the Trident and Marine Boots/);
  assert.deepEqual(
    shieldMagic.magic.find((spell) => spell.name === "Shield"),
    { name: "Shield", left: 2, full: 2 },
  );
  run(
    [4, "Start"],
    [90],
    [3, "Down"],
    [20],
    [3, "Right"],
    [20],
    [3, "A"],
    [55],
    [3, "Down"],
    [20],
    [3, "A"],
    [30],
    [3, "A"],
    [30],
    [4, "Start"],
    [120],
  );
  assert.equal(at(10, 2, /dive into the opening/).slots[3].worn, "Marine Boots");
  run([65, "Right"], [45], [61, "Left"], [80], [36, "Left"], [195, "Down"]);
  at(10, 7, /spikes and up/);
  run([85, "Right"], [180, "Down"]);
  repeat(64, [3, "Right+B"], [9, "Right"]);
  run([305, "Left"]);
  repeat(20, [3, "Up+C"], [4, "Up"]);
  repeat(8, [3, "Right+Up+C"], [4, "Right+Up"]);
  run([44], [9, "Left"], [25]);
  assert.equal(m.ram[RAM.items + 3], 0);
  run([60, "Down"], [6], [7, "Up"], [180]);
  repeat(6, [3, "A"], [30]);
  assert.ok(at(10, 7, /back under the wall/).items.some((item) => item.name === "Sun-Key"));
  assert.equal(m.ram[RAM.items + 3], 1);
  run([85, "Left"], [130, "Down"], [200, "Right"]);
  repeat(30, [3, "Up+C"], [4, "Up"]);
  repeat(70, [3, "Left+C"], [3, "Left+B"], [7, "Left"]);
  repeat(20, [3, "Up+C"], [4, "Up"]);
  run([23, "Left"]);
  repeat(10, [3, "Up+C"], [4, "Up"]);
  at(10, 2, /Climb both ladders/);
  repeat(7, [3, "Right+Up+C"], [4, "Right+Up"]);
  run(
    [250, "Up"],
    [20],
    [4, "Start"],
    [90],
    [3, "Down"],
    [20],
    [3, "Right"],
    [20],
    [3, "A"],
    [55],
    [3, "A"],
    [30],
    [3, "A"],
    [30],
    [4, "Start"],
    [120],
    [4, "Start"],
    [90],
    [3, "A"],
    [55],
    [3, "A"],
    [30],
    [3, "A"],
    [30],
    [4, "Start"],
    [120],
    [13, "Right"],
    [26, "Right+C"],
    [5, "Right"],
    [21],
    [30, "Up+C"],
    [475, "Up"],
  );
  const outside = at(10, 3, /east to the pyramid/);
  assert.equal(outside.slots[0].worn, "Gradius");
  assert.equal(outside.slots[3].worn, "Oasis Boots");
  run([17, "Right"], [26, "Right+C"], [45, "Right"]);
  repeat(30, [26, "Right+C"], [14, "Right"]);
  repeat(182, [3, "Right+B"], [9, "Right"]);
  run([28], [37, "Left"], [23]);
  at(10, 3, /middle door on this screen/);
  run([6, "Up"], [190]);
  at(11, 0, /rope above the door/);
  run([9, "Left"], [20], [23, "Up+C"], [620, "Up"]);
  at(11, 1, /rope above the door/);
  // Without Up, Shion falls from the rope into 11/0. Check the blank
  // interval as well as the visible frames covered by checkRoom.
  const fall = new Genesis(us!, { render: drawWide, sound: false, cartridge: readCartridge(us!, game.cartridge) });
  fall.restore(m.snapshot());
  fall.setButtons(0, 0);
  const view = game.wideView!(fall);
  view.viewWidth = 640;
  view.viewHeight = 360;
  let cleared = 0;
  let resumed = false;
  for (let i = 0; i < 150; i++) {
    const blank = !(fall.vdp.reg[1] & 0x40);
    view.beforeFrame();
    fall.runFrame();
    if (blank) {
      assert.equal(fall.renderer!.left, 0);
      cleared = Math.max(cleared, planeMismatches(fall, 0));
    } else if (cleared && fall.renderer!.left) {
      assert.equal(fall.ram[RAM.room], 0);
      resumed = true;
    }
  }
  assert.equal(cleared, 144);
  assert.ok(resumed, "the lower room widens again after the fade");
  run([1150, "Up"]);
  at(11, 2, /Moon Key/);
  assert.equal(m.ram[RAM.items + 4], 0);
  run([98, "Left"], [25], [6, "Up"], [185]);
  repeat(5, [3, "A"], [30]);
  assert.equal(m.ram[RAM.items + 4], 1);
  assert.ok(at(11, 2, /cross the conveyor/).items.some((item) => item.name === "Moon-Key"));
  // 10d. Land on the raised switch. The rope becomes a bridge at floor level.
  run([84, "Right"], [26, "Right+C"], [80, "Right"], [60], [100, "Left"], [28]);
  const openShaft = at(11, 2, /jump onto the switch/).picture;
  assert.equal(m.ram[RAM.pyramid], 0);
  run([25, "C"], [55]);
  assert.equal(m.ram[RAM.pyramid], 1);
  assert.notEqual(at(11, 2, /bridge to the left/).picture, openShaft);
  repeat(64, [3, "Left+B"], [9, "Left"]);
  at(11, 1, /chest on the left/);
  run([69, "Right"], [12], [6, "Up"], [180]);
  repeat(5, [3, "A"], [30]);
  assert.ok(at(11, 1, /next switch/).items.some((item) => item.name === "Elixir"));
  assert.equal(checked.size, 42);
});

const beach = localPath("states/wonder-boy-in-monster-world/beachend.state");
test("Hearts Never lost for the beach fixture, Map refreshes for all three music doors", {
  skip: !us ? "no US/Europe ROM" : !existsSync(beach) && "no beach position",
}, () => {
  const m = new Genesis(us!, { sound: false, cartridge: readCartridge(us!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(beach))) as MachineState);
  assert.equal(m.applyPatch(HEARTS_NEVER_LOST), "done");
  const panels = panelReader(m);
  const doors: number[] = [];
  const pictures = new Set<string>();
  reachKnight(m, (place) => {
    if (!["first platform", "second platform", "third platform", "boss door"].includes(place)) return;
    const door = musicDoor(us!, m.ram);
    assert.notEqual(door, null);
    doors.push(door!);
    pictures.add(panels().key);
  });
  assert.deepEqual(doors, [1, 2, 3, 0]);
  assert.equal(pictures.size, 4);
});
