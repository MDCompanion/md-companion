// Objects and rings beyond the console picture. The walk is the module test's way into the first act.
// The decoder is checked against the sprite table the game built; the wide picture's middle
// stays the console's, and work RAM stays equal.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { game } from "../module.ts";
import { GAME_MODE, OBJECTS, inAct } from "../wideview.ts";
import type { Sonic3kWideView } from "../wideview.ts";
import { drawnPieces } from "../../shared/sonicobjects.ts";
import { ringPieces } from "../rings.ts";
import { MAIN } from "../../shared/localdata.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const oldFile = join(MAIN, "genesis-roms/steam/Sonic_Knuckles_wSonic3.bin");
const STEAM = existsSync(oldFile) ? oldFile : join(MAIN, "genesis-roms/Sonic_Knuckles_wSonic3.bin");

function table(m: Genesis): { y: number; x: number; size: number; attr: number }[] {
  const v = m.vdp.vram;
  const base = (m.vdp.reg[5] & 0x7e) << 9;
  const out: { y: number; x: number; size: number; attr: number }[] = [];
  let link = 0;
  for (let n = 0; n < 80; n++) {
    const at = (base + link * 8) & 0xffff;
    out.push({ y: word(v, at) & 0x3ff, x: word(v, at + 6) & 0x1ff, size: v[at + 2] & 0x0f, attr: word(v, at + 4) });
    const next = v[at + 3] & 0x7f;
    if (next === 0) break;
    link = next;
  }
  return out;
}

test("loaded objects and rings outside the picture are drawn, and the ones on screen match the sprite table", {
  skip: existsSync(STEAM) ? false : "no Sonic 3 & Knuckles file found",
}, () => {
  const rom = new Uint8Array(readFileSync(STEAM));
  const plain = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
  const wide = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide) as Sonic3kWideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const drawn = new Map<number, number>();
  const left = new Map<string, number>();
  const missed = new Map<number, number>();
  let grown = 0;
  let ringMiss = 0;
  let ringHit = 0;
  let farRings = 0;
  for (let f = 0; f < 3000; f++) {
    let mask = 0;
    if (f > 300 && plain.ram[GAME_MODE] !== 0x0c && f % 60 < 4) mask = buttonMask("Start");
    if (plain.ram[GAME_MODE] === 0x0c) mask = buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]);
    rules.beforeFrame();
    const cam = (((wide.ram[OBJECTS.cameraX] << 8) | wide.ram[OBJECTS.cameraX + 1]) << 16) >> 16;
    const camY = (((wide.ram[OBJECTS.cameraY] << 8) | wide.ram[OBJECTS.cameraY + 1]) << 16) >> 16;
    const prior = inAct(wide) ? drawnPieces(wide, OBJECTS, cam, camY) : [];
    const rings = inAct(wide) ? ringPieces(wide).filter((ring) => ring.built) : [];
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    assert.ok(
      plain.ram.every((v, a) => v === wide.ram[a]),
      `work RAM differs at frame ${f}`,
    );
    const p = plain.renderer!;
    const r = wide.renderer!;
    if (r.outWidth <= 320) continue;
    grown++;
    for (let y = 0; y < 224; y += 7)
      for (let x = 0; x < 320; x++)
        assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}`);
    const draw = rules.lastDraw;
    if (!draw) continue;
    for (const [id, n] of draw.drawn) drawn.set(id, (drawn.get(id) ?? 0) + n);
    for (const item of draw.left)
      left.set(`${item.id.toString(16)}:${item.why}`, (left.get(`${item.id.toString(16)}:${item.why}`) ?? 0) + 1);
    farRings += rules.lastRings;
    for (let i = 0; i < rules.map.extraCount; i++) {
      const x = rules.map.extraEntry[i * 4];
      const y = rules.map.extraEntry[i * 4 + 1];
      const size = rules.map.extraEntry[i * 4 + 2];
      const w = (((size >> 2) & 3) + 1) * 8;
      const h = ((size & 3) + 1) * 8;
      assert.ok(x + w <= 0 || y + h <= 0 || x >= 320 || y >= 224, `sprite inside the picture at frame ${f}`);
    }
    const sprites = table(wide);
    // A full table means the builder kept the on-screen flag and wrote no sprite (d7 ran out).
    const full = sprites.length >= 80;
    const pool = new Map<string, number>();
    for (const s of sprites) {
      const key = `${s.y},${s.x},${s.size},${s.attr}`;
      pool.set(key, (pool.get(key) ?? 0) + 1);
    }
    for (const ring of rings) {
      const x = (ring.x + 128) & 0x1ff;
      const y = (ring.y + 128) & 0x3ff;
      if (sprites.some((s) => s.y === y && s.x === x && (s.size & 15) === (ring.size & 15) && s.attr === ring.attr)) ringHit++;
      else if (!full) ringMiss++;
    }
    for (const piece of prior) {
      const key = `${piece.y},${piece.x},${piece.size},${piece.attr}`;
      const n = pool.get(key) ?? 0;
      if (n > 0) {
        if (n === 1) pool.delete(key);
        else pool.set(key, n - 1);
      } else if (!full) missed.set(piece.id, (missed.get(piece.id) ?? 0) + 1);
    }
  }
  assert.ok(grown > 1000, `the wide view was on for ${grown} frames`);
  assert.deepEqual(
    [...missed.entries()].sort((a, b) => a[0] - b[0]),
    [],
  );
  assert.equal(ringMiss, 0);
  assert.equal(ringHit, 766);
  assert.equal(farRings, 541);
  assert.deepEqual(
    [...drawn.entries()].sort((a, b) => a[0] - b[0]),
    [
      [0x1365c, 112],
      [0x160d2, 56],
      [0x1abb6, 3],
      [0x1cd8a, 978],
      [0x1d566, 486],
      [0x1ec6c, 520],
      [0x1faf2, 508],
      [0x1fd08, 1172],
      [0x20594, 1538],
      [0x22442, 401],
      [0x2248a, 364],
      [0x2251e, 2427],
      [0x2257e, 298],
      [0x22ef4, 1328],
      [0x23050, 1056],
      [0x24090, 480],
      [0x255f4, 540],
      [0x2a5f8, 8],
      [0x2c2a6, 3736],
      [0x2c2dc, 22112],
      [0x2c312, 16608],
      [0x2c348, 18200],
      [0x2c778, 2],
      [0x61d92, 164],
      [0x61f70, 978],
      [0x86d5e, 15],
      [0x8715a, 20],
      [0x872cc, 8],
      [0x8741c, 24],
      [0x8744c, 8],
    ],
  );
  assert.equal(left.get("18b3e:mappings are not in the ROM or in work RAM"), 4399);
  assert.equal(left.get("6c2c:screen coordinates; the console already places it"), 2192);
});
