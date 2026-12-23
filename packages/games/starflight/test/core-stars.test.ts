import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { findStarTable } from "../core/index.ts";
import { ownRomPath } from "./ownfiles.ts";

test("star table is found by shape in a synthetic image", () => {
  const rom = new Uint8Array(0x4000);
  const at = 0x1234;
  for (let i = 0; i < 150; i++) rom.set([0, 1 + ((i * 7) % 250), 0, 1 + ((i * 11) % 220), 0, 10 + (i % 6)], at + i * 6);
  rom.set([0, 0x45, 0, 0x42, 0, 0x61], at + 150 * 6); // a following record with an out-of-range class ends the table
  const t = findStarTable(rom)!;
  assert.equal(t.offset, at);
  assert.equal(t.count, 150);
  assert.deepEqual(t.stars[1], { index: 1, x: 8, y: 12, starClass: 11 });
});

test("an image without a table returns null", () => {
  assert.equal(findStarTable(new Uint8Array(0x2000)), null);
});

const cfg = ownRomPath() ? { romPath: ownRomPath()! } : null;
test("local ROM: 270 stars, one of them at the starting system's coordinates", { skip: !cfg || !existsSync(cfg.romPath) }, () => {
  const t = findStarTable(new Uint8Array(readFileSync(cfg!.romPath)))!;
  assert.equal(t.count, 270);
  assert.ok(t.stars.some((s) => s.x === 125 && s.y === 100));
  assert.equal(new Set(t.stars.map((s) => `${s.x},${s.y}`)).size, 270);
});
