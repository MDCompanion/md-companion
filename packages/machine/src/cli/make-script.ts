// Writes a button script of pseudo-random presses, for comparing our runtime with BizHawk
// without anyone choosing the input.
//
//   node packages/machine/src/cli/make-script.ts mash [frames] [seed] [start-frame]
//       writes local/runtime/mash.script.json
//
// Presses come from a fixed seed, so both sides get identical input. `start-frame` (default 30)
// leaves the frames before it untouched, for example to let a game reach its title first.
// A script that walks a particular game through its screens belongs to that game's module
// (packages/games/<game>/scripts.ts), not here.

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { InputScript, ScriptEvent } from "../script.ts";

const OUT = resolve(import.meta.dirname, "../../../../local/runtime");

/** Pseudo-random presses from `startFrame` on: directions held for a while, buttons tapped. */
export function mash(frames: number, seedValue: number, startFrame = 30): InputScript {
  let seed = seedValue >>> 0;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const buttons = ["Left", "Right", "Up", "Up", "Down", "A", "C", "B", "Start", "Right", "Left", "Up"];
  const events: ScriptEvent[] = [];
  let frame = startFrame;
  while (frame < frames) {
    const b = buttons[rnd(buttons.length)];
    const hold = b === "Left" || b === "Right" || b === "Up" ? 5 + rnd(60) : 2 + rnd(5);
    events.push({ at: frame, hold, buttons: b });
    frame += hold + 4 + rnd(50);
  }
  return { frames: frame + 60, events };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const kind = process.argv[2];
  if (kind !== "mash") {
    console.log("usage: make-script.ts mash [frames] [seed] [start-frame]");
    process.exit(2);
  }
  const script = mash(Number(process.argv[3] ?? 6000), Number(process.argv[4] ?? 7), Number(process.argv[5] ?? 30));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, "mash.script.json"), JSON.stringify(script));
  console.log(`mash: ${script.frames} frames, ${script.events.length} button presses`);
}
