// Read the local cartridge and resume places reached by buttons. No patches.
// The route and its sources are in ../bot/peak.ts.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { toPeak, toParma } from "../bot/peak.ts";
import { encodeState, decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { readGameStyle, contrast } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { SOV_STYLE } from "../gamestyle.ts";
import { SOV_TEXT } from "../companion/panelstyle.ts";
import { game } from "../module.ts";
import { openCompanion, SEEN_FILE } from "../companion.ts";
import { OFF, type MapView } from "../panels.ts";
import { dashboard, pagePanels, mapLine, mapPlan, SQUARE_COLOUR } from "../companion/pagepanels.ts";

const found = findGames().find((g) => g.known.game === game);
const path = (name: string) => join(localPath("states/sword-of-vermilion"), name + ".state");
const needs = (...names: string[]) => ({ skip: (!found || names.some((n) => !existsSync(path(n)))) && "no ROM or states" });
const bar = { width: 200, height: 960, mm: 200 / 46 };
const short = { width: 120, height: 184, mm: 3 };

function start(name: string) {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const m = new Genesis(rom, { render: false, sound: false, battery: true, cartridge: readCartridge(rom, game.cartridge) });
  const load = (n: string) => m.restore(decodeState(new Uint8Array(readFileSync(path(n)))) as never);
  load(name);
  const kept: Record<string, unknown> = {};
  const open = () =>
    openCompanion({
      rom,
      kept,
      keep: (key, value) => {
        kept[key] = value;
      },
    });
  const logic = open();
  const view = () => logic.observe(m.ram);
  const frames = (n: number, key = "") => {
    m.setButtons(0, key ? buttonMask(key) : 0);
    while (n-- > 0) m.runFrame();
  };
  const go = (key: string, n: number) => {
    frames(n, key);
    frames(16);
    return view();
  };
  return { m, go, frames, view, load, open, kept };
}

// Compare the separate, wrapped buffer used at $39F0 with the panel's
// squares for the current camera. Include the last row before wrap.
function compare(m: Genesis, map: MapView) {
  const w = (i: number) => m.ram[i] * 256 + m.ram[i + 1];
  const left = w(0xc40e),
    top = w(0xc410);
  let count = 0;
  for (let y = Math.ceil(top / 16); y < Math.floor((top + 224) / 16); y++) {
    for (let x = Math.ceil(left / 16); x < Math.floor((left + 320) / 16); x++) {
      const kind = w(0x2000 + (y & 31) * 256 + (x & 31) * 4 + 130) >>> 12;
      const letter = map.rows[y][x];
      assert.ok(SQUARE_COLOUR[letter]);
      assert.equal(".DX".includes(letter), [0, 2, 3, 14, 15].includes(kind), `step ${x},${y}`);
      count++;
    }
  }
  return count;
}

test("the default page has the Journey bar, blank before play", () => {
  assert.equal(pagePanels.margin?.id, "journey");
  assert.equal(dashboard(OFF, bar), null);
});

test(
  "Wyclif street to both floors, Talk, return and reload: only visible blocks persist, door locks follow the story",
  needs("wyclif-start"),
  () => {
    const { m, go, frames, view, load, open, kept } = start("wyclif-start");
    const first = view();
    assert.equal(pagePanels.follow?.(OFF), null);
    assert.deepEqual(first.map.hero, { x: 13, y: 43, facing: "north" });
    assert.equal(pagePanels.panels[0].tabLabel?.(first), "Wyclif");
    assert.equal(first.map.seen, 280);
    assert.equal(first.map.rows[11][9], " ");
    assert.equal(first.map.rows[39][9], "L");
    assert.equal(first.map.rows[40][13], "#");
    assert.equal(first.map.rows[44][13], "#");
    assert.equal(compare(m, first.map), 280);
    assert.match(mapLine(first.map), /Copper/);
    assert.match(first.travel.hint, /Blade/);
    assert.equal(pagePanels.follow?.(first), "map");
    assert.equal(dashboard(first, bar)?.inset, true);
    assert.equal(dashboard(first, short)?.inset, false);
    assert.equal(mapPlan(first.map, 1200, 720, null).cell, 16);
    const against = go("Up", 40);
    assert.equal(against.map.hero?.y, 41);
    assert.equal(go("Left", 144).map.hero?.x, 4);
    const north = go("Up", 448);
    assert.equal(north.map.hero?.y, 13);
    assert.equal(north.map.rows[11][9], "D");
    assert.ok(compare(m, north.map) >= 247);
    const door = go("Right", 80);
    assert.ok(door.map.seen > first.map.seen);
    assert.equal(door.map.rows[13][40], " ");
    const record = kept[SEEN_FILE];
    assert.equal(go("Up", 32).map.on, false);
    const inside = go("", 245);
    assert.equal(inside.map.local, "Indoors");
    assert.match(inside.travel.hint, /stairs/);
    assert.equal(compare(m, inside.map), 280);
    assert.equal(inside.map.rows[1][6], "D");
    assert.equal(inside.map.rows[13][9], "X");
    go("Left", 48);
    go("Up", 176);
    go("", 210);
    const upstairs = go("Down", 32);
    assert.equal(upstairs.map.local, "Upstairs");
    assert.match(upstairs.travel.hint, /Talk/);
    assert.equal(compare(m, upstairs.map), 280);
    assert.equal(m.ram[0xc720], 0);
    for (let i = 0; i < 98; i++) {
      frames(4, "C");
      frames(26);
      if (i < 2) assert.equal(m.ram[0xc417], 4 + i);
    }
    assert.equal(m.ram[0xc720], 255);
    assert.equal(view().party.kims, 200);
    assert.equal(view().travel.hint, "");
    go("Up", 32);
    go("Left", 16);
    go("", 240);
    go("Down", 160);
    go("Right", 48);
    go("Down", 32);
    assert.equal(kept[SEEN_FILE], record);
    const back = go("", 240);
    assert.equal(back.map.local, "Wyclif");
    assert.equal(back.map.rows[39][9], "D");
    assert.equal(back.map.rows[44][13], "X");
    assert.match(back.travel.hint, /shop/);
    assert.equal(compare(m, back.map), 280);
    load("wyclif-start");
    const again = open().observe(m.ram);
    assert.equal(again.map.rows[11][9], "D");
    assert.equal(again.map.rows[39][9], "L");
    assert.equal(again.travel.hint, first.travel.hint);
  },
);

test("the bar follows an enemy reward, the last hit point and defeat", needs("fight-last-blow"), () => {
  const { frames, view } = start("fight-last-blow");
  const initial = dashboard(view(), bar)!;
  assert.equal(pagePanels.follow?.(view()), "party");
  assert.equal(initial.name, "Battle");
  assert.equal(initial.inset, false);
  assert.equal(initial.hp.text, "HP  33 / 33");
  assert.equal(initial.mp.percent, 100);
  assert.equal(initial.next, "90 XP to go");
  assert.match(initial.hint, /C/);
  frames(10);
  const won = dashboard(view(), bar)!;
  assert.equal(won.next, "88 XP to go");
  assert.equal(won.kims, "102 kims");
  frames(150);
  const low = dashboard(view(), short)!;
  assert.equal(low.hint, "");
  assert.equal(low.danger, true);
  assert.equal(low.hp.text, "HP  1 / 33");
  assert.equal(low.hp.percent, 100 / 33);
  frames(210);
  assert.equal(view().party.hp, 0);
  assert.equal(dashboard(view(), bar), null);
  assert.equal(pagePanels.follow?.(view()), null);
  frames(230);
  assert.equal(view().party.hp, 33);
  assert.equal(view().party.kims, 51);
});

test("the gate reopens the streets, the cave mouth leads to darkness", needs("outside-wyclif", "cave-mouth", "cave-room-0"), () => {
  const { go, view, load } = start("outside-wyclif");
  assert.equal(dashboard(view(), bar)?.name, "Overworld");
  go("Down", 4);
  const gate = go("", 194);
  assert.equal(gate.map.local, "Wyclif");
  assert.equal(gate.travel.hint, "");
  assert.equal(gate.map.rows[44][13], "X");
  load("cave-mouth");
  go("Up", 4);
  go("", 384);
  const cave = dashboard(view(), bar)!;
  assert.equal(cave.name, "Cave 0");
  assert.equal(cave.inset, true);
  assert.match(cave.hint, /Dark/);
  load("cave-room-0");
  assert.equal(dashboard(view(), bar)?.hint, cave.hint);
});
test(
  "C opens a readable menu with the same letters in town, on the road and in the first room",
  needs("wyclif-start", "outside-wyclif", "cave-room-0"),
  () => {
    const { m, load, frames } = start("wyclif-start");
    let letters = "";
    for (const name of ["wyclif-start", "outside-wyclif", "cave-room-0"]) {
      load(name);
      frames(5, "C");
      frames(40);
      const style = readGameStyle(SOV_STYLE, m.vdp)!;
      assert.ok(style && lookFits(style, SOV_TEXT));
      assert.ok(contrast(style.text, style.back) > 15);
      if (letters) assert.equal(style.glyphs, letters);
      letters = style.glyphs;
    }
  },
);

test("Wyclif gate to Peak, then the cave map, Wisdom, the return and Parma with no patches", needs("outside-wyclif", "cave-room-0"), () => {
  const { m, load, view } = start("outside-wyclif");
  assert.match(view().travel.hint, /Peak/);
  toPeak(m);
  assert.match(view().travel.hint, /Open/);
  load("cave-room-0");
  const hints: Record<string, RegExp> = {
    open: /Take/,
    map: /old man/,
    elder: /old man/,
    wisdom: /Wyclif/,
    outside: /Wyclif/,
    wyclif: /behind/,
    road: /Parma/,
    north: /Parma/,
    parma: /king/,
  };
  const stops = new Map<string, Uint8Array>();
  toParma(m, (point) => stops.set(point, encodeState(m.snapshot())));
  assert.deepEqual([...stops.keys()], Object.keys(hints));
  for (const [point, save] of [...stops].reverse()) {
    m.restore(decodeState(save) as never);
    const v = view();
    assert.match(v.travel.hint, hints[point], point);
    if (point === "open" || point === "map") assert.equal(v.map.revealed, Number(point === "map"));
    if (point === "parma") {
      if (existsSync(path("parma-gate"))) {
        load("parma-gate");
        assert.deepEqual(view().travel, v.travel);
        assert.deepEqual(view().map.hero, v.map.hero);
        assert.equal(view().party.hp, v.party.hp);
      }
      assert.equal(v.party.hp, 3);
      assert.equal(v.map.local, "Parma");
    }
  }
  load("cave-room-0");
  assert.match(view().travel.hint, /Dark.*Open/);
});
