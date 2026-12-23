// "Second screen theme: Game" for Jungle Strike: letters drawn in a face colour, a lit edge and a
// drop shadow (colour 8, or colour 5 in the colon), and a box of nine named tiles (no mirroring)
// on plane B. Made-up tiles and colours in the unit tests; the live test runs only when the ROM
// and saved state are present.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { contrast, gameStyleFromEvent, readGameStyle } from "../../shared/gamestyle.ts";
import { localPath } from "../../shared/localdata.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { lowLevels } from "../../desert-strike/pause.ts";
import { JUNGLE_PANEL_TEXT } from "../companion/panelstyle.ts";
import { JUNGLE_STYLE, jungleStyleWatch } from "../gamestyle.ts";
import { JUNGLE_LEVEL } from "../module.ts";

const PLANE_B = 0xe000;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(box: boolean) {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = 0xc000 >> 10;
  reg[4] = PLANE_B >> 13;
  reg[16] = 1; // 64 x 32 cells
  cram[3] = 0x662; // dark teal back
  cram[6] = 0xeee; // white text
  cram[1 * 16 + 6] = 0x06e; // orange alert
  cram[2 * 16 + 6] = 0x0e4; // green value
  cram[3 * 16 + 6] = 0x0ee; // yellow caution/story
  for (let code = 1; code <= JUNGLE_STYLE.lastCode; code++) {
    const shadow = code === 47 ? 5 : 8;
    fillTile(vram, JUNGLE_STYLE.fontTile + code, (x, y) =>
      y === 2 && x >= 1 && x <= 3 ? 6 : y === 2 && x === 4 ? 7 : y === 3 ? shadow : 0,
    );
  }
  const nine = JUNGLE_STYLE.frameTiles!;
  for (const [i, t] of nine.entries()) fillTile(vram, t, () => (i === 4 ? 3 : 1));
  if (box) {
    const put = (x: number, y: number, tile: number) => {
      vram[PLANE_B + 2 * (y * 64 + x)] = tile >> 8;
      vram[PLANE_B + 2 * (y * 64 + x) + 1] = tile & 255;
    };
    for (let y = 2; y <= 4; y++) {
      for (let x = 3; x <= 7; x++) {
        const col = x === 3 ? 0 : x === 7 ? 2 : 1;
        const row = y === 2 ? 0 : y === 4 ? 2 : 1;
        put(x, y, nine[row * 3 + col]!);
      }
    }
  }
  return { vram, cram, reg };
}

test("Jungle Strike's style: face and edge make the letter, shadow does not, named box read from plane B", () => {
  assert.equal(readGameStyle(JUNGLE_STYLE, vdpWith(false)), null, "no box on screen: no style");
  const style = readGameStyle(JUNGLE_STYLE, vdpWith(true));
  assert.ok(style);
  const rows = base64ToBytes(style.glyphs)!;
  assert.deepEqual([...rows.subarray(0, 8)], [0, 0, 0b01111000, 0, 0, 0, 0, 0]);
  assert.equal(style.back, "#226666");
  assert.equal(style.text, "#eeeeee");
  assert.ok(lookFits(style, JUNGLE_PANEL_TEXT), "real palette passes contrast check");
  const frame = base64ToBytes(style.frame)!;
  assert.equal(frame[0], 1);
  assert.equal(frame[8 * 24 + 8], 3);
  assert.match(style.accents!, /^value=#[0-9a-f]{6},alert=#[0-9a-f]{6},caution=#[0-9a-f]{6},story=#[0-9a-f]{6},screen=#[0-9a-f]{6}$/);
});

test("Jungle Strike's style: a letter tile with an unexpected colour is refused", () => {
  const vdp = vdpWith(true);
  vdp.vram[(JUNGLE_STYLE.fontTile + 1) * 32] = 0x99;
  assert.equal(readGameStyle(JUNGLE_STYLE, vdp), null);
});

test("Jungle Strike's style: a changing non-letter tile does not change the style", () => {
  const vdp = vdpWith(true);
  const before = readGameStyle(JUNGLE_STYLE, vdp);
  vdp.vram[(JUNGLE_STYLE.fontTile + 40) * 32] ^= 0x66;
  assert.ok(before);
  assert.deepEqual(readGameStyle(JUNGLE_STYLE, vdp), before);
});

test("Jungle Strike's low-supply thresholds follow armour-before-fuel order", () => {
  const rom = new Uint8Array(0x80000);
  const at = JUNGLE_LEVEL.pause!.low!;
  const values = [600, 300, 20, 10, 4, 2, 200, 100, 40, 20];
  values.forEach((v, i) => {
    rom[at + i * 2] = v >> 8;
    rom[at + i * 2 + 1] = v & 255;
  });
  assert.deepEqual(lowLevels(rom, JUNGLE_LEVEL, { guns: 1000, hydras: 60, hellfires: 9, armour: 1000, fuel: 100 }), {});
  assert.deepEqual(lowLevels(rom, JUNGLE_LEVEL, { guns: 600, hydras: 10, hellfires: 4, armour: 150, fuel: 20 }), {
    guns: 1,
    hydras: 2,
    hellfires: 1,
    armour: 1,
    fuel: 2,
  });
});

const found = findGames().find((g) => g.known.game.id === "jungle-strike");
const flightState = localPath("states/jungle-strike/campaign1-flight.state");

test("Jungle Strike's watcher reads the look in flight without the player pausing", { skip: !found || !existsSync(flightState) }, () => {
  const rom = readFileSync(found!.path);
  const machine = new Genesis(rom);
  machine.restore(decodeState(new Uint8Array(readFileSync(flightState))) as MachineState);
  let nowMs = 0;
  let look = null as ReturnType<typeof gameStyleFromEvent>;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data = new Uint8Array(0)) {
      look = gameStyleFromEvent({ frame: machine.frame, kind, fields, data }) ?? look;
    },
  };
  const watch = jungleStyleWatch(() => nowMs)(machine, feed as never);
  for (let f = 0; f < 30 && !look; f++) {
    machine.runFrame();
    nowMs = (f * 1000) / 60;
    watch.afterFrame();
  }
  assert.ok(look, "hidden console read the pause screen's look in flight");
  assert.ok(lookFits(look, JUNGLE_PANEL_TEXT), "read look passes readability check");
  assert.ok(contrast(look.text, look.back) >= 4.5);
  assert.deepEqual(lowLevels(rom, JUNGLE_LEVEL, { guns: 300, hydras: 20, hellfires: 2, armour: 200, fuel: 40 }), {
    guns: 2,
    hydras: 1,
    hellfires: 2,
    armour: 1,
    fuel: 1,
  });
});
