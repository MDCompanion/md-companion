// Fantastic Dizzy's area pictures (art.ts) and the map's view of them (companion.ts, mapPlan in
// companion/pagepanels.ts). Without the ROM: the kept form of a picture reads back the same, and the
// screens visited follow the line of play by the frame count. With a ROM in the library and the saved
// positions (skipped without them; looked for in $DIZZY_STATES, local/states/fantastic-dizzy and
// local/runtime/dev): the game's own unpacker, run apart from the machine, gives the tile art the
// game put in video memory, byte for byte; the picture drawn from the ROM equals the machine's own
// picture of the screen on show wherever plane A is drawn and no sprite covers it; and the map's
// view holds the area, its size, the picture and Dizzy's mark.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { AREA_HEIGHT, areaArt, areaTileArt, artFromKept, drawArt, fromBase64, keepArt, rgbOf, toBase64 } from "../art.ts";
import type { AreaArt } from "../art.ts";
import { AREA, CAMERA_X, DIZZY_X, DIZZY_Y, FRAMES, IN_PLAY, LOADED_WIDTH, VISITS_NAME, openCompanion, screensSeen } from "../companion.ts";
import type { DizzyViews, KeptVisits } from "../companion.ts";
import { mapPlan, mapScale } from "../companion/pagepanels.ts";
import { AREA_COUNT, areaRecord } from "../layout.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as r16 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
const STATE_DIRS = [process.env.DIZZY_STATES, localPath("states/fantastic-dizzy"), localPath("runtime/dev")].filter(
  (d): d is string => !!d,
);
const stateFile = (name: string) => STATE_DIRS.map((d) => join(d, name)).find((p) => existsSync(p));
const POSITIONS = ["dizzy_village.state", "dizzy_house_key.state", "dizzy_area1_f2152.state", "dizzy_area21_f935.state"];
const havePositions = POSITIONS.every((n) => stateFile(n));
const needs = (!found && "no ROM") || (!havePositions && "no saved positions");

const put = (r: Uint8Array, at: number, v: number) => ((r[at] = (v >> 8) & 0xff), (r[at + 1] = v & 0xff));
const put32 = (r: Uint8Array, at: number, v: number) => (put(r, at, v >>> 16), put(r, at + 2, v & 0xffff));

/** A machine at a saved position, run on until the area is loaded and the colours are steady. */
function machineAt(rom: Uint8Array, name: string, render = false): Genesis {
  const m = new Genesis(rom, { sound: false, render: render && drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(stateFile(name)!))) as MachineState);
  for (let settle = 0; settle < 240; settle++) {
    const rec = areaRecord(rom, r16(m.ram, AREA));
    if (rec && r16(m.ram, LOADED_WIDTH) === rec.width) break;
    m.runFrame();
  }
  for (let i = 0; i < 60; i++) m.runFrame();
  return m;
}

/** True when a sprite the machine shows covers screen pixel (x, y) (the sprite table's linked list). */
function underSprite(m: Genesis, x: number, y: number): boolean {
  const table = (m.vdp.reg[5] & 0x7f) << 9;
  for (let i = 0, n = 0; n < 80; n++) {
    const e = table + i * 8;
    const sy = (r16(m.vdp.vram, e) & 0x3ff) - 128;
    const size = m.vdp.vram[e + 2];
    const sx = (r16(m.vdp.vram, e + 6) & 0x1ff) - 128;
    if (x >= sx && x < sx + ((size >> 2) & 3) * 8 + 8 && y >= sy && y < sy + (size & 3) * 8 + 8) return true;
    i = m.vdp.vram[e + 3] & 0x7f;
    if (i === 0) break;
  }
  return false;
}

test("a picture's kept form reads back the same; base64 both ways", () => {
  for (const n of [0, 1, 2, 3, 4, 31]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + 13) & 255);
    assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
  }
  assert.equal(toBase64(new TextEncoder().encode("Dizzy")), "RGl6enk=");
  const art: AreaArt = {
    area: 3,
    columns: 2,
    rows: 1,
    words: Uint16Array.from([0x0001, 0x6802]),
    tiles: new Uint8Array(96).fill(0x12),
    palette: new Uint16Array(64).map((_, i) => (i * 2) & 0xeee),
  };
  const back = artFromKept(JSON.parse(JSON.stringify(keepArt(art))))!;
  assert.deepEqual([back.area, back.columns, back.rows, [...back.words], [...back.palette]], [3, 2, 1, [1, 0x6802], [...art.palette]]);
  assert.equal(back.tiles.length, 96, "tiles up to the last one named");
  assert.equal(artFromKept({ version: 0 }), null);
  // Tile 2 with x flip and palette 3: its pixels are colour 2 and 1 of line 3, mirrored.
  const pic = drawArt(art);
  assert.deepEqual([pic.width, pic.height], [16, 8]);
  assert.deepEqual([...pic.rgba.subarray((8 + 0) * 4, (8 + 0) * 4 + 3)], rgbOf(art.palette[48 + 2]));
  assert.deepEqual([...pic.rgba.subarray(0, 3)], rgbOf(art.palette[1]));
});

test("the screens visited follow the line of play: a step back in frames drops what came after", () => {
  const kept: Record<string, unknown> = {};
  const logic = openCompanion({ rom: null, kept: {}, keep: (n, v) => (kept[n] = v) });
  const r = new Uint8Array(0x10000);
  r[IN_PLAY] = 1;
  const at = (frame: number, area: number, x: number) => (
    put32(r, FRAMES, frame), put(r, AREA, area), put(r, DIZZY_X, x), put(r, DIZZY_Y, 100), logic.observe(r)
  );
  at(100, 1, 50);
  at(200, 1, 700);
  at(300, 2, 10);
  assert.deepEqual((kept[VISITS_NAME] as KeptVisits).areas, { "1": ["0,0", "2,0"], "2": ["0,0"] });
  assert.deepEqual((kept[VISITS_NAME] as KeptVisits).frames, { "1": [100, 200], "2": [300] });
  const v = at(150, 1, 60); // rewind (or an earlier saved state) to frame 150
  assert.deepEqual(
    v.areas.map((a) => [a.area, a.cells]),
    [[1, [[0, 0]]]],
  );
  assert.deepEqual((kept[VISITS_NAME] as KeptVisits).areas, { "1": ["0,0"] });
  // The next page starts from what was kept; a new game (frame count small again) starts empty.
  const next = openCompanion({ rom: null, kept: { ...kept }, keep: () => {} });
  put32(r, FRAMES, 120);
  assert.deepEqual(
    next.observe(r).areas.map((a) => a.cells),
    [[[0, 0]]],
  );
  const fresh = openCompanion({ rom: null, kept: { ...kept }, keep: () => {} });
  put32(r, FRAMES, 40);
  put(r, DIZZY_X, 400);
  assert.deepEqual(
    fresh.observe(r).areas.map((a) => a.cells),
    [[[1, 0]]],
  );
  assert.deepEqual(screensSeen(0), [[0, 0]]);
  assert.deepEqual(screensSeen(359), [
    [1, 0],
    [2, 0],
  ]);
});

test("the game's own unpacker, run apart from the machine, gives the tile art the game put in video memory", { skip: needs }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const name of ["dizzy_village.state", "dizzy_house_key.state"]) {
    const m = machineAt(rom, name);
    const area = r16(m.ram, AREA);
    const art = areaTileArt(rom, area)!;
    assert.equal(art.length / 32, r16(m.ram, 0x8052), `${name}: as many tiles as the game loaded`);
    let same = 0;
    for (let i = 0; i < art.length; i++) if (art[i] === m.vdp.vram[i]) same++;
    assert.equal(same, art.length, `${name}, area ${area}: ${same} of ${art.length} bytes`);
  }
  const missing = [];
  for (let a = 0; a < AREA_COUNT; a++) if (!areaArt(rom, a)) missing.push(a);
  assert.deepEqual(missing, [44], "every area but 44 has a picture");
});

test("the picture drawn from the ROM equals the machine's own picture of the screen on show", { skip: needs }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const name of POSITIONS) {
    const m = machineAt(rom, name, true);
    const area = r16(m.ram, AREA);
    const left = r16(m.ram, CAMERA_X) + 1;
    const pic = drawArt(areaArt(rom, area, m.ram)!);
    const r = m.renderer!;
    const px = new Uint8Array(r.pixels.buffer, r.pixels.byteOffset, r.pixels.byteLength);
    let same = 0;
    let all = 0;
    for (let y = 0; y < AREA_HEIGHT; y++) {
      for (let x = 0; x < 320; x++) {
        const p = y * pic.width + left + x;
        if (left + x >= pic.width || !pic.opaque[p] || underSprite(m, x, y)) continue;
        all++;
        const q = (y * r.outWidth + r.left + x) * 4;
        if (px[q] === pic.rgba[p * 4] && px[q + 1] === pic.rgba[p * 4 + 1] && px[q + 2] === pic.rgba[p * 4 + 2]) same++;
      }
    }
    assert.ok(all > 30000, `${name}: ${all} pixels compared`);
    assert.equal(same, all, `${name}, area ${area}, screen from ${left}: ${same} of ${all} pixels`);
  }
});

test("the map's view at the saved positions: the area, its size, the picture kept, Dizzy's mark", { skip: needs }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const want: Record<string, [number, number]> = { "dizzy_village.state": [1, 2496], "dizzy_house_key.state": [21, 480] };
  for (const [name, [area, width]] of Object.entries(want)) {
    const kept: Record<string, unknown> = {};
    const logic = openCompanion({ rom, kept: {}, keep: (n, v) => (kept[n] = v) });
    const m = machineAt(rom, name);
    const v: DizzyViews = logic.observe(m.ram);
    const map = v.map!;
    assert.deepEqual([map.area, map.width, map.height, map.picture], [area, width, 192, `area-${area}.json`], name);
    assert.deepEqual([map.x, map.y, map.screenX], [r16(m.ram, DIZZY_X), r16(m.ram, DIZZY_Y), r16(m.ram, CAMERA_X) + 1]);
    const art = artFromKept(JSON.parse(JSON.stringify(kept[`area-${area}.json`])))!;
    assert.deepEqual([art.columns * 8, art.rows * 8], [width, 192], "the kept picture is the area's size");
    const plan = mapPlan(v, null)!;
    assert.deepEqual([plan.here, plan.dizzy, plan.hidden], [true, { x: map.x, y: map.y }, []], "Unexplored starts Shown");
    const screens = Math.ceil(width / 320);
    const seen = new Set(map.cells.map((c) => c[0]));
    const hidden = mapPlan({ ...v, unexplored: "hidden" }, null)!;
    assert.deepEqual(
      hidden.hidden,
      Array.from({ length: screens }, (_, i) => i).filter((i) => !seen.has(i)),
      "Hidden darkens only the screens not visited",
    );
    assert.ok(seen.has(Math.floor(map.x / 320)), "Dizzy's screen is visited");
  }
  assert.equal(mapScale(400, 1000), 1.25, "one screen across the panel");
  assert.equal(mapScale(400, 96), 0.5, "or the room's height");
});
