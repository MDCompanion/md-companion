// Tiny Toon Adventures' Game theme reader (gamestyle.ts): made-up tiles first, then, with a local
// game file and saved rounds (skipped without them), the look from power-on and in play, through
// the panels' observer.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { TINY_TOON_STYLE } from "../gamestyle.ts";
import { game } from "../module.ts";
import { observe } from "../status.ts";
import { text } from "../companion/panelstyle.ts";

const glyphs = (look: GameStyleView) => styleGlyphs(TINY_TOON_STYLE, look);
const chars = (look: GameStyleView) => new Set(glyphs(look).map((g) => String.fromCharCode(g.char)));
const FONT = 0x57f;

test("white capitals on their outline's black, the outline not drawn", () => {
  const vram = new Uint8Array(0x10000);
  // Every code: a white face down its left half, the black outline beside it, see-through elsewhere.
  for (let code = 1; code <= 44; code++)
    for (let y = 0; y < 7; y++) {
      vram[(FONT + code) * 32 + y * 4] = 0x22;
      vram[(FONT + code) * 32 + y * 4 + 1] = 0x10;
    }
  const cram = new Uint16Array(64);
  cram.set([0xea2, 0, 0xeee]);
  const vdp = { vram, cram, reg: new Uint8Array(24) };
  const look = readGameStyle(TINY_TOON_STYLE, vdp)!;
  assert.ok(look);
  assert.equal(look.back, "#000000");
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.accents, "sky=#22aaee");
  assert.ok(TINY_TOON_STYLE.accept!(look));
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "O", "Z", "0", "9", "?", "!", ".", ",", "'", '"']) assert.ok(got.has(c), c);
  assert.equal(got.size, 42);
  // The outline is not drawn: two columns lit, not three.
  assert.equal(glyphs(look)[0]!.rows[0], 0xc0);
  // Mid-fade greys are not the look.
  cram[2] = 0x888;
  assert.equal(TINY_TOON_STYLE.accept!(readGameStyle(TINY_TOON_STYLE, vdp)!), false);
  // A letter with a colour of the scenery is not the font.
  cram[2] = 0xeee;
  vram[(FONT + 1) * 32 + 8] = 0x31;
  assert.equal(readGameStyle(TINY_TOON_STYLE, vdp), null);
});

const romFile = findGames().find((g) => g.known.game.id === "tiny-toon-busters-hidden-treasure")?.path;
const state = (name: string) => localPath("states/tiny-toon-busters-hidden-treasure/" + name + ".state");

test("the real game: the look a second after the opening's font, and in saved rounds, reaches the panels", {
  skip: !romFile ? "no Tiny Toon Adventures ROM found" : false,
}, async () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const cartridge = readCartridge(rom, game.cartridge);
  const version = versionRegister(resolveConsole(game.region?.(rom), cartridge.regions, undefined));
  const m = new Genesis(rom, { render: false, cartridge, version });
  const obs = observe({ get: async () => undefined, set: async () => {} } as never);
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
      const ev: HookEvent = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
      sent = gameStyleFromEvent(ev) ?? sent;
      obs.take(m.frame, m.ram, [ev]);
    },
  };
  const watch = game.watch!(m, feed as never);
  const check = (where: string) => {
    const look = sent as GameStyleView | null;
    assert.ok(look, "a look " + where);
    assert.equal(look.back, "#000000");
    assert.equal(look.accents, "sky=#22aaee");
    assert.ok(contrast(look.text, look.back) > 15);
    // Every code but the two signs, each letter inside the 7 rows a line is drawn for.
    assert.equal(chars(look).size, 42);
    for (const g of glyphs(look)) assert.equal(g.rows[7], 0, String.fromCharCode(g.char));
    const glyph = (c: string) => Array.from(glyphs(look).find((g) => g.char === c.charCodeAt(0))!.rows).join();
    assert.notEqual(glyph("O"), glyph("0"));
    assert.equal(lookFits(look, text), true);
    assert.deepEqual(obs.views().gameStyle, look);
  };
  for (let f = 0; f < 300; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.equal(sent, null, "no font before the opening screen");
  for (let f = 0; f < 200 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  check("on the opening screen");
  for (const name of ["world-map-all-open", "round17", "world6-round24"]) {
    if (!existsSync(state(name))) continue;
    m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState);
    watch.reset();
    sent = null;
    for (let f = 0; f < 120 && !sent; f++) {
      m.runFrame();
      watch.afterFrame();
    }
    check("in " + name);
  }
});
