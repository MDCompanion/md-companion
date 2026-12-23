// Spoilers. Visits every act's start and checks the wide view and the panels there. Run with Node
// and an optional empty output directory for panel samples and five starts.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { select, order } from "./starts.ts";
import { actView, type ActView, WIDTH, HEIGHT } from "../status.ts";
import { wideView, CAMERA_X, CAMERA_Y, OBJECTS } from "../wideview.ts";
import { appendFarRings } from "../rings.ts";
import { u16 } from "../../shared/bytes.ts";

const game = findGames().find((g) => g.known.game.id === "sonic-2" && g.identity.support === "supported");
if (!game) throw Error("Verified cartridge required");
const rom = new Uint8Array(readFileSync(game.path));
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const samples: NonNullable<ActView>[] = [];
const keep = new Map<number, string>([
  [6, "casino"],
  [14, "metropolis"],
  [17, "sky"],
  [18, "wing"],
  [19, "egg"],
] as const);
const notes = ["Sonic 2 revision 01, one player, no Tweaks."];
function screen(source: Genesis) {
  const m = new Genesis(rom, { sound: true, render: drawWide });
  m.restore(source.snapshot());
  m.renderer!.spriteLimit = false;
  const view = wideView(m);
  view.viewWidth = 640;
  view.viewHeight = 360;
  view.panelsAtEdges = true;
  assert.equal(view.aidOn, false);
  return { m, view, r: wideRenderer(m)! };
}
function buttons(i: number, f: number) {
  if (i === 17) return 0;
  // Longer opening jumps carry the player up the rise in Hill Top 2.
  if (i === 9) return buttonMask(f % 60 < 45 ? "Right+C" : "Right");
  const jump = f < 270 ? f % 90 < 20 : (f - 270) % 60 < 45;
  return buttonMask(jump ? "Right+C" : "Right");
}
function visit(source: Genesis, i: number) {
  const { m, view, r } = screen(source);
  if (i === order.length) {
    for (let f = 0; f < 120; f++) {
      view.beforeFrame();
      m.runFrame();
      assert.equal(m.vdp.reg[12] & 1, 0);
      assert.equal(r.outWidth, 256);
      assert.equal(r.mapDrawn, false);
      assert.equal(actView(m.ram), null);
    }
    console.log("Special stage at 256");
    return;
  }
  const initial = actView(m.ram)!;
  const filename = keep.get(i);
  if (out && filename) {
    writeFileSync(join(out, filename + ".state"), encodeState(m.snapshot()), { flag: "wx" });
    notes.push("- " + filename + ".state — " + initial.title);
  }
  samples.push(initial);
  const control = screen(source);
  let recovered = 0;
  const whole = new Int16Array(view.map.extraEntry.length);
  let ringPixels = 0;
  let side = 0,
    added = 0,
    rings = 0,
    moved = 0,
    ink = 0,
    marks = 0,
    checks = 0;
  let tally = false,
    next = false;
  const x0 = u16(m.ram, OBJECTS.base + 8);
  let distance = 0;
  for (let f = 0; f < (i === 0 ? 3600 : i === 9 ? 720 : 360); f++) {
    const keys = m.ram[0xfe1e] ? buttons(i, f) : 0;
    m.setButtons(0, keys);
    view.beforeFrame();
    // Compare with taking the first rings of the entire list, even ones far outside this view.
    if (i === 0 && view.scene === "act" && view.lastRings) {
      const used = view.lastDraw!.count;
      const count = appendFarRings(m, whole, used, 65536, 65536);
      const entries = view.map.extraEntry;
      for (let a = 4 * used; a < view.map.extraCount * 4; a += 4) {
        assert.ok(entries[a] < 480 && entries[a + 1] < 292);
        let found = false;
        for (let b = 4 * used; b < (used + count) * 4; b += 4) if (whole[b] === entries[a] && whole[b + 1] === entries[a + 1]) found = true;
        if (!found) recovered++;
      }
    }
    const plain = !ink && view.map.spriteSet[0] === 2 ? screen(m).m : null;
    plain?.setButtons(0, keys);
    plain?.runFrame();
    m.runFrame();
    if (!side || (i === 9 && !ringPixels)) {
      // Alternate two controls in Hill Top 2 to check the rings separately from the objects.
      const compareRings = i === 9 && f % 2 === 0;
      control.m.setButtons(0, keys);
      control.view.beforeFrame();
      const map = control.view.map;
      if (control.view.scene === "act") {
        const objects = control.view.lastDraw!.count;
        if (compareRings) map.extraCount = objects;
        else {
          map.extraEntry.copyWithin(0, objects * 4);
          map.extraCount = control.view.lastRings;
        }
      }
      control.m.runFrame();
      if (r.mapDrawn && (compareRings ? view.lastRings : view.lastDraw?.count)) {
        assert.deepEqual(m.ram, control.m.ram);
        for (let y = 0; y < 360; y++)
          for (let x = 0; x < 640; x++) {
            const at = y * 640 + x;
            if (r.pixels[at] === control.r.pixels[at]) continue;
            assert.ok(y < 68 || y >= 292 || x < 160 || x >= 480);
            if (x < 160 || x >= 480) {
              if (compareRings) ringPixels++;
              else side++;
            }
          }
      }
    }
    if (r.mapDrawn) {
      added += view.lastDraw?.count ?? 0;
      rings += view.lastRings;
      if (view.map.spriteSet[0] === 2) {
        moved++;
        assert.equal(r.outWidth, 640);
        assert.equal(view.map.spriteSet.filter((s) => s === 2).length, 10);
        if (plain) {
          assert.deepEqual(plain.ram, m.ram);
          for (const [tile, top, dy] of [
            [0x6ca, 8, 0],
            [0x7d4, 200, 136],
          ]) {
            let solid = 0;
            for (let y = 0; y < 8; y++)
              for (let x = 0; x < 8; x++) {
                const b = m.vdp.vram[tile * 32 + y * 4 + (x >> 1)];
                if (!(x & 1 ? b & 15 : b >> 4)) continue;
                assert.equal(
                  r.pixels[(top + dy + y) * 640 + 16 + x],
                  plain.renderer!.pixels[(top + y) * 320 + 16 + x],
                  initial.title + " corner " + tile,
                );
                solid++;
              }
            assert.ok(solid);
            ink += solid;
          }
        }
      }
    }
    if (f % 60 !== 59) continue;
    const v = actView(m.ram);
    if (!v) continue;
    if (v.title !== initial.title) {
      assert.equal(i, 0);
      assert.equal(v.title, "Emerald Hill 2");
      assert.equal(v.score, 15800);
      next = true;
      samples.push(v);
      break;
    }
    checks++;
    const x = u16(m.ram, OBJECTS.base + 8),
      y = u16(m.ram, OBJECTS.base + 12);
    distance = Math.max(distance, Math.abs(x - x0));
    assert.ok(v.map.u >= 0 && v.map.u < WIDTH && v.map.v >= 0 && v.map.v < HEIGHT);
    assert.equal(v.map.rows.length, HEIGHT);
    assert.ok(v.map.rows.every((row) => row.length === WIDTH));
    assert.deepEqual(view.pointer(), []);
    view.aidOn = true;
    const marksHere = view.pointer();
    if (m.ram[0xfe1e] && r.mapDrawn) {
      assert.equal(marksHere.length, 1);
      assert.equal(marksHere[0].x, x - u16(m.ram, CAMERA_X) + 160);
      assert.equal((marksHere[0].y - 68 + 28) & 2047, (y - u16(m.ram, CAMERA_Y)) & 2047);
      marks++;
    }
    if (!m.ram[0xfe1e]) assert.deepEqual(marksHere, []);
    view.aidOn = false;
    if (i === 0 && v.score === 15800 && !m.ram[0xfe1e]) tally = true;
    if (f === 119 || f === 299 || (i === 0 && f % 300 === 239)) samples.push(v);
  }
  console.log(
    i,
    initial.title,
    JSON.stringify({ recovered, ringPixels, side, added, rings, moved, ink, marks, checks, distance, tally, next }),
  );
  assert.ok(moved && ink && marks && checks && distance, initial.title);
  if (i === 9) assert.ok(rings > 0 && ringPixels > 0, initial.title);
  assert.ok(side > 0, initial.title);
  if (i === 0) assert.ok(recovered > 0, "late rings reach the margins");
  if (i === 0) assert.ok(tally && next, "Step 5: tally and next act");
}
select(
  rom,
  Array.from({ length: order.length + 1 }, (_, i) => i),
  visit,
);
if (out) {
  writeFileSync(join(out, "README.md"), notes.join("\n") + "\n", { flag: "wx" });
  writeFileSync(join(out, "samples.json"), JSON.stringify(samples));
}
