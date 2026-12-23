// Spoilers. Run directly with US, Europe or Japan and an optional player bit (0 or 1).
// A test-only starting-room code, following the stage select idea at
// https://forum.gamehacking.org/forum/video-game-hacking-and-development/hacker-threads/4732-new-game-genie-n64-gc-wii-ps2-codes/page127
// Use the game's own new-game operands and entrance table. No player option.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames, withCopy } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { balancedWords } from "../houserules.ts";
import { pieces } from "../objects.ts";
import { status } from "../status.ts";
import { wideView, bounds } from "../wideview.ts";

const region = process.argv[2] ?? "US";
const found = findGames().find((g) => g.known.game.id === "world-of-illusion");
assert.ok(found);
const copy = (found.copies ?? [found])
  .map((_, i) => withCopy(found, i))
  .find((c) => c.identity.support === "supported" && c.identity.version === region + " (dump)");
assert.ok(copy, "Verified cartridge required for " + region);
const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
const g = new Genesis(rom, { sound: true, render: drawWide });
const renderer = wideRenderer(g)!;
const ram = g.ram;
const word = (a: number) => u16(ram, a);
const delta = region === "Japan" ? -118 : region === "Europe" ? -4 : 0;
function run(n: number, b = "") {
  g.setButtons(0, b ? buttonMask(b) : 0);
  for (let i = 0; i < n; i++) g.runFrame();
}
run(240);
for (let i = 0; i < 13; i++) {
  run(5, i % 2 ? "C" : "Start");
  run(55);
}
run(140);
run(4, "C");
run(40);
assert.equal(status(ram), null);
const menu = g.snapshot();

// Some entrances reuse the preceding area's chunks. Starting there cold
// leaves the collision reader looking at title data. Ask the original loader
// (trap 14) for that set before jumping to the original room setup routine.
function preload(stage: number, entry: number) {
  let set = 0;
  if (stage === 2 && entry >= 2 && entry <= 11) set = 0x1413;
  if (stage === 2 && (entry === 13 || entry === 14)) set = 0x1615;
  if (stage === 4 && (entry === 2 || entry === 3)) set = 0x2a29;
  if (stage === 5 && entry >= 6 && entry <= 10) set = 0x3837;
  if (!set) return [];
  const setup = region === "Japan" ? 0x9afc : region === "Europe" ? 0x9d98 : 0x9d9c;
  const call = region === "Japan" ? 0x1fc8 : region === "Europe" ? 0x1fc0 : 0x1fc4;
  const address = [0, 0, setup >> 8, setup & 255];
  return [
    { at: call, expect: [0x4e, 0xb9, ...address], put: [0x4e, 0xb9, 0, 15, 255, 0] },
    { at: 0xfff00, expect: Array(14).fill(255), put: [0x20, 0x3c, set >> 8, set & 255, 0, 0, 0x4e, 0x4e, 0x4e, 0xf9, ...address] },
  ];
}

function start(stage: number, entry: number, player: number) {
  g.restore(menu);
  if (g.hasPatch("start")) g.removePatch("start");
  // Replace the initial stage constant and the two adjacent word clears
  // with the selected entrance and a zero low word. Keep the checksum.
  assert.equal(
    g.applyPatch(
      balancedWords(
        "start",
        [
          ...preload(stage, entry),
          {
            at: 0x21ff8 + delta,
            expect: [0, 1, 255, 218, 66, 120, 255, 222, 66, 120, 255, 224],
            put: [0, stage, 255, 218, 33, 252, 0, entry, 0, 0, 255, 222],
          },
          { at: 0x20f54 + delta, expect: [17, 248, 168, 90], put: [17, 252, 0, player] },
        ],
        0xffff0,
      ),
    ),
    "done",
  );
  run(4, "Start");
  for (let i = 0; i < 500 && word(0xffd0) !== 3; i++) run(1);
  assert.equal(word(0xffde), entry);
  assert.equal(ram[0xffd8], player);
  assert.deepEqual(status(ram), { stage, lives: 3, cards: 5 });
}

// Compare the queued pieces with the next frame's hardware list.
const decoded = new Int16Array(512);
function matches(count: number) {
  const v = g.vdp.vram;
  const table = (g.vdp.reg[5] & 126) << 9;
  for (let n = 10; n < 80; n++) {
    const a = table + n * 8;
    if (!v[a + 3]) break;
    for (let i = 0; i < count * 4; i += 4)
      if (
        decoded[i] === (u16(v, a + 6) & 511) - 128 &&
        decoded[i + 1] === (u16(v, a) & 511) - 128 &&
        decoded[i + 2] === v[a + 2] &&
        (decoded[i + 3] & 65535) === u16(v, a + 4)
      )
        return true;
  }
  return false;
}

const players = process.argv[3] === undefined ? [1, 0] : [Number(process.argv[3])];
for (const player of players)
  for (let stage = 1; stage <= 5; stage++) {
    let wide = 0,
      locked = 0,
      frames = 0,
      matched = false,
      far = false,
      bar = false;
    const failures: string[] = [];
    // Adjacent lists of word offsets at $E255A..$E2605.
    const entries = [0, 6, 19, 11, 20, 30][stage];
    for (let entry = 0; entry < entries; entry++) {
      start(stage, entry, player);
      const view = wideView(g);
      view.viewWidth = 480;
      view.panelsAtEdges = true;
      const map = view.map;
      const [lo, hi] = bounds(ram, 0);
      const fixed = lo === hi;
      if (fixed) locked++;
      else wide++;
      for (let i = 0; i < 200 && word(0xffde) === entry && word(0xffd0) === 3; i++) {
        view.beforeFrame();
        if (fixed) {
          assert.equal(view.scene, "console");
          break;
        }
        if (!map.ok) {
          failures.push(entry + "@" + i);
          break;
        }
        const button = i > 65 ? "Right" : "";
        const count = matched ? 0 : pieces(rom, ram, decoded, false);
        const checkBar = !bar && i >= 65 && view.scene === "act";
        const checkFar =
          !far &&
          !checkBar &&
          view.scene === "act" &&
          map.extraEntry.subarray(0, 4 * map.extraCount).some((x, j) => j % 4 === 0 && x >= -80 && x < 400);
        const before = checkBar || checkFar ? g.snapshot() : null;
        run(1, button);
        if (!matched && matches(count)) matched = true;
        if (i >= 65 && !renderer.mapDrawn) {
          failures.push(entry + " dark@" + i);
          break;
        }
        if (!renderer.mapDrawn) continue;
        frames++;
        if (!before) continue;
        const pixels = renderer.pixels.slice();
        g.restore(before);
        if (checkBar) {
          view.panelsAtEdges = false;
          view.beforeFrame();
          run(1, button);
          view.panelsAtEdges = true;
          const middle = renderer.pixels;
          // Opaque display pixels change position. Compare with their old positions
          // in the unmodified centre, allowing the playfield to show through.
          for (const [x0, x1, shift] of [
            [16, 100, -80],
            [120, 172, 212],
          ]) {
            let moved = 0;
            for (let y = 8; y < 24; y++)
              for (let x = x0; x < x1; x++) {
                const p = y * 480 + x + 80;
                if (middle[p] !== pixels[p] && middle[p] === pixels[p + shift]) moved++;
              }
            assert.ok(moved > 10, "corner pixels " + moved);
          }
          bar = true;
        } else {
          map.extraCount = 0;
          run(1, button);
          for (let p = 0; p < 480 * 224; p++)
            if (renderer.pixels[p] !== pixels[p]) {
              assert.ok(p % 480 < 80 || p % 480 >= 400);
              far = true;
            }
        }
      }
    }
    console.log(region, player, stage, wide, locked, frames, matched, far, bar, failures);
    if (failures.length || !far || !matched || !bar) process.exitCode = 1;
  }
