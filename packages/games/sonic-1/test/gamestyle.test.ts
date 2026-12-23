// Sonic the Hedgehog's Game theme reader (gamestyle.ts): made-up ROM bytes first, then, with a local
// game file (skipped without it), the whole font from the ROM, the same tiles the title screen
// copies to video memory, Sonic's palette line as every saved act holds it, and the look reaching
// the panels a second after power-on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits, onScreen } from "../../shared/panelstyle.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { readSonicStyle, SONIC_1_FONT, SONIC_1_STYLE } from "../gamestyle.ts";
import { game } from "../module.ts";
import { pagePanels } from "../pagepanels.ts";
import { text } from "../companion/panelstyle.ts";

const glyphs = (look: GameStyleView) => styleGlyphs(SONIC_1_STYLE, look);
const ALL = "0123456789$-=YZABCDEFGHIJKLMNOPQRSTUVWX";

/** Made-up bytes where the ROM keeps the font and Sonic's line: every tile a bar in its bottom six rows. */
function madeUp() {
  const rom = new Uint8Array(0x80000);
  for (let code = 0; code < SONIC_1_FONT.codes.length; code++)
    for (let y = 2; y < 8; y++) rom[SONIC_1_FONT.fontAt + code * 32 + y * 4] = 0x66;
  const line = [0, 0, 0x822, 0xa44, 0xc66, 0xe88, 0xeee, 0xaaa, 0x888, 0x444, 0x8ae, 0x46a, 0xe, 8, 4, 0xee];
  line.forEach((w, i) => {
    rom[SONIC_1_FONT.lineAt + 2 * i] = w >> 8;
    rom[SONIC_1_FONT.lineAt + 2 * i + 1] = w & 0xff;
  });
  return rom;
}

test("white capitals lifted onto the baseline, on Sonic's darkest blue", () => {
  const rom = madeUp();
  const look = readSonicStyle(rom)!;
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.accents, "yellow=#eeee00,blue=#222288,sky=#6666cc");
  assert.equal(onScreen(look, text.backAccent).back, "#222288");
  assert.equal(lookFits(look, text), true);
  assert.equal(
    glyphs(look)
      .map((g) => String.fromCharCode(g.char))
      .join(""),
    ALL,
  );
  // Lifted one row: rows 1 to 6 lit, the baseline row 7 empty.
  assert.deepEqual(Array.from(glyphs(look)[0]!.rows), [0, 0xc0, 0xc0, 0xc0, 0xc0, 0xc0, 0xc0, 0]);
  // A letter in another colour, or another palette, is not the font.
  rom[SONIC_1_FONT.fontAt + 20 * 32 + 12] = 0x37;
  assert.equal(readSonicStyle(rom), null);
  const other = madeUp();
  other[SONIC_1_FONT.lineAt + 13] = 0;
  assert.equal(readSonicStyle(other), null);
});

const romFile = findGames().find((g) => g.known.game.id === "sonic-1" && g.identity.support === "supported")?.path;
const state = (name: string) => localPath("states/sonic-1/" + name + ".state");

test("the real game: the whole font from the ROM, as the title copies it and every act's palette holds it", {
  skip: !romFile && "no Sonic the Hedgehog ROM found",
}, async () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const look = readSonicStyle(rom)!;
  assert.ok(look);
  assert.ok(contrast(look.text, "#222288") > 9);
  assert.equal(
    glyphs(look)
      .map((g) => String.fromCharCode(g.char))
      .join(""),
    ALL,
  );
  // Every glyph drawn, and inside the seven rows above the baseline.
  for (const g of glyphs(look)) {
    assert.ok(Array.from(g.rows).some(Boolean), String.fromCharCode(g.char));
    assert.equal(g.rows[7], 0, String.fromCharCode(g.char));
  }
  assert.notEqual(Array.from(glyphs(look)[ALL.indexOf("O")]!.rows).join(), Array.from(glyphs(look)[ALL.indexOf("0")]!.rows).join());

  const m = new Genesis(rom, { sound: true, render: false });
  const obs = pagePanels.open!({ rom } as never);
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
      const ev: HookEvent = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
      sent = gameStyleFromEvent(ev) ?? sent;
      obs.event?.(ev);
    },
  };
  const watch = game.watch!(m, feed as never);
  for (let f = 0; f < 700; f++) {
    m.runFrame();
    watch.afterFrame();
    if (f === 120) assert.deepEqual(sent, look, "sent a second after power-on");
  }
  // The title screen has copied the font: the same tiles as the ROM's.
  const font = rom.subarray(SONIC_1_FONT.fontAt, SONIC_1_FONT.fontAt + SONIC_1_FONT.codes.length * 32);
  assert.deepEqual(m.vdp.vram.subarray(0x680 * 32, 0x680 * 32 + font.length), font);
  assert.deepEqual(obs.observe(m.ram).gameStyle, look);
  // Sonic's line as the saved acts hold it in palette line 0 (the water of Labyrinth and Scrap Brain 3 swaps the line during the picture, one more reason to read the ROM).
  const line = Array.from({ length: 16 }, (_, i) => (rom[SONIC_1_FONT.lineAt + 2 * i]! << 8) | rom[SONIC_1_FONT.lineAt + 2 * i + 1]!);
  for (const name of ["hill", "rings", "marble"]) {
    if (!existsSync(state(name))) continue;
    m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState);
    m.runFrame();
    assert.deepEqual(Array.from(m.vdp.cram.subarray(1, 16)), line.slice(1), name);
  }
});
