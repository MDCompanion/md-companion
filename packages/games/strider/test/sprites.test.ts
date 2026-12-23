// Strider: the pieces the game drops past the picture. `piece` repeats each builder's sums: proved on
// every piece the builders keep, in all five stages (the Starting stage Tweak reaches stages 2 to 5).
// The dropped pieces reach the renderer with the list the game sends to the chip in the same frame,
// they lie wholly outside the console's picture, and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { startAt } from "../houserules.ts";
import { wideView } from "../wideview.ts";
import { PIECE_LOOP, LIST_START, LIST_END, LIST_SENT, piece, kept, type Builder } from "../sprites.ts";

const found = findGames().find((g) => g.known.game.id === "strider");
const word = (r: Uint8Array, at: number) => (r[at & 0xffff] << 8) | r[(at + 1) & 0xffff];

/** Power-on to play: four Starts, then walk right with a jump now and then, and back left. */
function buttons(i: number): number {
  if (i < 1430) return i >= 500 && i < 980 && (i - 500) % 158 < 5 ? buttonMask("Start") : 0;
  const t = i - 1430;
  const way = t % 900 < 700 ? "Right" : "Left";
  return buttonMask(way) | (t % 90 < 6 ? buttonMask("C") : 0);
}

test("every kept piece is what `piece` makes, and the dropped ones reach the margins with the game's own list", {
  skip: !found && "no ROM",
  timeout: 300000,
}, () => {
  const used = new Set<Builder>();
  for (let stage = 0; stage < 5; stage++) {
    const rom = new Uint8Array(readFileSync(found!.path));
    if (stage) writePatch(rom, startAt(stage), true);
    const plain = new Genesis(rom);
    const m = new Genesis(rom, { render: drawWide });
    const view = wideView(m);
    view.viewWidth = 640;
    view.viewHeight = 360;
    // The machine with the view keeps its own hooks (one per address): watch the plain one, kept equal to it.
    const byte = (at: number) => ((at &= 0xffffff) >= 0xe00000 ? plain.ram[at & 0xffff] : rom[at]);
    // Kept pieces: where the builder will write each, and what `piece` says it writes.
    const due: [number, ReturnType<typeof piece>][] = [];
    let keptCount = 0;
    let dropped = 0;
    for (const [kind, at] of Object.entries(PIECE_LOOP) as [Builder, number][]) {
      plain.onExec(at, () => {
        const r = plain.cpu.r;
        const p = piece(kind, byte, r[9], r[3], r[4], r[5]);
        used.add(kind);
        if (kept(p)) due.push([r[10], p]);
        else dropped++;
      });
    }
    // The list as ended, and the list as sent: the margins must hold the dropped pieces of the sent one.
    let ended = 0;
    let sent = -1;
    plain.onExec(LIST_END, () => {
      for (const [a2, p] of due) {
        assert.deepEqual(
          [word(plain.ram, a2), plain.ram[(a2 + 2) & 0xffff] & 0x0f, word(plain.ram, a2 + 4), word(plain.ram, a2 + 6)],
          [p.y & 0xffff, p.size, p.tile, p.x & 0x1ff],
          `stage ${stage + 1} frame ${plain.frame}`,
        );
        keptCount++;
      }
      due.length = 0;
      ended = dropped;
    });
    plain.onExec(LIST_START, () => (dropped = 0));
    for (const at of LIST_SENT) plain.onExec(at, () => (sent = ended));
    let margins = 0;
    for (let i = 0; i < 1430 + 2700; i++) {
      // The last stage opens on a message that waits for Start.
      const pad = stage === 4 && i >= 1695 && i < 1700 && m.vdp.reg[18] === 3 ? buttonMask("Start") : buttons(i);
      plain.setButtons(0, pad);
      m.setButtons(0, pad);
      view.beforeFrame();
      plain.runFrame();
      m.runFrame();
      if (i % 30 === 0)
        assert.ok(
          plain.ram.every((v, a) => v === m.ram[a]),
          `work RAM differs, stage ${stage + 1} frame ${m.frame}`,
        );
      if (sent < 0) continue;
      assert.equal(view.extraCount, Math.min(sent, 160), `stage ${stage + 1} frame ${m.frame}`);
      for (let e = 0; e < view.extraCount; e++) {
        const [x, y, size] = view.extraEntry.subarray(e * 4, e * 4 + 3);
        const w = ((size >> 2) + 1) * 8,
          h = ((size & 3) + 1) * 8;
        assert.ok(x + w <= 0 || x >= 320 || y + h <= 0 || y >= 224, `piece at ${x},${y} is inside the picture`);
      }
      if (view.ready() && view.extraCount) margins++;
    }
    assert.ok(keptCount > 1000, `stage ${stage + 1}: ${keptCount} kept pieces checked`);
    assert.ok(margins > 100, `stage ${stage + 1}: dropped pieces in the margins on ${margins} frames`);
  }
  // Stages 3 and 5 use the upside-down builders too.
  assert.deepEqual([...used].sort(), ["both", "flipped", "mirrored", "plain"]);
});
