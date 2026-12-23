// Sonic the Hedgehog 2's Game theme reader (gamestyle.ts, shared/nemesis.ts): a made-up packed tile first,
// then, with a local game file (skipped without it), the whole font unpacked from the ROM, the same
// tiles the title screen unpacks to video memory, Sonic's palette line as every saved act holds it,
// and the look reaching the panels a second after power-on.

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
import { HILL_LINE_AT, readSonic2Style, SONIC_2_FONT, SONIC_2_STYLE } from "../gamestyle.ts";
import { unpackNemesis as nemesis } from "../../shared/nemesis.ts";
import { game } from "../module.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { text } from "../companion/panelstyle.ts";

const glyphs = (look: GameStyleView) => styleGlyphs(SONIC_2_STYLE, look);
const ALL = "0123456789:.ABCDEFGHIJKLMNOPQRSTUVWXYZ";

test("a made-up packed block: one tile of colour 6 runs, and a written-out run", () => {
  // One tile; colour 6 has the code "0" (one bit) for a run of 8; the stream is eight such runs.
  const block = new Uint8Array([0x00, 0x01, 0x86, 0x71, 0x00, 0xff, 0x00, 0x00]);
  const out = nemesis(block, 0)!;
  assert.equal(out.length, 32);
  assert.ok(out.every((b) => b === 0x66));
  // Six set bits, run length 8 (111), colour 1 (0001), eight times: 13 bits each.
  const bits = "1111111110001".repeat(8).padEnd(112, "0");
  const raw = [0x00, 0x01, 0x86, 0x71, 0x00, 0xff, ...bits.match(/.{8}/g)!.map((b) => Number.parseInt(b, 2))];
  assert.ok(nemesis(new Uint8Array(raw), 0)!.every((b) => b === 0x11));
  assert.equal(nemesis(new Uint8Array([0, 0, 0xff]), 0), null);
});

const romFile = findGames().find((g) => g.known.game.id === "sonic-2" && g.identity.support === "supported")?.path;
const state = (name: string) => localPath("states/sonic-2/" + name + ".state");

test("the real game: the whole font unpacked from the ROM, as the title unpacks it and every act's palette holds it", {
  skip: !romFile && "no Sonic the Hedgehog 2 ROM found",
  timeout: 120000,
}, async () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const look = readSonic2Style(rom)!;
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.accents, "yellow=#eeee00,blue=#2222aa,sky=#4444ee");
  assert.equal(onScreen(look, text.backAccent).back, "#2222aa");
  assert.ok(contrast(look.text, "#2222aa") > 9);
  assert.equal(lookFits(look, text), true);
  assert.equal(
    glyphs(look)
      .map((g) => String.fromCharCode(g.char))
      .join(""),
    ALL,
  );
  // Every glyph drawn, and inside the seven rows above the baseline (the shadow row is not drawn).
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
  for (let f = 0; f < 1000; f++) {
    m.runFrame();
    watch.afterFrame();
    if (f === 120) assert.deepEqual(sent, look, "sent a second after power-on");
  }
  // The title screen has unpacked the font to tiles $680 on: the same bytes as ours.
  const font = nemesis(rom, SONIC_2_FONT.fontAt)!.subarray(0, SONIC_2_FONT.codes.length * 32);
  assert.deepEqual(m.vdp.vram.subarray(0x680 * 32, 0x680 * 32 + font.length), font);
  assert.deepEqual(obs.observe(m.ram, m.frame).gameStyle, look);
  // Sonic's line in palette line 0 and the status display's yellow in line 1, as the saved dry acts hold them.
  const word = (at: number) => (rom[at]! << 8) | rom[at + 1]!;
  const line = Array.from({ length: 16 }, (_, i) => word(SONIC_2_FONT.lineAt + 2 * i));
  for (const name of ["hill-1", "plant-1", "casino", "metropolis", "sky"]) {
    if (!existsSync(state(name))) continue;
    m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState);
    m.runFrame();
    assert.deepEqual(Array.from(m.vdp.cram.subarray(0, 16)), line, name);
    assert.equal(m.vdp.cram[16 + 12], word(HILL_LINE_AT + 24), name);
  }
});
