// Objects beyond the console picture. The walk is the module test's way into the first act.
// The decoder is checked against the sprite table the game built; the wide picture's middle
// stays the console's, and work RAM stays equal.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { OBJECTS } from "../wideview.ts";
import type { SonicWideView } from "../wideview.ts";
import { drawnPieces } from "../../shared/sonicobjects.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "sonic-1");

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

test("loaded objects outside the picture are drawn, and the ones on screen match the sprite table", {
  skip: found ? false : "no Sonic the Hedgehog ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide) as SonicWideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const drawn = new Map<number, number>();
  const left = new Map<string, number>();
  const missed = new Map<number, number>();
  let grown = 0;
  for (let f = 0; f < 1800; f++) {
    let mask = 0;
    if (plain.ram[0xf600] === 4 && f > 700 && f % 40 < 4) mask = buttonMask("Start");
    if (plain.ram[0xf600] === 0x0c) mask = buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]);
    rules.beforeFrame();
    const cam = (((wide.ram[OBJECTS.cameraX] << 8) | wide.ram[OBJECTS.cameraX + 1]) << 16) >> 16;
    const camY = (((wide.ram[OBJECTS.cameraY] << 8) | wide.ram[OBJECTS.cameraY + 1]) << 16) >> 16;
    const prior = wide.ram[0xf600] === 0x0c ? drawnPieces(wide, OBJECTS, cam, camY) : [];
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
    for (const item of draw.left) left.set(`${item.id}:${item.why}`, (left.get(`${item.id}:${item.why}`) ?? 0) + 1);
    for (let i = 0; i < draw.count; i++) {
      const x = rules.map.extraEntry[i * 4];
      const y = rules.map.extraEntry[i * 4 + 1];
      const size = rules.map.extraEntry[i * 4 + 2];
      const w = (((size >> 2) & 3) + 1) * 8;
      const h = ((size & 3) + 1) * 8;
      assert.ok(x + w <= 0 || y + h <= 0 || x >= 320 || y >= 224, `sprite inside the picture at frame ${f}`);
    }
    const sprites = table(wide);
    const pool = new Map<string, number>();
    for (const s of sprites) {
      const key = `${s.y},${s.x},${s.size},${s.attr}`;
      pool.set(key, (pool.get(key) ?? 0) + 1);
    }
    for (const piece of prior) {
      const key = `${piece.y},${piece.x},${piece.size},${piece.attr}`;
      const n = pool.get(key) ?? 0;
      if (n > 0) {
        if (n === 1) pool.delete(key);
        else pool.set(key, n - 1);
      } else missed.set(piece.id, (missed.get(piece.id) ?? 0) + 1);
    }
  }
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
  assert.deepEqual(
    [...missed.entries()].sort((a, b) => a[0] - b[0]),
    [],
  );
  assert.deepEqual(
    [...drawn.entries()].sort((a, b) => a[0] - b[0]),
    [
      [17, 2511],
      [28, 730],
      [31, 1141],
      [34, 175],
      [37, 2949],
      [38, 301],
      [39, 32],
      [40, 3],
      [43, 397],
      [59, 404],
      [64, 853],
      [65, 226],
      [68, 124],
    ],
  );
  assert.ok((left.get("33:screen coordinates; the console already places it") ?? 0) > 700);
  assert.ok((left.get("73:mappings are not in the ROM or in work RAM") ?? 0) > 300);
  assert.equal(
    [...left.keys()].some((k) => k.endsWith("art is not in video memory")),
    false,
  );
});
