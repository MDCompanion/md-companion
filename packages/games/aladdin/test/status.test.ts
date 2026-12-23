// Aladdin's status panel: the view from invented work RAM (ASCII digits, health and its largest,
// off outside a level), the panel's rows, and (with a local game file, skipped without it) by
// buttons from power-on: off at the title, then the Market's start (10 apples, no gems, 3 lives,
// health 8 of 8, 1 continue), and after the first hit health one less with its largest unchanged.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { TO_PLAY, frames, walkRight } from "../buttons.ts";
import { statusRows } from "../companion/pagepanels.ts";
import { RAM, aladdinView } from "../status.ts";
import type { AladdinView } from "../status.ts";

function inLevel(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[RAM.state] = 0x90;
  ram[RAM.state + 1] = 0xd2;
  ram.set([0x31, 0x32, 0x30, 0x35], RAM.apples);
  ram[RAM.health] = 5;
  ram[RAM.largest] = 8;
  ram[RAM.lives] = 0x32;
  ram[RAM.continues] = 2;
  return ram;
}

test("the view: digits as the game keeps them, off outside a level or when the bytes do not read", () => {
  assert.deepEqual(aladdinView(inLevel()), {
    on: true,
    level: "Agrabah Market",
    apples: 12,
    gems: 5,
    lives: 2,
    health: 5,
    largest: 8,
    continues: 2,
  });
  const title = inLevel();
  title[RAM.state + 1] = 0xd3;
  assert.equal(aladdinView(title).on, false, "not a level's state");
  const blank = inLevel();
  blank[RAM.apples] = 0x20;
  assert.equal(aladdinView(blank).on, false, "apples not digits");
  assert.deepEqual(
    statusRows(aladdinView(inLevel())).map((r) => r[0] + " " + r[1]),
    ["Health 5 of 8", "Lives 2", "Apples 12", "Gems 5", "Continues 2"],
  );
});

const found = findGames().find((g) => g.known.game.id === "aladdin");

test("by buttons: off at the title, the Market's start, then health one less after the first hit", {
  skip: found ? false : "no Aladdin ROM found",
}, () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(found!.path))));
  const toPlay = frames(TO_PLAY);
  let titleOff = 0;
  toPlay.forEach((b, f) => {
    m.setButtons(0, b);
    m.runFrame();
    if (f > 300 && f < 900 && !aladdinView(m.ram).on) titleOff++;
  });
  assert.equal(titleOff, 599, "off through the logos and the title");
  assert.deepEqual(aladdinView(m.ram), {
    on: true,
    level: "Agrabah Market",
    apples: 10,
    gems: 0,
    lives: 3,
    health: 8,
    largest: 8,
    continues: 1,
  });
  let hit: AladdinView | null = null;
  for (const b of walkRight(600)) {
    m.setButtons(0, b);
    m.runFrame();
    const v = aladdinView(m.ram);
    if (v.on && v.health < v.largest) {
      hit = v;
      break;
    }
  }
  assert.ok(hit, "a hit in the Market's first 600 frames of walking");
  assert.equal(hit!.health, 7);
  assert.equal(hit!.largest, 8);
});
