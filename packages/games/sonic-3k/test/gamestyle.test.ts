// Sonic 3 & Knuckles' Game theme reader (gamestyle.ts, shared/nemesis.ts): made-up packed bytes first, then,
// with a local game file (skipped without it), the whole font unpacked from the ROM, the same tiles
// and palette line the Sound Test holds, and the look reaching the panels a second after power-on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { contrast, gameStyleFromEvent, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { FONT_AT, LINE_AT, readSonic3kStyle, SONIC_3K_STYLE } from "../gamestyle.ts";
import { unpackNemesis } from "../../shared/nemesis.ts";
import { game } from "../module.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { text } from "../companion/panelstyle.ts";
import { file, soundTest } from "../bot/play.ts";

const glyphs = (look: GameStyleView) => styleGlyphs(SONIC_3K_STYLE, look);
const ALL = "0123456789*:.ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** A Nemesis stream with an empty code table: every pixel written out in full (six set bits, run, colour). */
function packed(tiles: Uint8Array): Uint8Array {
  const bits: number[] = [];
  const put = (v: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1);
  };
  for (const byte of tiles)
    for (const nibble of [byte >> 4, byte & 15]) {
      put(0x3f, 6);
      put(0, 3);
      put(nibble, 4);
    }
  const out = new Uint8Array(3 + Math.ceil(bits.length / 8) + 2);
  out[0] = (tiles.length / 32) >> 8;
  out[1] = (tiles.length / 32) & 255;
  out[2] = 0xff;
  bits.forEach((b, i) => {
    out[3 + (i >> 3)]! |= b << (7 - (i & 7));
  });
  return out;
}

/** Made-up bytes where the ROM keeps the packed block and the menu's line: every tile a white bar with a grey dot and a black shadow. */
function madeUp() {
  const tiles = new Uint8Array(88 * 32);
  for (let t = 0; t < 88; t++) {
    for (let y = 1; y < 7; y++) tiles[t * 32 + y * 4] = 0x67;
    tiles[t * 32 + 28] = 0x11;
  }
  const rom = new Uint8Array(0x100000);
  rom.set(packed(tiles), FONT_AT);
  const line = [0xc20, 0, 0xa22, 0xc42, 0xe44, 0xe66, 0xeee, 0xaaa, 0x888, 0x444, 0x8ae, 0x46a, 0xe, 8, 0xae, 0x8e];
  line.forEach((w, i) => {
    rom[LINE_AT + 2 * i] = w >> 8;
    rom[LINE_AT + 2 * i + 1] = w & 0xff;
  });
  return { rom, tiles };
}

test("packed tiles unpack; white capitals with a grey edge on the menu's blue", () => {
  const { rom, tiles } = madeUp();
  assert.deepEqual(unpackNemesis(rom, FONT_AT), tiles);
  const look = readSonic3kStyle(rom)!;
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.back, "#0022cc");
  assert.equal(look.accents, "gold=#eeaa00,sky=#4444ee,orange=#ee8800");
  assert.equal(lookFits(look, text), true);
  assert.equal(
    glyphs(look)
      .map((g) => String.fromCharCode(g.char))
      .join(""),
    ALL,
  );
  // White and grey drawn in rows 1 to 6, the black shadow row left out.
  assert.deepEqual(Array.from(glyphs(look)[0]!.rows), [0, 0xc0, 0xc0, 0xc0, 0xc0, 0xc0, 0xc0, 0]);
  // A letter in another colour, or another palette, is not the font.
  const other = madeUp();
  other.tiles[20 * 32 + 8] = 0x35;
  other.rom.set(packed(other.tiles), FONT_AT);
  assert.equal(readSonic3kStyle(other.rom), null);
  rom[LINE_AT + 13] = 0;
  assert.equal(readSonic3kStyle(rom), null);
});

test("the real game: the whole font unpacked from the ROM, as the Sound Test holds it", {
  skip: !existsSync(file) && "no Sonic 3 & Knuckles ROM found",
  timeout: 60000,
}, () => {
  const rom = new Uint8Array(readFileSync(file));
  const look = readSonic3kStyle(rom)!;
  assert.ok(look);
  assert.ok(contrast(look.text, look.back) > 8);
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

  // Sent a second after power-on, and kept by the panels' observer.
  const m = new Genesis(rom, { cartridge: readCartridge(rom, game.cartridge) });
  const obs = pagePanels.open!({ rom, kept: {}, keep() {} });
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
  for (let f = 0; f <= 120; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(sent, look, "sent a second after power-on");
  assert.deepEqual(obs.observe(m.ram).gameStyle, look);

  // The Sound Test unpacks the same 40 tiles to video memory tiles $10 to $37, in palette line 0 = the ROM's line.
  const menu = soundTest(rom).m;
  const font = unpackNemesis(rom, FONT_AT)!.subarray(0, 40 * 32);
  assert.deepEqual(menu.vdp.vram.subarray(0x10 * 32, 0x10 * 32 + font.length), font);
  const line = Array.from({ length: 16 }, (_, i) => (rom[LINE_AT + 2 * i]! << 8) | rom[LINE_AT + 2 * i + 1]!);
  assert.deepEqual(Array.from(menu.vdp.cram.subarray(0, 16)), line);
  // The same packed block again in the other half of the locked-on ROM.
  assert.deepEqual(unpackNemesis(rom, 0x2c3200), unpackNemesis(rom, FONT_AT));
});
