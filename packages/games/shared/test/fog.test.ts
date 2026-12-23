// The fog's record across the game's own load and a rewind, and a map seen at another size (fog.ts, explored.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { Explored } from "../explored.ts";
import { FogOfWar } from "../fog.ts";

/** Just what the fog reads of a machine: the frame, the save-memory counters, a lit 320-wide screen. */
function fakeMachine() {
  const cram = new Uint16Array(64);
  cram[1] = 0x0eee;
  const reg = new Uint8Array(24);
  reg[1] = 0x40;
  reg[12] = 1;
  return { frame: 0, batteryWrites: 0, batteryReads: 0, vdp: { reg, cram } };
}

test("a rewind to before the game's own load puts back the record from before it", () => {
  const m = fakeMachine();
  let loadAt = -1;
  const fog = new FogOfWar(m as unknown as Genesis, {
    mapIndex: () => 1,
    slotInRam: () => -1,
    slotEvent: () => (m.frame === loadAt ? { kind: "load", slot: 0 } : null),
  });
  const play = (from: number, to: number, cameraX: number) => {
    for (let f = from; f < to; f++) {
      m.frame = f;
      fog.beforeFrame(false, f === 0, f);
      fog.shown(1, 256, 64, cameraX, 0);
    }
  };
  play(0, 10, 0); // cells 0-39 of the top rows
  loadAt = 10; // the game loads a slot it has no snapshot for: the record starts empty
  play(10, 20, 1600); // cells 200-239
  assert.equal(fog.explored.has(1, 0, 0), false);
  assert.equal(fog.explored.has(1, 200, 0), true);
  // Rewind to frame 5, as the player does: the machine is put back, then play goes on.
  loadAt = -1;
  m.frame = 5;
  fog.beforeFrame(true, false, 20);
  m.frame = 6;
  fog.beforeFrame(false, false, 6);
  assert.equal(fog.explored.has(1, 0, 0), true, "what was explored before the load is back");
  assert.equal(fog.explored.has(1, 200, 0), false, "what was explored after the rewind's frame is not");
});

test("a map seen for a moment at another size keeps its marks, and they are stored and read back", () => {
  const e = new Explored();
  e.mark(3, 10, 10, { x0: 0, y0: 0, x1: 9, y1: 9 });
  e.mark(3, 5, 5, { x0: 0, y0: 0, x1: 4, y1: 4 }); // one frame with a wrong size
  assert.equal(e.count(3), 25);
  e.mark(3, 10, 10, { x0: 0, y0: 0, x1: 0, y1: 0 });
  assert.equal(e.count(3), 100, "back at its size, nothing was lost");
  const wrong = new Explored();
  wrong.mark(3, 10, 10, { x0: 0, y0: 0, x1: 9, y1: 9 });
  wrong.mark(3, 5, 5, { x0: 0, y0: 0, x1: 4, y1: 4 });
  const back = Explored.decode(wrong.encode());
  assert.ok(back.equals(wrong), "both sizes are stored");
  assert.equal(back.count(3), 25, "the current size is the one in use");
  back.mark(3, 10, 10, { x0: 0, y0: 0, x1: 0, y1: 0 });
  assert.equal(back.count(3), 100);
});
