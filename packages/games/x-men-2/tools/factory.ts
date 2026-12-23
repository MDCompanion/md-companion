// Reproduce the factory checks from the Siberia route's exit. Optional --out
// writes two test positions to the given folder, never over an existing file.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { Driver } from "../bot/play.ts";
import { xmenView, sceneName } from "../status.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { s16 } from "../../shared/bytes.ts";
import { observer, watch } from "../map.ts";
import { wideView, inPlay } from "../wideview.ts";

const file = findGames().find((g) => g.known.game.id === "x-men-2" && g.identity.support === "supported")!.path;
const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(file))), { sound: true });
m.restore(decodeState(readFileSync(localPath("states/x-men-2/siberia-end.state"))) as MachineState);
const d = new Driver(m);
const stages = process.argv.includes("--stages");
const out = process.argv.indexOf("--out");
function check(part: string, name?: string) {
  const v = xmenView(m.ram);
  assert.equal(v.stage, "Sentinel factory, " + part);
  assert.equal(v.character, "Gambit");
  assert.ok(inPlay(m));
  console.log(m.frame, v.stage, v.character, "maps match");
  if (stages) verify(v.stage);
  if (name && out > 0) writeFileSync(join(process.argv[out + 1], name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
}
function press(keys: string) {
  for (const key of keys.split(" ")) {
    d.hold(key, 5);
    d.hold("", 20);
  }
}
for (let i = 0; i < 14; i++) d.play("Start:4 .:96");
for (let i = 0; i < 4; i++) d.play("Right:4 .:40");
d.play("Start:4 .:300");
check("outside 1");
press("Start Left+C Up Up Left Down Down Right C Right+C");
d.hold("", 320);
check("outside 2", "factory-outside-2");
press("Start Right+C");
d.hold("", 380);
check("coolant core", "factory-core");

// Verify each position on a copy so that drawing test frames doesn't change
// the route's button timings. The wide guard checks the rebuilt cells against
// the chip. A full-plane layer is read directly from the chip.
function verify(stage: string) {
  const b = new Genesis(m.rom, { sound: true, render: drawWide });
  b.restore(m.snapshot());
  const view = wideView(b);
  view.viewWidth = 560;
  view.viewHeight = 280;
  const panels = observer();
  const tracker = watch(b, {
    push(kind, fields, data) {
      panels.take(b.frame, null, [{ frame: b.frame, kind, fields, data: Uint8Array.from(data ?? []) }]);
    },
  });
  let wide = 0,
    extra = 0,
    seen = false;
  const shaft = stage === "Avalon, falling room";
  for (let i = 0; i < 240; i++) {
    view.beforeFrame();
    b.runFrame();
    tracker.afterFrame();
    panels.take(b.frame, b.ram, []);
    if (panels.views().map?.stage === stage) seen = true;
    if (wideRenderer(b)!.mapDrawn && sceneName(b.ram) === stage) wide++;
    extra += view.extraCount;
    if (i >= 89 && seen && (shaft || wide >= 30)) break;
  }
  console.log(stage, "wide frames", wide, "extra pieces", extra, "map", seen);
  assert.ok(shaft ? wide === 0 : wide >= 30, stage);
  assert.ok(seen, stage);
}

if (process.argv.includes("--escape-check")) {
  // Separate attempt at step 1 of the escape route, from the core entrance.
  const attempt = new Genesis(m.rom, { sound: true });
  attempt.restore(m.snapshot());
  const pad = new Driver(attempt);
  for (let i = 0; i < 20 && sceneName(attempt.ram) === "Sentinel factory, coolant core"; i++) {
    pad.play("A:4 .:20 A:4 .:20 C:6 .:6 A:4 .:24");
  }
  console.log("Escape step 1", attempt.frame, sceneName(attempt.ram));
}

if (stages) {
  const deadline = Date.now() + 540000;
  // Registered scene numbers on the verified build, in the order reached
  // with the game's Level Skip. The core skip bypasses the timed escape.
  for (let scene = 9; scene <= 43; scene += 2) {
    assert.ok(Date.now() < deadline, "stage checks timed out");
    const previous = sceneName(m.ram);
    press("Start Right+C");
    let stable = 0;
    for (let f = 0; f < 3000 && stable < 360; f++) {
      const v = xmenView(m.ram);
      if (v.on && v.stage !== previous && Math.abs(d.box.top - s16(m.ram, 0xcd70)) < 300 && m.vdp.reg[1] & 64) stable++;
      else stable = 0;
      d.hold(!sceneName(m.ram) && f % 100 < 4 ? "Start" : "", 1);
    }
    assert.equal(stable, 360, "stage failed to settle after " + previous);
    assert.equal(s16(m.ram, 0xcc64), scene, "stage after " + previous);
    verify(sceneName(m.ram));
  }
}
