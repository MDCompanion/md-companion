// Shining Force's Game theme reader (gamestyle.ts): made-up tiles first, then, with a local game
// file and the saved states (skipped without them), the look read from live video memory in the
// castle and at the first battle, with no window open.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, gameStyleWatch, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { FILL_TILE, FRAME_CORNER, FRAME_SIDE, FRAME_TOP, SF_STYLE } from "../gamestyle.ts";
import { SF_PANEL_TEXT } from "../companion/panelstyle.ts";

function fakeVdp() {
  const vram = new Uint8Array(65536);
  const cram = new Uint16Array(64);
  cram[2 * 16 + 1] = 0x0eee; // white
  cram[2 * 16 + 11] = 0x04ae; // gold
  cram[2 * 16 + 12] = 0x0048; // bronze
  cram[2 * 16 + 13] = 0x0820; // royal blue
  // Every character tile blue with one white row, so each letter has a shape.
  for (let t = 0x20; t <= 0x7a; t++) {
    vram.fill(0xdd, t * 32, t * 32 + 32);
    if (t > 0x20) vram.fill(0x11, t * 32 + 8, t * 32 + 12);
  }
  for (const t of [FRAME_CORNER, FRAME_TOP, FRAME_SIDE]) vram.fill(0xbc, t * 32, t * 32 + 32);
  return { vram, cram, reg: new Uint8Array(24) };
}

test("the look is read from the resident tiles with no window on any plane", () => {
  const vdp = fakeVdp();
  const look = readGameStyle(SF_STYLE, vdp)!;
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.back, "#002288");
  assert.ok(look.accents?.includes("gold=#eeaa44"));
  assert.equal(lookFits(look, SF_PANEL_TEXT), true);
  const chars = new Set(styleGlyphs(SF_STYLE, look).map((g) => String.fromCharCode(g.char)));
  for (const c of ["A", "z", "0", "?", "'"]) assert.ok(chars.has(c), c);
  // The slots that hold pictures are not letters.
  for (const c of ["$", ";", "<", ">", "["]) assert.ok(!chars.has(c), c);
  assert.equal(FILL_TILE, 0x20);
});

test("a fade or a letter in another colour is not the look", () => {
  const vdp = fakeVdp();
  vdp.vram[0x41 * 32] = 0x77;
  assert.equal(readGameStyle(SF_STYLE, vdp), null);
  const faded = fakeVdp();
  faded.cram[2 * 16 + 13] = 0;
  faded.cram[2 * 16 + 1] = 0;
  const look = readGameStyle(SF_STYLE, faded);
  assert.ok(!look || !lookFits(look, SF_PANEL_TEXT));
});

const romFile = findGames().find((g) => g.known.game.id === "shining-force" && g.identity.support === "supported")?.path;

function watched(state: string | null, frames: number): { look: GameStyleView | undefined; frame: number } {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { render: false, sound: true, cartridge: readCartridge(rom) });
  if (state) m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  let look: GameStyleView | undefined;
  let frame = -1;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>) {
      const got = gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) });
      if (got && !look && lookFits(got, SF_PANEL_TEXT)) {
        look = got;
        frame = m.frame;
      }
    },
  };
  const watch = gameStyleWatch(SF_STYLE)(m, feed as never);
  for (let i = 0; i < frames && !look; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  return { look, frame };
}

for (const name of ["throne", "battle1"]) {
  const state = localPath(`states/shining-force/${name}.state`);
  test(`the watcher reads the game's look from live video memory (${name})`, {
    skip: !romFile ? "no Shining Force ROM" : !existsSync(state) ? `no ${name}.state` : false,
    timeout: 60000,
  }, () => {
    const { look } = watched(state, 600);
    assert.ok(look, "expected a look from live video memory");
    assert.equal(look.text, "#eeeeee");
    assert.equal(look.back, "#002288");
    assert.ok(contrast(look.text, look.back) >= 4.5);
    assert.ok(look.accents?.includes("gold=#eeaa44"));
  });
}
