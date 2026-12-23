// QuackShot's Game theme reader (gamestyle.ts): made-up tiles first, then, with a local game file
// and saved landings (skipped without them), nothing on the titles and the look on the plane's map
// and in play, through the panels' observer.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { QUACKSHOT_STYLE, quackShotVdp } from "../gamestyle.ts";
import { game } from "../module.ts";
import { observe } from "../status.ts";
import { text } from "../companion/panelstyle.ts";

const glyphs = (look: GameStyleView) => styleGlyphs(QUACKSHOT_STYLE, look);
const chars = (look: GameStyleView) => new Set(glyphs(look).map((g) => String.fromCharCode(g.char)));

test("banded capitals on dark grey, the drop shadow left out", () => {
  const vram = new Uint8Array(0x10000);
  // Every code: back 15, a band of 2, 5 and 1 down its left half, shadow 14 on the right.
  for (let code = 0; code <= 0x3b; code++) vram.fill(0xff, code * 32, code * 32 + 32);
  for (let code = 1; code <= 0x2d; code++)
    for (let y = 0; y < 7; y++) {
      vram[code * 32 + y * 4] = y < 2 ? 0x22 : y < 4 ? 0x55 : 0x11;
      vram[code * 32 + y * 4 + 1] = 0xef;
    }
  const cram = new Uint16Array(64);
  cram.set([0, 0xeee, 0x8c8, 0, 0, 0x8ce, 0, 0, 0, 0, 0, 0, 0, 0, 0x642, 0x222]);
  const look = readGameStyle(QUACKSHOT_STYLE, quackShotVdp({ vram, cram, reg: new Uint8Array(24) }))!;
  assert.ok(look);
  assert.equal(look.back, "#222222");
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.accents, "green=#88cc88,gold=#eecc88,shadow=#224466");
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "O", "Q", "Z", "0", "9", "?", "!", ".", ",", "-", ":", "'"]) assert.ok(got.has(c), c);
  // The shadow is not drawn: two columns lit, not three.
  assert.equal(glyphs(look)[0]!.rows[0], 0xc0);
  // A letter with a colour of the scenery is not the font.
  vram[0x0b * 32 + 8] = 0x31;
  assert.equal(readGameStyle(QUACKSHOT_STYLE, quackShotVdp({ vram, cram, reg: new Uint8Array(24) })), null);
});

const romFile = findGames().find((g) => g.known.game.id === "quackshot" && g.identity.support === "supported")?.path;
const state = (name: string) => localPath("states/quackshot/" + name + ".state");

test("the real game: nothing on the titles, then the look on the map and in play reaches the panels", {
  skip: !romFile ? "no QuackShot ROM found" : !existsSync(state("duckburg")) ? "no saved landing" : false,
}, async () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { sound: true, render: false });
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
  for (let f = 0; f < 500; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.equal(sent, null, "the titles keep other tiles there");
  for (const name of ["flight", "duckburg", "mexico"]) {
    if (!existsSync(state(name))) continue;
    m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState);
    watch.reset();
    sent = null;
    for (let f = 0; f < 120 && !sent; f++) {
      m.runFrame();
      watch.afterFrame();
    }
    const look = sent as GameStyleView | null;
    assert.ok(look, "a look in " + name);
    assert.equal(look.back, "#222222");
    assert.ok(contrast(look.text, look.back) > 12);
    // Every code but the second quotation mark, the O drawn as the digit 0, and every letter inside the 7 rows a line is drawn for.
    assert.equal(chars(look).size, 0x2e - 1);
    const glyph = (c: string) => Array.from(glyphs(look).find((g) => g.char === c.charCodeAt(0))!.rows).join();
    assert.equal(glyph("O"), glyph("0"));
    assert.notEqual(glyph("P"), glyph("Q"));
    for (const g of glyphs(look)) assert.equal(g.rows[7], 0, String.fromCharCode(g.char));
    assert.equal(lookFits(look, text), true);
    assert.deepEqual(obs.views().gameStyle, look);
  }
});
