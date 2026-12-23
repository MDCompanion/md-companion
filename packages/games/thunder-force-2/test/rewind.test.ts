// Thunder Force II, stage 1's side view: energy chains beside the picture after a jump back in time. With the
// player's own Rewind they stand again where they stood, and those shot away before that moment stay away.
// A loaded state is another matter: it tells the module so, and nothing is known but what the chip still shows.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { WideViewRules } from "../../../machine/src/game.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { REWIND_EVERY, RewindHistory } from "../../../player/rewind.ts";
import { type RewindParts, rewindControl } from "../../../player/rewindcontrol.ts";
import { drawWide } from "../../../wideview/render.ts";
import { buttons, STAGE_1_SIDE } from "../bot/routes.ts";
import { cellEntry, wideView } from "../wideview.ts";
import { copies } from "./uncut.ts";

const word = (mem: Uint8Array, at: number) => (mem[at] << 8) | mem[at + 1];
const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";
/**
 * The three players part at FROM. Play goes on to LATE, and time is wound back to EARLY: some of a chain is shot
 * away before it (frames 4,789 on), the rest after it (to 4,973). Then nobody shoots while it passes the left edge.
 */
const FROM = 4330;
const EARLY = 4844;
const LATE = 5000;
const AFTER = 560;
const pads = [...buttons(STAGE_1_SIDE)].slice(0, LATE);

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

type View = WideViewRules & { tile(layer: number, x: number, y: number): number; originX: Int32Array; originY: Int32Array };

function start(rom: Uint8Array, at: ReturnType<Genesis["snapshot"]>): { m: Genesis; view: View } {
  const m = new Genesis(rom, { sound: true, render: drawWide });
  const view = wideView(m) as View;
  view.viewWidth = 960;
  view.viewHeight = 540;
  m.restore(at);
  view.stateLoad?.(null);
  return { m, view };
}

/** One frame as the player runs it. */
function step({ m, view }: ReturnType<typeof start>, pad: number): void {
  m.setButtons(0, pad);
  view.beforeFrame();
  m.runFrame();
}

/** Every cell of both margins, 40 on each side: what the module gives and what the map has. */
function* margins({ m, view }: ReturnType<typeof start>): Generator<{ x: number; y: number; beside: number; got: number; map: number }> {
  const x0 = view.originX[0] >> 3;
  for (let y = 0; y < 32; y++)
    for (let x = Math.max(0, x0 - 40); x < x0 + 80; x++) {
      if (x >= x0 && x < x0 + 40) continue;
      yield { x, y, beside: x0 - x, got: view.tile(0, x, y), map: cellEntry(m.ram, 1, 0, x, y, 1) };
    }
}

/** The cells inside the picture that the chip shows empty and the map does not. */
function emptied(m: Genesis): Set<string> {
  const cells = new Set<string>();
  const x0 = word(m.ram, 0x999e) >> 3;
  for (let x = x0 + 1; x < x0 + 39; x++)
    for (let y = 0; y < 32; y++)
      if (word(m.vdp.vram, 0xc000 + ((y << 6) + (x & 63)) * 2) === 0 && (cellEntry(m.ram, 1, 0, x, y, 1) & 0x7ff) !== 0)
        cells.add(`${x},${y}`);
  return cells;
}

for (const { version, rom } of found) {
  test(`${version}: chains beside the picture after a Rewind, and after a loaded state`, (t) => {
    let clock = 0;
    t.mock.method(performance, "now", () => clock); // the Rewind speeds up as it is held
    const lead = new Genesis(rom, { sound: true });
    while (lead.frame < FROM) {
      lead.setButtons(0, pads[lead.frame]);
      lead.runFrame();
    }
    const from = lead.snapshot();
    const play = start(rom, from);
    const history = new RewindHistory(1000);
    const none = () => {};
    // The player's own control; the page round it is left out.
    const rewind = rewindControl({
      state: { machine: play.m, wideView: play.view, rewinding: false } as unknown as RewindParts["state"],
      history,
      audio: { clear: none } as unknown as RewindParts["audio"],
      audioL: new Float32Array(4096),
      audioR: new Float32Array(4096),
      frameMs: () => 1000 / 60,
      syncWorldZoom: () => false,
      layoutChanged: none,
      jumpingFrom: none,
      afterJump: none,
      releaseInput: none,
      showBadge: none,
      say: none,
      log: none,
    });
    while (play.m.frame < LATE) {
      step(play, pads[play.m.frame]);
      if (play.m.frame % REWIND_EVERY === 0) history.push(play.m.snapshot(), play.m.frame, "");
    }
    const later = emptied(play.m);
    rewind.startRewind();
    while (history.frame! > EARLY) {
      clock += 1000 / 60;
      assert.ok(rewind.rewindStep(play.m, 1000 / 60));
    }
    const landed = history.frame!;
    rewind.finishRewind();

    // The same moment reached without any jump: what is right.
    const right = start(rom, from);
    while (right.m.frame < landed) step(right, pads[right.m.frame]);
    const moment = right.m.snapshot();
    for (const cell of emptied(right.m)) later.delete(cell); // what is left was shot away only after the moment gone back to
    step(right, 0); // the Rewind's own frame, with no buttons
    // And the same moment as a loaded state, put in by a player who had played on.
    const loaded = start(rom, from);
    while (loaded.m.frame < LATE) step(loaded, pads[loaded.m.frame]);
    loaded.m.restore(moment);
    loaded.view.stateLoad?.(null);
    step(loaded, 0);

    const seen = { cells: 0, away: 0, standing: 0, unknown: 0 };
    for (let i = 0; i < AFTER; i++) {
      for (const one of [play, right, loaded]) step(one, 0);
      const where = `${version} frame ${right.m.frame}`;
      assert.ok(
        Buffer.compare(play.m.ram, right.m.ram) === 0 && Buffer.compare(loaded.m.ram, right.m.ram) === 0,
        `${where}: the same play`,
      );
      const wound = margins(play);
      const state = margins(loaded);
      for (const want of margins(right)) {
        const at = `${where}: ${want.beside > 0 ? `${want.beside} left` : `${-want.beside - 39} right`} of the picture, row ${want.y}`;
        const gone = want.got === 0 && (want.map & 0x7ff) !== 0;
        assert.equal(wound.next().value!.got, want.got, `${at}, after the Rewind`);
        const after = state.next().value!.got;
        // Shot away before the state was saved, and already further left than the chip still shows: whole again.
        if (gone && want.beside > 20 && after === want.map) seen.unknown++;
        else assert.equal(after, want.got, `${at}, after a loaded state`);
        seen.cells++;
        if (gone) seen.away++;
        if (want.beside > 0 && later.has(`${want.x},${want.y}`) && want.got === want.map) seen.standing++;
        if (want.beside > 0 && want.beside <= 20) {
          const { vram } = right.m.vdp;
          assert.equal(want.got, word(vram, 0xc000 + ((want.y << 6) + (want.x & 63)) * 2), `${at}: as on the chip`);
        }
      }
    }
    assert.ok(later.size > 5 && seen.cells > 1_000_000 && seen.away > 1000 && seen.standing > 1000, JSON.stringify(seen));
  });
}
