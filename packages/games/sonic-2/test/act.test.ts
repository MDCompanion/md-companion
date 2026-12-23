import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { GAMES } from "../../index.ts";
import { starts } from "../bot/starts.ts";
import { wideView, TWO_PLAYER, MODE_LEVEL, GAME_MODE } from "../wideview.ts";
import { pagePanels, scores } from "../companion/pagepanels.ts";
import { actView, WIDTH, HEIGHT } from "../status.ts";
const found = findGames().find((g) => g.known.game.id === "sonic-2");
test("map and scores only in a one-player act", () => {
  assert.equal(GAMES.find((g) => g.game.id === "sonic-2")?.pagePanels, pagePanels);
  const sample = new Uint8Array(65536);
  sample[0xb000] = 1;
  assert.equal(actView(sample), null);
  sample[GAME_MODE] = MODE_LEVEL;
  assert.ok(actView(sample));
  sample[TWO_PLAYER + 1] = 1;
  assert.equal(actView(sample), null);
});
test("five one-player starts show the player, local landscape and both corners", { skip: !found, timeout: 120000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const samples = [
    ["Emerald Hill 1", 4, 100, 1245, 557],
    ["Emerald Hill 2", 0, 0, 1307, 541],
    ["Chemical Plant 1", 6, 0, 1193, 512],
    ["Chemical Plant 2", 0, 0, 1141, 203],
    ["Aquatic Ruin 1", 0, 0, 982, 957],
  ] as const;
  let index = 0,
    flashed = false;
  starts(rom, (m, name) => {
    const [title, rings, score, x, y] = samples[index++];
    const v = actView(m.ram)!;
    assert.equal(v.title, title);
    assert.deepEqual(scores(v), [
      ["Rings", String(rings)],
      ["Time", "0:08"],
      ["Score", String(score)],
      ["Lives", "3"],
    ]);
    assert.equal(v.map.u, WIDTH / 2 + (x % 16) / 16);
    assert.equal(v.map.v, y / 16 - Math.max(0, Math.floor(y / 16) - HEIGHT / 2));
    assert.ok(v.map.rows.some((row) => /[1-4]/.test(row)));
    assert.ok(v.map.rings.length > 0);
    if (name === "plant-1") {
      // The first six rings are gone. The next row starts beyond three console widths.
      assert.equal(v.map.rings.length, 2);
      assert.equal(v.map.rings[0].u - v.map.u, (2322 - x) / 16);
    }
    const wide = new Genesis(rom, { render: drawWide, sound: true });
    wide.restore(m.snapshot());
    const rules = wideView(wide);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    rules.panelsAtEdges = true;
    let moved = 0;
    for (let i = 0; i < 160; i++) {
      m.setButtons(0, buttonMask("Right"));
      wide.setButtons(0, buttonMask("Right"));
      rules.beforeFrame();
      if (rules.scene === "act") {
        const { spriteSet, spriteEntry } = rules.map;
        assert.equal(spriteSet.filter((s) => s === 2).length, 10, name);
        assert.deepEqual([...spriteEntry.slice(0, 3)], [-144, -60, 13]);
        assert.deepEqual([...spriteEntry.slice(32, 35)], [-144, 268, 5]);
        if ((spriteEntry[23] & 0xffff) === 0x86d2) flashed = true;
        moved++;
      }
      m.runFrame();
      wide.runFrame();
    }
    assert.ok(moved > 60, name + " " + moved);
    assert.deepEqual(wide.ram, m.ram);
    assert.equal(wide.renderer!.outWidth, 640);
    rules.panelsAtEdges = false;
    rules.beforeFrame();
    assert.ok(rules.map.spriteSet.every((s) => !s));
  });
  assert.equal(index, 5);
  assert.ok(flashed);
});
