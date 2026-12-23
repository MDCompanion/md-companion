// BattleTech's way into each mission (bot/reach.ts): the presses that type
// a password on the grid, and (with the player's ROM, skipped without it) buttons alone reach all
// five missions from power-on, where the game's mission word is the expected one, and the wide view
// grows on the first frame of play on mission 2 and keeps the console's middle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { GRID, MISSIONS, frames, reachMission, typePassword } from "../bot/reach.ts";
import { MISSION } from "../status.ts";
import { BattleTechWideView, playLayout } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "battletech");

test("a password typed on the grid: one press a square, A on each letter, the cursor staying where it was", () => {
  assert.deepEqual(GRID[1], "BCDFGHJKLM");
  // B is one down from 0; then L is eight right of B.
  const presses = typePassword("BL")
    .filter(([, b]) => b)
    .map(([, b]) => b);
  assert.deepEqual(presses, ["Down", "A", ...Array(8).fill("Right"), "A"]);
  assert.throws(() => typePassword("BAT"), /not on the password grid/);
  // Every mission's password is on the grid.
  for (const m of MISSIONS) {
    assert.equal(m.password.length, 6);
    assert.ok(typePassword(m.password).length > 0);
  }
  assert.deepEqual(
    MISSIONS.map((m) => m.planet),
    ["Alshain", "Satalice", "Ridderkerk", "Avon", "Comstar"],
  );
  assert.ok(frames(reachMission(5)) < 4500);
});

test("buttons alone reach each of the five missions by its password", { skip: found ? false : "no BattleTech ROM found" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  for (const m of MISSIONS) {
    const g = new Genesis(rom, { render: m.n === 2 && drawWide });
    const rules = m.n === 2 ? new BattleTechWideView(g) : null;
    if (rules) {
      rules.viewWidth = 480;
      rules.viewHeight = 270;
    }
    let firstPlay = -1;
    let firstGrown = -1;
    for (const [n, b] of reachMission(m.n)) {
      for (let i = 0; i < n; i++) {
        rules?.beforeFrame();
        g.setButtons(0, b ? buttonMask(b) : 0);
        g.runFrame();
        if (rules && firstPlay < 0 && rules.inPlay()) firstPlay = g.frame;
        if (rules && firstGrown < 0 && g.renderer!.outWidth > 320) firstGrown = g.frame;
      }
    }
    assert.equal((g.ram[MISSION] << 8) | g.ram[MISSION + 1], m.word, m.planet);
    if (rules) {
      assert.ok(playLayout(g));
      // The guard first holds at the dark frame that starts play, and the picture grows on the next.
      assert.ok(firstPlay > 0 && firstGrown > 0 && firstGrown - firstPlay <= 1, `play ${firstPlay}, grown ${firstGrown}`);
      assert.equal(g.renderer!.outWidth, 480);
    }
  }
});
