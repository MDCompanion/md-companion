// "Second screen theme: Game" for Ecco the Dolphin: ASCII capitals and digits at $5C0 + (ASCII - $20)
// in colour 4 outlined with colour 15 on deep ocean blue (palette line 0). Made-up tiles in the
// unit tests; live tests run only when the ROM and saved states are present.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { contrast, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { localPath } from "../../shared/localdata.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { ECCO_PANEL_TEXT } from "../companion/panelstyle.ts";
import { ECCO_STYLE, eccoStyleWatch, readEccoStyle } from "../gamestyle.ts";

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function syntheticVdp() {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  cram[4] = 0xeee; // white text
  cram[6] = 0xeca; // health lavender
  cram[7] = 0xe8a; // muted
  cram[8] = 0xe68; // air blue
  cram[9] = 0xe44; // border blue
  cram[14] = 0x600; // deep sea
  cram[15] = 0x400; // ocean back
  for (let code = 1; code <= ECCO_STYLE.lastCode; code++) {
    if (!ECCO_STYLE.charOf(code)) continue;
    fillTile(vram, ECCO_STYLE.fontTile + code, (x, y) => (y === 2 && x >= 2 && x <= 5 ? 4 : y === 1 || y === 3 ? 15 : 0));
  }
  return { vram, cram };
}

test("Ecco the Dolphin's style: face colour 4 makes the glyph, outline colour 15 does not", () => {
  const { vram, cram } = syntheticVdp();
  const style = readEccoStyle(vram, cram);
  assert.ok(style);
  const rows = base64ToBytes(style.glyphs)!;
  // Code 33 ('A') sits at index 32 * 8
  assert.deepEqual([...rows.subarray(32 * 8, 32 * 8 + 8)], [0, 0, 0b00111100, 0, 0, 0, 0, 0]);
  assert.equal(style.text, "#eeeeee");
  assert.equal(style.back, "#000044");
  assert.ok(lookFits(style, ECCO_PANEL_TEXT));
  assert.match(style.accents!, /^air=#[0-9a-f]{6},health=#[0-9a-f]{6},border=#[0-9a-f]{6},deep=#[0-9a-f]{6},muted=#[0-9a-f]{6}$/);
});

test("Ecco the Dolphin's style: rejects low-contrast fade palette or overwritten font tiles", () => {
  const { vram, cram } = syntheticVdp();
  cram[4] = 0x400;
  assert.equal(readEccoStyle(vram, cram), null, "same colour on back refused");
  cram[4] = 0xeee;
  vram[(ECCO_STYLE.fontTile + 33) * 32] = 0x77;
  assert.equal(readEccoStyle(vram, cram), null, "non-font pixel in A refused");
});

const found = findGames().find((g) => g.known.game.id === "ecco-the-dolphin");
const lagoonState = localPath("states/ecco-the-dolphin/lagoon.state");
const iceState = localPath("states/ecco-the-dolphin/ice-zone.state");

test("Ecco the Dolphin's watcher reads the look in The Lagoon live", { skip: !found || !existsSync(lagoonState) }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom);
  machine.restore(decodeState(new Uint8Array(readFileSync(lagoonState))) as MachineState);
  let look = null as ReturnType<typeof gameStyleFromEvent>;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data = new Uint8Array(0)) {
      look = gameStyleFromEvent({ frame: machine.frame, kind, fields, data }) ?? look;
    },
  };
  const watch = eccoStyleWatch(machine, feed as never);
  for (let f = 0; f < 90 && !look; f++) {
    machine.runFrame();
    watch.afterFrame();
  }
  assert.ok(look, "read look from live VRAM in The Lagoon");
  assert.ok(lookFits(look, ECCO_PANEL_TEXT));
  assert.ok(contrast(look.text, look.back) >= 4.5);
});

test("Ecco the Dolphin's watcher falls back to power-on copy when a level overwrites the font", {
  skip: !found || !existsSync(iceState),
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom);
  machine.restore(decodeState(new Uint8Array(readFileSync(iceState))) as MachineState);
  assert.equal(readEccoStyle(machine.vdp.vram, machine.vdp.cram), null, "Ice Zone overwrote $5E1");
  let look = null as ReturnType<typeof gameStyleFromEvent>;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data = new Uint8Array(0)) {
      look = gameStyleFromEvent({ frame: machine.frame, kind, fields, data }) ?? look;
    },
  };
  const watch = eccoStyleWatch(machine, feed as never);
  for (let f = 0; f < 700 && !look; f++) {
    machine.runFrame();
    watch.afterFrame();
  }
  assert.ok(look, "hidden power-on copy read the font and ocean palette");
  assert.ok(lookFits(look, ECCO_PANEL_TEXT));
  assert.ok(contrast(look.text, look.back) >= 4.5);
});
