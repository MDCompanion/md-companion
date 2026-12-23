// Light Crusader's Game theme reader (gamestyle.ts): a made-up video memory first, then, with local
// game files and saved states (skipped without them), the look the watcher sends in play on both
// consoles reaching the panels' views, and nothing sent before play.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { cartridgeImage } from "../../romfile.ts";
import { findGames } from "../../library.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { LC_STYLE, lcLookFits, lcStyleWatch } from "../gamestyle.ts";
import { LC_PANEL_TEXT } from "../companion/panelstyle.ts";
import { openCompanion } from "../companion.ts";
import { SHA1_EU, SHA1_US, game } from "../module.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(LC_STYLE, look).map((g) => String.fromCharCode(g.char)));

function madeUp(): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } {
  const vram = new Uint8Array(0x10000);
  // Every code a bar of colour 1 across two rows, on see-through 0; the frame's fill colour 8.
  for (let code = 1; code <= 0x2c; code++) vram.fill(0x11, (0x7d3 + code) * 32 + 8, (0x7d3 + code) * 32 + 16);
  for (const t of [0x6c0, 0x6c1, 0x6c2, 0x6c3, 0x6c5]) vram.fill(0x88, t * 32, t * 32 + 32);
  const cram = new Uint16Array(64);
  cram.set([0, 0xeee, 0x0ee, 0x08e, 0x00c, 0xec6, 0xe60, 0xc00, 0x600]);
  return { vram, cram, reg: new Uint8Array(24) };
}

test("white capitals on the status strip's dark blue, from palette line 0", () => {
  const vdp = madeUp();
  const look = readGameStyle(LC_STYLE, vdp)!;
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.back, "#000066");
  assert.equal(look.accents, "gold=#eeee00,orange=#ee8800,red=#cc0000,sky=#66ccee");
  assert.ok(lcLookFits(look) && lookFits(look, LC_PANEL_TEXT));
  const got = chars(look);
  for (const c of ["0", "9", "A", "Z", ".", ",", "!", "?", ":", '"', "'"]) assert.ok(got.has(c), c);
  assert.equal(got.size, 0x2c - 1, "every code but the raised dot");
  // A letter with a third colour is not the font; a black back is a fade.
  vdp.vram[(0x7d3 + 11) * 32 + 20] = 0x31;
  assert.equal(readGameStyle(LC_STYLE, vdp), null);
  vdp.vram[(0x7d3 + 11) * 32 + 20] = 0;
  vdp.cram[8] = 0;
  assert.equal(lcLookFits(readGameStyle(LC_STYLE, vdp)!), false);
});

/** The verified US and European cartridges: from the library, then the game's own ROM folder. */
function roms(): { us: Uint8Array | null; eu: Uint8Array | null } {
  const paths = [
    ...(findGames()
      .find((g) => g.known.game.id === "light-crusader")
      ?.copies?.map((c) => c.path) ?? []),
  ];
  const sub = join(MAIN, "genesis-roms", "Light Crusader");
  if (existsSync(sub)) for (const n of readdirSync(sub)) if (/\[!\]\.(gen|md|bin)$/i.test(n)) paths.push(join(sub, n));
  let us: Uint8Array | null = null;
  let eu: Uint8Array | null = null;
  for (const p of paths) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(p)));
    const sum = sha1Hex(rom);
    if (sum === SHA1_US) us ??= rom;
    if (sum === SHA1_EU) eu ??= rom;
  }
  return { us, eu };
}

function machine(rom: Uint8Array): Genesis {
  const cartridge = readCartridge(rom);
  const version = versionRegister(resolveConsole(game.region?.(rom), cartridge.regions, undefined));
  return new Genesis(rom, { render: false, sound: false, battery: true, cartridge, version });
}

/** Runs the watcher for up to `frames` frames with `pad` pressed; the look it sent, or null. */
function watchFor(m: Genesis, frames: number, pad: (f: number) => number = () => 0): GameStyleView | null {
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>) {
      sent = gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) }) ?? sent;
    },
  };
  const w = lcStyleWatch(m, feed as never);
  for (let f = 0; f < frames && !sent; f++) {
    m.setButtons(0, pad(f));
    m.runFrame();
    w.afterFrame();
  }
  return sent;
}

const { us, eu } = roms();
const STATES = localPath("states/light-crusader");
const SAVED: [string, Uint8Array | null][] = [
  ["us-throne", us],
  ["us-shop", us],
  ["us-b1-fight", us],
  ["eu-throne", eu],
];

test("the real game: one look in every saved room on both consoles, reaching the panels' views", {
  skip:
    !us || !eu || !SAVED.every(([n]) => existsSync(join(STATES, `${n}.state`))) ? "Light Crusader ROMs or saved states not found" : false,
}, () => {
  let first: GameStyleView | null = null;
  for (const [name, rom] of SAVED) {
    const m = machine(rom!);
    m.restore(decodeState(new Uint8Array(readFileSync(join(STATES, `${name}.state`)))) as MachineState);
    const look = watchFor(m, 120);
    assert.ok(look, `a look in ${name}`);
    assert.equal(look.text, "#eeeeee", name);
    assert.equal(look.back, "#000066", name);
    assert.ok(contrast(look.text, look.back) > 10);
    assert.equal(chars(look).size, 0x2c - 1, name);
    // The same letters and frame everywhere (colours 10 to 14 of the line change with the room).
    if (first) assert.equal(look.glyphs + look.frame, first.glyphs + first.frame, name);
    first ??= look;
    const logic = openCompanion({ rom: rom! } as never);
    logic.event!({ frame: m.frame, kind: "game_style", fields: { ...look } as never, data: new Uint8Array(0) });
    const views = logic.observe(m.ram);
    assert.deepEqual(views.gameStyle, look, name);
    assert.equal(views.on, true, name);
  }
});

test("the real game: nothing is sent on the screens before play", { skip: !us ? "US Light Crusader ROM not found" : false }, () => {
  // A screen before play (about 900 frames in) holds other tiles in the font's or the strip's place.
  const m = machine(us!);
  assert.equal(
    watchFor(m, 1500, (f) => (f % 36 < 6 ? buttonMask(f % 72 < 36 ? "Start" : "C") : 0)),
    null,
  );
});
