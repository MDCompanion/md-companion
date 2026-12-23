// Spoilers. Visits every act's start and checks the wide view and the panels there. Run with Node.
// Supply an empty directory to keep zone starts and panel samples.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { starts } from "./play.ts";
import { views, type View } from "../status.ts";
import { OBJECTS, wideView } from "../wideview.ts";
import { drawnPieces } from "../../shared/sonicobjects.ts";
import { u16 } from "../../shared/bytes.ts";

const game = findGames().find((g) => g.known.game.id === "sonic-1" && g.identity.support === "supported");
if (!game) throw Error("Verified Sonic cartridge required");
const rom = new Uint8Array(readFileSync(game.path));
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const samples: NonNullable<View>[] = [];
const zones = new Set<string>();
const states: string[] = [];
// Per zone: object kinds drawn in the margins, pieces the decoder got wrong, kinds left out and why.
const kinds = new Map<string, { drawn: Set<number>; matched: Map<number, number>; missed: Map<number, number>; left: Set<string> }>();
const add = (m: Map<number, number>, id: number) => m.set(id, (m.get(id) ?? 0) + 1);

// The sprite table the game built: "y,x,size,attr" keys with counts, or null when it is full.
function spriteTable(m: Genesis) {
  const v = m.vdp.vram;
  const base = (m.vdp.reg[5] & 0x7e) << 9;
  const pool = new Map<string, number>();
  let link = 0;
  for (let n = 0; n < 80; n++) {
    const at = (base + link * 8) & 0xffff;
    const key = `${u16(v, at) & 0x3ff},${u16(v, at + 6) & 0x1ff},${v[at + 2] & 0x0f},${u16(v, at + 4)}`;
    pool.set(key, (pool.get(key) ?? 0) + 1);
    link = v[at + 3] & 0x7f;
    if (link === 0) return pool;
  }
  return null;
}
const s16 = (ram: Uint8Array, at: number) => (u16(ram, at) << 16) >> 16;

function runningJump(f: number) {
  // Longer jumps over the early ledges, then more room between jumps past the spring.
  const jump = f < 220 ? f % 90 < 20 : f < 1290 ? f % 60 < 45 : (f - 1290) % 80 < 50;
  return buttonMask(jump ? ["Right", "C"] : ["Right"]);
}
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
starts(rom, (source, i) => {
  if (i >= 19) return;
  const start = views(source.ram)!;
  const zone = start.name.replace(/ \d$/, "");
  if (out && i % 3 === 0 && i < 18) {
    const file = zone.toLowerCase().replaceAll(" ", "-") + ".state";
    writeFileSync(join(out, file), encodeState(source.snapshot()), { flag: "wx" });
    states.push("- " + file + " — " + start.name);
  }
  samples.push(start);
  const { m, view, r } = screen(source);
  const control = screen(source);
  let pixels = 0,
    moved = 0,
    checks = 0,
    maxX = start.x;
  let finish = false,
    next = false;
  const zoneKinds = kinds.get(zone) ?? { drawn: new Set(), matched: new Map(), missed: new Map(), left: new Set() };
  kinds.set(zone, zoneKinds);
  for (let f = 0; f < (i === 0 ? 4000 : 300); f++) {
    const keys = m.ram[0xfe1e] ? runningJump(f) : 0;
    m.setButtons(0, keys);
    view.beforeFrame();
    const prior = m.ram[0xf600] === 0x0c ? drawnPieces(m, OBJECTS, s16(m.ram, OBJECTS.cameraX), s16(m.ram, OBJECTS.cameraY)) : [];
    m.runFrame();
    // Objects that blink or hide keep a stale "drawn" bit, so a kind drawn in the margins fails only when it misses
    // more often than it matches. A frame where most pieces miss is one where the game did not refresh the table, and is skipped.
    const pool = prior.length ? spriteTable(m) : null;
    const hits = prior.map((piece) => {
      const key = `${piece.y},${piece.x},${piece.size},${piece.attr}`;
      const n = pool?.get(key) ?? 0;
      if (n > 1) pool!.set(key, n - 1);
      else if (n) pool!.delete(key);
      return n > 0;
    });
    if (pool && hits.filter(Boolean).length * 2 >= hits.length)
      prior.forEach((piece, k) => {
        add(hits[k] ? zoneKinds.matched : zoneKinds.missed, piece.id);
      });
    for (const [id] of view.lastDraw?.drawn ?? []) zoneKinds.drawn.add(id);
    for (const item of view.lastDraw?.left ?? []) zoneKinds.left.add(item.id + ": " + item.why);
    if (!pixels) {
      // Identical screen without extra pieces. Compare the whole middle as well as both margins.
      control.m.setButtons(0, keys);
      control.view.beforeFrame();
      control.view.map.extraCount = 0;
      control.m.runFrame();
      if (r.mapDrawn && view.map.extraCount) {
        assert.deepEqual(m.ram, control.m.ram);
        assert.equal(r.outWidth, 640);
        for (let y = 0; y < 360; y++)
          for (let x = 0; x < 640; x++) {
            const at = y * 640 + x;
            if (r.pixels[at] === control.r.pixels[at]) continue;
            assert.ok(y < 68 || y >= 292 || x < 160 || x >= 480);
            if (x < 160 || x >= 480) pixels++;
          }
        if (pixels) zones.add(zone);
      }
    }
    if (r.mapDrawn && view.map.spriteSet[0] === 2) moved++;
    // s1disasm, Sonic_Index: the falling death animation can leave the level.
    if (i !== 0 && m.ram[0xd024] >= 6) {
      console.log(start.name, "fall", f, m.ram[0xd024]);
      break;
    }
    if (f % 30 !== 29 && f !== 158) continue;
    const v = views(m.ram);
    if (!v) continue;
    if (v.name !== start.name) {
      assert.equal(i, 0);
      assert.equal(v.name, "Green Hill 2");
      next = true;
      samples.push(v);
      break;
    }
    maxX = Math.max(v.x, maxX);
    if (v.x >= v.terrain.width * 256 || v.y >= v.terrain.height * 256)
      throw Error(v.name + " outside map " + [f, v.x, v.y, v.terrain.width, v.terrain.height, m.ram[0xd024]]);
    assert.ok(v.terrain.chunks && Object.keys(v.terrain.chunks).length);
    checks++;
    if (f === 158 || f === 299 || (i === 0 && f % 300 === 299)) samples.push(v);
    if (i === 0 && !m.ram[0xfe1e] && v.score >= 6400) finish = true;
  }
  console.log(start.name, "side pixels", pixels, "corners", moved, "samples", checks, "max x", maxX, "finish/next", finish, next);
  assert.ok(pixels > 0 && moved && checks > 1 && maxX > start.x, start.name);
  if (i === 0) assert.ok(finish && next, "Step 5: tally and next act");
});
console.log("Visible extra objects:", [...zones]);
for (const [zone, k] of kinds)
  console.log(
    zone,
    "drawn",
    [...k.drawn].sort((a, b) => a - b).join(" "),
    "missed",
    [...k.missed].map(([id, n]) => id + ":" + n + "/" + (k.matched.get(id) ?? 0)).join(" "),
    "left",
    [...k.left].filter((w) => !w.includes("screen coordinates")),
  );
const wrong = [...kinds].flatMap(([z, k]) =>
  [...k.missed].filter(([id, n]) => k.drawn.has(id) && n > (k.matched.get(id) ?? 0)).map(([id]) => z + " " + id),
);
assert.deepEqual(wrong, [], "decoder pieces not in the sprite table");
if (out) {
  writeFileSync(join(out, "README.md"), ["Sonic revision 01, stage menu, no Tweaks.", ...states, ""].join("\n"), { flag: "wx" });
  writeFileSync(join(out, "samples.json"), JSON.stringify(samples));
}
