import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  decodePlane,
  findFont,
  parseReadouts,
  parseSurfacePosition,
  PLANE_BYTES,
  PLANE_STRIDE,
  readScreenText,
  SCREEN_COLS,
  SCREEN_ROWS,
} from "../core/index.ts";
import { ownRomPath } from "./ownfiles.ts";

/** A tiny fake ROM holding only the two glyph tables and the conversion routine's first bytes. */
function fakeRom(): Uint8Array {
  const rom = new Uint8Array(0x1000);
  const chars = [0x21, 0x20, 0x3a, 0x2c, 0x3f, 0x2e]; //  !  space  :  ,  ?  .
  const glyphs = [0x28, 0x00, 0x2c, 0x33, 0x2d, 0x32];
  const at = 0x400;
  rom.set([...chars, 0xff, ...glyphs, 0xff], at);
  rom.set([0x02, 0x42, 0x00, 0xff, 0xb4, 0x7c, 0x00, 0x30, 0x6d, 0x00, 0x00, 0x12], at + chars.length + glyphs.length + 2);
  return rom;
}

function glyphOf(ch: string): number {
  const c = ch.charCodeAt(0);
  if (c >= 0x30 && c <= 0x39) return c - 0x2f;
  if (c >= 0x41 && c <= 0x5a) return c - 0x36;
  return ({ "!": 0x28, " ": 0x00, ":": 0x2c, ",": 0x33, "?": 0x2d, ".": 0x32 } as Record<string, number>)[ch];
}

function plane(lines: Record<number, string>, base: number, attr = 0): Uint8Array {
  const p = new Uint8Array(PLANE_BYTES);
  for (const [row, text] of Object.entries(lines)) {
    [...text].forEach((ch, col) => {
      const w = (glyphOf(ch) + base + attr) & 0xffff;
      p[Number(row) * PLANE_STRIDE + col * 2] = w >> 8;
      p[Number(row) * PLANE_STRIDE + col * 2 + 1] = w & 0xff;
    });
  }
  return p;
}

test("the glyph tables are found and text is read back from a plane", () => {
  const font = findFont(fakeRom())!;
  assert.equal(font.glyphs.get(11), "A");
  assert.equal(font.glyphs.get(1), "0");
  assert.equal(font.glyphs.get(0x2c), ":");
  const p = plane({ 3: "  FUEL: 20.0", 5: "READY, CAPTAIN!" }, 0x201, 0xe000); // attribute bits must be ignored
  const rows = decodePlane(p, 0x201, font);
  assert.equal(rows.length, SCREEN_ROWS);
  assert.equal(rows[3].length, SCREEN_COLS);
  assert.equal(rows[3].trimEnd(), "  FUEL: 20.0");
  assert.equal(rows[5].trimEnd(), "READY, CAPTAIN!");
});

test("the right plane and font base are chosen automatically", () => {
  const font = findFont(fakeRom())!;
  const starport = plane({ 6: "REPORT TO THE FRONT DESK" }, 0x556);
  const empty = new Uint8Array(PLANE_BYTES);
  // The live font base is wrong for this screen; the known bases are tried as well.
  const rows = readScreenText([starport, empty], 0x201, font);
  assert.equal(rows[6].trim(), "REPORT TO THE FRONT DESK");
});

test("readouts: labels, continuation lines, and hidden values", () => {
  const rows = [
    "  ALPHA:       FIRST, SECOND",
    "  BETA GAMMA:  ???",
    "  DELTA:       ONE",
    "               TWO",
    "               THREE",
    "",
    "   UNRELATED TEXT",
  ];
  assert.deepEqual(parseReadouts(rows), [
    { label: "ALPHA", values: ["FIRST, SECOND"] },
    { label: "DELTA", values: ["ONE", "TWO", "THREE"] },
  ]);
});

const cfg = ownRomPath() ? { romPath: ownRomPath()! } : null;
test("local ROM: the real glyph tables are found", { skip: !cfg || !existsSync(cfg.romPath) }, () => {
  const font = findFont(new Uint8Array(readFileSync(cfg!.romPath)))!;
  assert.equal(font.glyphs.size, 64);
  assert.equal(font.glyphs.get(36), "Z");
  assert.equal(font.glyphs.get(0), " ");
});

test("latitude and longitude are read from the HUD box and turned into map cells", () => {
  const rows = ["", "", "  20.0", "", "", "   34N", "   68W", "", ""];
  const p = parseSurfacePosition(rows)!;
  assert.deepEqual([p.lat, p.latHemisphere, p.lon, p.lonHemisphere], [34, "N", 68, "W"]);
  assert.ok(Math.abs(p.cellX - 39.8) < 0.1 && Math.abs(p.cellY - 19.9) < 0.1); // the cursor was at cell (40, 20)
  const corner = parseSurfacePosition(["", "", "", "", "", "  180 W", "   90 N"])!;
  assert.deepEqual([corner.cellX, corner.cellY], [0, 0]);
  const se = parseSurfacePosition(["", "", "", "", "", "   45E", "   30S"])!;
  assert.deepEqual([se.cellX, se.cellY], [80, 120 / 2.8125]);
  // Galaxy coordinates in the same box are not a surface position.
  assert.equal(parseSurfacePosition(["", "", "", "", "", "   125", "   100"]), null);
});
