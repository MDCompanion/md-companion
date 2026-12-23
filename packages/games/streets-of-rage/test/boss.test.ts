// Streets of Rage's wide view through Round 1's boss fight and into Round 2, played by buttons from
// power-on on every verified copy (skipped without one): never narrower during the fight, the taller
// strip whole in both places the counters can go, the console's memory untouched, the margins never
// lost for a frame while the picture shakes, and nothing the game has parked shown beside the counters.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { BOSS_HUD_LINES, BOSS_HUD_SPLIT, HUD_LINES, HUD_SPLIT, MODE_ADDR, MODE_PLAY, wideView } from "../wideview.ts";

const LOG = JSON.parse(readFileSync(new URL("round1.json", import.meta.url), "utf8")).log as [number, string][];
/** The boss's strip appears in frame 10,277; the wide machines start a little before, the last frame is in Round 2. */
const START = 10200;
const WIDTH = 480;
const SIDE = (WIDTH - 320) / 2;

// Every different verified copy, not only the best one.
const found = findGames()
  .filter((g) => g.known.game.id === game.id)
  .flatMap((g) => g.copies ?? [])
  .filter((c) => c.identity.support === "supported");
if (found.length === 0) test("verified ROMs: Round 1's boss fight", (t) => t.skip("no verified Streets of Rage ROM found"));

for (const copy of found) {
  test(`${copy.identity.version}: Round 1's boss fight stays wide, with the strip whole`, () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const lead = new Genesis(rom, { sound: true });
    const plain = new Genesis(rom, { sound: true, render: true });
    const wide = new Genesis(rom, { sound: true, render: drawWide });
    const view = wideView(wide);
    view.viewWidth = WIDTH;
    view.viewHeight = 224;
    const r = wideRenderer(wide)!;

    let frame = 0;
    let boss = 0;
    const narrow: number[] = [];
    const lost: number[] = [];
    const strips: number[] = [];
    const parked: number[] = [];
    const memory: number[] = [];
    let grown = false;
    for (const [count, buttons] of LOG) {
      const mask = buttonMask(buttons);
      for (let i = 0; i < count; i++, frame++) {
        if (frame < START) {
          lead.setButtons(0, mask);
          lead.runFrame();
          continue;
        }
        if (frame === START) {
          const state = lead.snapshot();
          plain.restore(state);
          wide.restore(state);
        }
        // Both places the counters can go, turn about.
        view.panelsAtEdges = frame % 2 === 0;
        plain.setButtons(0, mask);
        wide.setButtons(0, mask);
        plain.runFrame();
        view.beforeFrame();
        wide.runFrame();
        if (Buffer.compare(plain.ram, wide.ram) !== 0) memory.push(frame);

        const isWide = r.outWidth === WIDTH;
        grown ||= isWide;
        const playing = ((plain.ram[MODE_ADDR] << 8) | plain.ram[MODE_ADDR + 1]) === MODE_PLAY;
        const fight = playing && plain.vdp.reg[18] === 5;
        if (fight) boss++;
        if (fight && grown && !isWide) narrow.push(frame);
        if (!isWide) continue;
        // A frame faded to black has no margins to lose.
        if (!r.mapDrawn && r.pixels.some((p) => (p & 0xffffff) !== 0)) lost.push(frame);
        const lines = fight ? BOSS_HUD_LINES : HUD_LINES;
        const split = fight ? BOSS_HUD_SPLIT : HUD_SPLIT;
        const console320 = plain.renderer!.pixels;
        let wrong = 0;
        for (let y = 0; y < lines; y++)
          for (let x = 0; x < 320; x++) {
            const to = !view.panelsAtEdges ? x + SIDE : x < split ? x : x + 2 * SIDE;
            if (((console320[y * 320 + x] ^ r.pixels[y * WIDTH + to]) & 0xffffff) !== 0) wrong++;
          }
        if (wrong > 0) strips.push(frame);
        if (fight && !view.panelsAtEdges) {
          let lit = 0;
          for (let y = 0; y < HUD_LINES; y++)
            for (let x = 0; x < SIDE; x++) if (((r.pixels[y * WIDTH + x] | r.pixels[y * WIDTH + WIDTH - 1 - x]) & 0xffffff) !== 0) lit++;
          if (lit > 0) parked.push(frame);
        }
      }
    }

    assert.ok(boss > 800, `the list reaches the boss (${boss} frames)`);
    assert.deepEqual(narrow, [], "frames of the fight at the console's size");
    assert.deepEqual(strips, [], "frames whose strip is not whole in its place");
    assert.deepEqual(lost, [], "wide frames without their margins");
    assert.deepEqual(parked, [], "frames of the fight with a parked piece beside the counters");
    assert.deepEqual(memory, [], "frames whose memory differs from the plain game's");
  });
}
