import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { drawWide } from "../../../wideview/render.ts";
import { GAMES } from "../../index.ts";
import { game } from "../module.ts";
import { file, selectActs, visitRows } from "../bot/play.ts";
import { pagePanels, readAct } from "../companion/pagepanels.ts";
import { wideView } from "../wideview.ts";
test("Status registered, clear outside an act", () => {
  assert.equal(GAMES.find((k) => k.game === game)?.pagePanels, pagePanels);
  assert.equal(readAct(new Uint8Array(65536), null), null);
});
test("Vine to Sound Test by buttons, counters, map and displays on four acts", { skip: !existsSync(file), timeout: 120000 }, () => {
  const rom = new Uint8Array(readFileSync(file));
  const places = ["Angel Island · Act 1", "Angel Island · Act 1", "Angel Island · Act 2", "Hydrocity · Act 1", "Marble Garden · Act 1"];
  selectActs(rom, (name, plain) => {
    const v = pagePanels.open!({ rom, kept: {}, keep() {} }).observe(plain.ram).act!;
    assert.equal(v.place, places.shift());
    assert.equal(v.lives, 3);
    if (name === "beach") {
      assert.equal(v.rings, 11);
      assert.equal(v.dots.length, 3);
      assert.equal(v.time, "0:05");
    }
    if (name === "vine") assert.equal(v.rings, 14);
    assert.ok(v.rows.some((row) => row.includes("1")) && v.rows.some((row) => row.includes("0")));
    assert.ok(v.hero.x >= 60 && v.hero.x < 61 && v.hero.y >= 32 && v.hero.y < 33);
    const m = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
    m.restore(plain.snapshot());
    const middle = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
    middle.restore(plain.snapshot());
    const original = wideView(middle);
    original.viewWidth = 640;
    original.viewHeight = 360;
    const rules = wideView(m);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    rules.panelsAtEdges = true;
    let drawn = 0,
      rings = 0,
      objects = 0;
    for (let f = 0; f < 130; f++) {
      original.beforeFrame();
      middle.setButtons(0, buttonMask("Right"));
      middle.runFrame();
      rules.beforeFrame();
      m.setButtons(0, buttonMask("Right"));
      m.runFrame();
      if (rules.scene !== "act") continue;
      const { spriteSet: set, spriteEntry: e } = rules.map;
      if (set[0] === 2) {
        assert.equal(e[0] + 160, 32);
        assert.equal(e[1] + 68, 13);
        const last = set.lastIndexOf(2);
        assert.equal(e[last * 4 + 1] + 68, 331);
        if (!drawn) {
          assert.deepEqual(m.ram, middle.ram);
          const a = m.renderer!,
            b = middle.renderer!;
          assert.equal(a.outWidth, 640);
          for (const y of [13, 331]) {
            let different = 0;
            for (let row = y; row < y + 16; row++)
              for (let col = 32; col < 80; col++) {
                const i = row * 640 + col;
                if (a.pixels[i] !== b.pixels[i]) different++;
              }
            assert.ok(different > 10, name + " visible corner " + y);
          }
        }
        drawn++;
      }
      rings += rules.lastRings;
      for (let i = 0; i < (rules.lastDraw?.count ?? 0); i++) {
        const p = rules.map.extraEntry,
          x = p[i * 4],
          y = p[i * 4 + 1],
          size = p[i * 4 + 2];
        if (x < 480 && y < 292 && x + (((size >> 2) & 3) + 1) * 8 > -160 && y + ((size & 3) + 1) * 8 > -68) objects++;
      }
    }
    console.log(name, v.dots.length, drawn, rings, objects);
    assert.ok(drawn > 0);
    assert.ok(objects > 0);
    if (name === "island-two" || name === "marble") assert.ok(rings > 0);
    assert.notEqual(readAct(m.ram, rom)?.time, v.time);
    rules.panelsAtEdges = false;
    rules.beforeFrame();
    m.runFrame();
    assert.equal(rules.map.spriteSet.includes(2), false);
  });
  assert.equal(places.length, 0);
});

test("Sound Test rows, title card identities and one-player openings", { skip: !existsSync(file), timeout: 240000 }, () => {
  const rom = new Uint8Array(readFileSync(file));
  const m = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
  visitRows(rom, (row, plain) => {
    for (let i = 0; i < 185; i++) plain.runFrame();
    const v = readAct(plain.ram, rom);
    if (row === 23) {
      assert.equal(plain.ram[0xf600], 40);
      assert.equal(v, null);
      return;
    }
    assert.ok(v);
    const zone = [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 22, 10, 11, 12][row >> 1];
    assert.equal(plain.ram[0xfe10], zone);
    const base = [
      "Angel Island",
      "Hydrocity",
      "Marble Garden",
      "Carnival Night",
      "IceCap",
      "Launch Base",
      "Mushroom Hill",
      "Flying Battery",
      "Sandopolis",
      "Lava Reef",
      "Lava Reef",
      "Sky Sanctuary",
      "Death Egg",
      "Zone $C",
    ][row >> 1];
    assert.equal(
      v.place,
      row === 20 ? "Lava Reef · Act 2" : row === 21 ? "Hidden Palace" : row === 22 ? "Sky Sanctuary" : base + " · Act " + ((row % 2) + 1),
    );
    assert.equal(v.lives, 3);
    assert.equal(v.rows.length, 64);
    m.restore(plain.snapshot());
    const rules = wideView(m);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    rules.panelsAtEdges = true;
    let grown = 0,
      counters = 0,
      objects = 0,
      rings = 0;
    m.setButtons(0, buttonMask("Right"));
    for (let i = 0; i < 100; i++) {
      rules.beforeFrame();
      m.runFrame();
      if (rules.scene !== "act" || m.renderer!.outWidth !== 640) continue;
      grown++;
      if (rules.map.spriteSet[0] === 2) counters++;
      rings += rules.lastRings;
      for (let j = 0; j < (rules.lastDraw?.count ?? 0); j++) {
        const p = rules.map.extraEntry,
          x = p[j * 4],
          y = p[j * 4 + 1],
          size = p[j * 4 + 2];
        if (x < 480 && y < 292 && x + (((size >> 2) & 3) + 1) * 8 > -160 && y + ((size & 3) + 1) * 8 > -68) objects++;
      }
    }
    if (row > 0 && row !== 26) {
      assert.ok(v.rows.join("").includes("1") && v.rows.join("").includes("0"), v.place);
      assert.ok(grown > 0 && counters > 0, v.place);
      if ([1, 2, 3, 4, 6, 9, 11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 24, 25].includes(row)) assert.ok(objects > 0, v.place);
      if ([1, 4, 9, 16, 24].includes(row)) assert.ok(rings > 0, v.place);
    }
    console.log(row, v.place, v.lives, v.rows.join("").includes("1"), grown, counters, objects, rings);
  });
});
