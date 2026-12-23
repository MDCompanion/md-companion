// "Second screen theme: Game" for Ecco: The Tides of Time: shares Ecco the Dolphin's $5C0 ASCII
// font and deep ocean palette; reads live in levels that keep the font (Big Water) and falls back
// to a hidden power-on copy swimming to the password/options screen when a level overwrites $5C0.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { contrast, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { localPath } from "../../shared/localdata.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { TIDES_PANEL_TEXT } from "../companion/panelstyle.ts";
import { readTidesStyle, TIDES_STYLE, tidesStyleWatch } from "../gamestyle.ts";

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

test("Ecco 2's style reader accepts valid $5C0 tiles and ocean palette and refuses invalid tiles", () => {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  cram[4] = 0xeee;
  cram[6] = 0xeca;
  cram[7] = 0xe8a;
  cram[8] = 0xe68;
  cram[9] = 0xe44;
  cram[14] = 0x622;
  cram[15] = 0x422;
  for (let code = 1; code <= TIDES_STYLE.lastCode; code++) {
    if (!TIDES_STYLE.charOf(code)) continue;
    fillTile(vram, TIDES_STYLE.fontTile + code, (x, y) => (y === 2 && x >= 2 && x <= 5 ? 4 : y === 1 || y === 3 ? 15 : 0));
  }
  const style = readTidesStyle(vram, cram);
  assert.ok(style);
  assert.equal(style.text, "#eeeeee");
  assert.equal(style.back, "#222244");
  assert.ok(lookFits(style, TIDES_PANEL_TEXT));
  vram[(TIDES_STYLE.fontTile + 33) * 32] = 0x99;
  assert.equal(readTidesStyle(vram, cram), null);
});

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");
const bigWaterState = localPath("states/ecco-tides-of-time/big-water.state");
const firstSwimState = localPath("states/ecco-tides-of-time/first-swim.state");

test("Ecco 2's watcher reads the look live in Big Water", { skip: !found || !existsSync(bigWaterState) }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom);
  machine.restore(decodeState(new Uint8Array(readFileSync(bigWaterState))) as MachineState);
  let look = null as ReturnType<typeof gameStyleFromEvent>;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data = new Uint8Array(0)) {
      look = gameStyleFromEvent({ frame: machine.frame, kind, fields, data }) ?? look;
    },
  };
  const watch = tidesStyleWatch(machine, feed as never);
  for (let f = 0; f < 90 && !look; f++) {
    machine.runFrame();
    watch.afterFrame();
  }
  assert.ok(look, "read look from live VRAM in Big Water");
  assert.ok(lookFits(look, TIDES_PANEL_TEXT));
  assert.ok(contrast(look.text, look.back) >= 4.5);
});

test("Ecco 2's watcher falls back to hidden power-on copy when Home Bay overwrites the font", {
  skip: !found || !existsSync(firstSwimState),
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom);
  machine.restore(decodeState(new Uint8Array(readFileSync(firstSwimState))) as MachineState);
  assert.equal(readTidesStyle(machine.vdp.vram, machine.vdp.cram), null, "Home Bay overwrote $5E1");
  let look = null as ReturnType<typeof gameStyleFromEvent>;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data = new Uint8Array(0)) {
      look = gameStyleFromEvent({ frame: machine.frame, kind, fields, data }) ?? look;
    },
  };
  const watch = tidesStyleWatch(machine, feed as never);
  for (let f = 0; f < 400 && !look; f++) {
    machine.runFrame();
    watch.afterFrame();
  }
  assert.ok(look, "hidden copy reached password/options screen and read the font");
  assert.ok(lookFits(look, TIDES_PANEL_TEXT));
  assert.ok(contrast(look.text, look.back) >= 4.5);
});
