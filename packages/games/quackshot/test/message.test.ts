// A message box in the wide view: the area goes on round the picture while somebody speaks. The walk is
// a list of presses from the first landing in Duckburg to the first person on the street who does;
// a script tried presses until it had them, so it says nothing of how the street plays.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { messageBox, wideView } from "../wideview.ts";
import { file, flyTo } from "./flights.ts";

/** The keys held (R right, C jump, B fire) and for how many frames. */
const WALK =
  "R20 RC24 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R10 RB3 R3 RB3 R40 RC24 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R46 C3 CR6 BR3 R6 RC20 " +
  "R10 C3 CR6 BR3 R6 RC20 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R14 RC22 R34 RC24 R30 RC24 R30 RC24 R50 RC22 R18 " +
  "RC22 R34 RC24 R30 RC24 R10 C3 CR6 BR3 R6 RC20 R30 RC24 R30 RC24 R30 RC24 R66 RC24 R30 RC24 R14 RC22 R106 RC24 R30 RC24 R10 C3 CR6 BR3 " +
  "R6 RC20 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R30 RC24 R10 C3 CR6 BR3 R6 RC20 R30 RC24 R30 RC24 R66 RC24 R30 RC24 R30 RC24 R30 RC24 R30 " +
  "RC24 R46 C3 CR6 BR3 R6 RC20 R14 RC22 R14 RB3 R3 RB3 R20 C3 CR6 BR3 R6 RC20 R30 RC24 R30 RC24 R46";
const KEYS: Record<string, string> = { R: "Right", C: "C", B: "B" };

test("the picture stays wide while a message box is open, and after it", { skip: file ? false : "no QuackShot ROM found" }, () => {
  const wide = flyTo("Duckburg");
  const steps: number[] = [];
  for (const [, keys, frames] of WALK.matchAll(/([RCB]+)(\d+)/g)) {
    const mask = buttonMask([...keys].map((k) => KEYS[k]));
    for (let i = 0; i < Number(frames); i++) steps.push(mask);
  }
  const alone = steps.length - 120;
  for (const mask of steps.slice(0, alone)) {
    wide.setButtons(0, mask);
    wide.runFrame();
  }
  const plain = new Genesis(wide.rom, { render: drawWide });
  plain.restore(wide.snapshot());
  const rules = wideView(wide);
  [rules.viewWidth, rules.viewHeight] = [480, 270];
  // The box is drawn at $108E; $1108 is its end, with everything put back.
  let open = 0;
  let closed = 0;
  wide.onExec(0x108e, () => open++);
  wide.onExec(0x1108, () => closed++);
  let withBox = 0;
  for (let f = alone; f < steps.length + 500; f++) {
    // The box stands for a while, then a press of C now and then reads on and closes it.
    const mask = steps[f] ?? (f > steps.length + 150 && f % 60 < 4 ? buttonMask(["C"]) : 0);
    rules.beforeFrame();
    for (const m of [wide, plain]) {
      m.setButtons(0, mask);
      m.runFrame();
    }
    if (f < alone + 60) continue;
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    assert.equal(r.outWidth, 480, `frame ${f}`);
    assert.ok(r.mapDrawn, `margins at frame ${f}`);
    if (open > closed) withBox++;
    if (f % 20) continue;
    let differs = 0;
    for (let y = 0; y < 224; y++)
      for (let x = 0; x < 320; x++) if (r.pixels[(y + r.top) * 480 + r.left + x] !== p.pixels[y * 320 + x]) differs++;
    assert.equal(differs, 0, `the console's own picture at frame ${f}`);
  }
  assert.ok(messageBox(wide.ram), "the box's place and size");
  assert.ok(open > 0 && closed === open && withBox > 100, `${withBox} frames with a box, ${open} opened, ${closed} closed`);
  let ram = 0;
  for (let a = 0; a < 0x10000; a++) if (wide.ram[a] !== plain.ram[a]) ram++;
  assert.equal(ram, 0, "work RAM");
});
