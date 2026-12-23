// Spoilers. Continue the solo Chaser route from routecheck's Black checkpoint.
// node packages/games/gunstar-heroes/test/continue.ts <black.state> [new-state-folder]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { findGames } from "../../library.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { INFINITE_VITALITY } from "../houserules.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { facts } from "../map.ts";
import { bossMeter, status } from "../companion/pagepanels.ts";

const file = findGames().find((g) => g.known.game.id === "gunstar-heroes")!;
const rom = new Uint8Array(readFileSync(file.path));
writePatch(rom, INFINITE_VITALITY, true);
const m = new Genesis(rom, { render: false }),
  r = m.ram,
  folder = process.argv[3];
function run(n: number, b = "") {
  m.setButtons(0, b ? buttonMask(b) : 0);
  while (n-- > 0) m.runFrame();
}
function save(name: string) {
  if (!folder) return;
  writeFileSync(join(folder, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
  appendFileSync(join(folder, "README.md"), "- " + name + ".state - Solo Chaser route with Vitality enabled.\n");
}
m.restore(decodeState(readFileSync(process.argv[2])) as MachineState);
assert.equal(word(r, 0xa204), 12);
assert.equal(word(r, 0x8040), 36);
run(6100, "B");
for (const [stage, before] of [
  [1, 8],
  [2, 9],
  [3, 11],
]) {
  run(900);
  assert.equal(r[0xa208], before);
  for (let i = 0; i < 10; i++) {
    run(5, "A");
    run(201);
    if (word(r, 0xa410) && word(r, 0xa424)) break;
  }
  assert.equal(word(r, 0xa204), (stage - 1) * 4);
  for (let t = 0; t < 55000 && r[0xa208] === before; t += 10) {
    const x = word(r, 0xa900),
      px = word(r, 0xa410) - 128,
      right = "Right+B";
    let b = right;
    if (stage === 1) {
      if ((word(r, 0xc980) === 32 && x === 1776) || x === 7872) b = px > 175 ? "Left+B" : px < 140 ? right : "Up+B";
      else if (x === 4352) b = px > 50 ? "Left+B" : right;
      else if (x >= 3296 && x < 4352 && t % 60 === 0) b = "Right+C+B";
    } else if (stage === 2) b = "B";
    else if (t < 9000) {
      if (x === 4096) b = px > 180 ? "Left+B" : px < 135 ? right : "Up+B";
    } else if (t < 25000) {
      if (word(r, 0xa800) !== 0x1a8 && px >= 200) b = "Left+B";
      else if (t % 60 === 0) b = "Right+B+C";
    }
    run(10, b);
  }
  assert.equal(r[0xa208], before | (1 << (stage - 1)));
}
console.log("Opening clear bits", r[0xa208]);
save("four-clears");

// Replay a short window on a plain and a wide machine at each landmark.
const wide = new Genesis(rom, { render: drawWide }),
  plain = new Genesis(rom, { render: drawWide });
const rr = wideRenderer(wide)!,
  pr = wideRenderer(plain)!,
  view = wideView(wide);
rr.spriteLimit = false;
pr.spriteLimit = false;
view.viewWidth = 640;
function sample(name: string, b: string, stage: number) {
  const snapshot = m.snapshot();
  wide.restore(snapshot);
  plain.restore(snapshot);
  view.stateLoad();
  assert.equal(status(r)?.stage, stage);
  if (stage === 5) {
    assert.deepEqual(facts.levelSize(r), [6656, 256]);
    const pos = facts.ecco(r)!;
    assert.ok(pos.x >= 0 && pos.x < 6656);
  }
  save(name);
  wide.setButtons(0, buttonMask(b));
  plain.setButtons(0, buttonMask(b));
  let width = 0;
  for (let j = 0; j < 60; j++) {
    view.beforeFrame();
    wide.runFrame();
    plain.runFrame();
    if (rr.mapDrawn) width++;
    if (j % 10 === 0) {
      assert.deepEqual(wide.ram, plain.ram);
      for (const y of [40, 120, 189]) {
        const i = (rr.top + y) * rr.outWidth + rr.left;
        assert.deepEqual(rr.pixels.subarray(i, i + 320), pr.pixels.subarray(y * 320, (y + 1) * 320), name);
      }
    }
  }
  console.log(name, width, "of 60 wide", word(r, 0xa900), bossMeter(r));
}
for (let t = 0; t < 49000 && word(r, 0xa204) !== 20; t += 10) {
  const px = word(r, 0xa410) - 128;
  const b = t < 22000 ? (t % 60 === 0 ? "Right+B+C" : "Right+B") : px > 65 ? "Left+B" : px < 40 ? "Right+B" : "Up+B";
  if (t === 4000) sample("highway", b, 5);
  if (t === 24000) sample("smash", b, 5);
  run(10, b);
}
assert.equal(word(r, 0xa204), 20);
run(4000);
for (let i = 0; i < 10; i++) {
  run(5, "A");
  run(201);
  if (word(r, 0xa410) && word(r, 0xa424)) break;
}
for (let t = 0; t < 32000 && word(r, 0xa204) === 20; t += 10) {
  const b = t % 360 === 0 ? "" : t % 360 < 175 ? "Up+B" : "Down+B";
  if (t === 4000) sample("flight", b, 6);
  if (t === 16000) sample("flight-first", b, 6);
  if (t === 24000) sample("flight-second", b, 6);
  run(10, b);
}
save("landing");
console.log("Last scene", word(r, 0xa204), word(r, 0xa900));
