// Spoilers for Alien 3. Short trips from a level's start to an air duct and back, after the stage
// descriptions in Rob McGregor's guide (gamefaqs.gamespot.com/genesis/586019-alien-3/faqs/15540) and
// the stage order of the map index at vgmaps.de/maps/genesis/alien-3, which credits John Brain.
// Run directly with Node for the full sweep. ALIEN3_STATES can point
// to the state directory to save missing approaches for the short tests.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { u16 as w } from "../../shared/bytes.ts";
import { cartridge, press, starts } from "../bot/play.ts";
import { FLAGS, layout } from "../level.ts";
import { beyond, pieces, resting } from "../sprites.ts";
import { differences, origin, wideView } from "../wideview.ts";

const routes: Record<number, string> = {
  1: "1249:Right+B 110:Down 240:Left+B 190:Left 90:Down+Left 140:Right",
  2: "600:Right+B 300:Up 100:Up+B 300:Up 95:Right+B 23:Right 135:Down 120:Right 160:Left",
  3: "250:Right+B 40:Right 57:Down 26:Right 36:Right+C 33:Right 50:Right+C 47:Right 78:Down 42:Left 52:Left+C 30:Left 44:Left+C 19:Left 44:Left+C 28:Left 46:Left+C 70:Left 185:Down 192:Right 220:Left",
  5: "68:Right+B 73:Down 381:Right+B 100:Up 165:Right 95 14:Right 220:Down 172:Left 180:Right",
  6: "1100:Right+B 30:Up 110:Right 260:Down 26:Left 340:Down 15 130:Down 325:Left+B 160:Left+C 160:Left 4:Right 108:Down 21:Right 70:Down+B 63:Right 128:Down+B 42:Right 100:Down+B 137:Right 30:Up 42:Right 295:Down 94:Left 98:Down 400:Left+B 90:Left 158:Down+B 200:Left 190:Right",
  7: "36:Right 150:Up 192:Right+B 10:Right 100:Up 210:Right+B 45:Left 185:Down 125:Left+B 190:Down 130:Left+B 80:Left 170:Right",
  13: "440:Left+B 51:Right 84:Up 60:Left+B 4:Left 104:Up 190:Right+B 40:Up 368:Right+B 94:Right 116:Up 190:Right+B 48:Left 15:Up 90:B 280:Up 210:Right+B 160:Right 175:Left",
  15: "70:Left+B 645:Up 120:B 90:Up 270:Left+B 160:Left 615:Up 110:Left+B 185:Up 145:B 312:Up 90:B 125:Up 103:Left+B 66:Up 84:Up+B 60:Up 190:Right+B 5:Left 5:Right 5:Left 5:Right 5:Left 5:Right 5:Left 5:Right 5:Left 245:Right 210:Left",
  17: "190:Right+B 470:Right 25:Left 120:Down 15:Left 120:Down 188:Left 248:Right 120:Down 180:Right 112:Right+B 840:Up 145:Right 175:Left",
};

// Check the first three builds, without waiting for an animation to
// happen to agree. The first must be the predicted pose. Later ones use
// the live actor because the ambusher is already falling.
function track(m: Genesis, kind: number, column: number, row: number) {
  const r = m.ram,
    cpu = m.cpu.r;
  const expected: number[][] = [];
  let at = 0,
    frames = 0,
    outside = 0;
  // The pending table starts at $FF0458. Follow the same entries into
  // the chip's sprite table after the transfer at the frame boundary.
  const preview = new Set<string>();
  const entries = new Int16Array(512);
  const table: { index: number; rows: number[][] }[] = [];
  function compareChip() {
    if (!table.length) return;
    const { reg, vram } = m.vdp;
    const base = (reg[5] & 126) << 9;
    const { index, rows } = table[0];
    if (
      rows.every(([x, y, size, attr], i) => {
        const p = base + index + i * 8;
        return w(vram, p + 6) === x && w(vram, p) === y && vram[p + 2] === size && w(vram, p + 4) === attr;
      })
    ) {
      table.shift();
    }
  }
  m.onExec(0x12d28, () => {
    const a = cpu[13] & 65535;
    if (frames === 3 || (r[a + 142] & 31) !== kind) return;
    const l = layout(r)!;
    const n = column * l.height + row;
    if (w(r, a + 140) !== FLAGS + n) return;
    const actor = { id: w(r, a + 42) + w(r, a + 44), x: w(r, a + 4), y: w(r, a + 8) };
    if (!frames) assert.deepEqual(resting(r, l, n, kind), actor, "first pose " + kind);
    at = cpu[9] & 65535;
    expected.length = 0;
    pieces(m, actor.id, actor.x - cpu[3], actor.y - cpu[4], 0, (x, y, size, attr) => {
      expected.push([x & 65535, y & 65535, size, attr]);
    });
  });
  m.onExec(0x12d72, () => {
    if (!at) return;
    const actual = [];
    for (let a = at; a < (cpu[9] & 65535); a += 8) {
      const x = w(r, a + 6),
        y = w(r, a),
        size = r[a + 2];
      actual.push([x, y, size, w(r, a + 4)]);
      if (x < 128 || y < 128 || x + 8 * (1 + (size >> 2)) > 448 || y + 8 * (1 + (size & 3)) > 352) outside++;
    }
    assert.ok(actual.length);
    assert.deepEqual(expected, actual, "margin pieces " + kind);
    if (!frames && kind === 30) {
      for (const [x, y, size, attr] of actual)
        assert.ok(preview.has([(x + cpu[3]) & 65535, (y + cpu[4]) & 65535, size, attr].join()), "missing waiting piece");
    }
    table.push({ index: at - 0x458, rows: actual });
    frames++;
    at = 0;
  });
  return {
    sample() {
      compareChip();
      if (frames || kind !== 30) return;
      const l = layout(r);
      if (!l || !l.layer || (r[FLAGS + column * l.height + row] & 31) !== kind) return;
      const { x, y } = origin(m, 0);
      const count = beyond(m, l, x, y, 640, 360, entries);
      for (let i = 0; i < count * 4; i += 4)
        preview.add([entries[i] + x, entries[i + 1] + y, entries[i + 2], entries[i + 3] & 65535].join());
    },
    result() {
      assert.equal(table.length, 0, "chip did not show every build");
      assert.equal(frames, 3);
      assert.ok(outside > 0);
      return "alien " + kind + " builds " + frames + " margin pieces " + outside;
    },
  };
}

// Record cells in the real margin before the console has shown them.
// Compare once the camera reaches the same world position. Never key by
// a ring offset, which can name several different parts of the level.
function ductCheck(m: Genesis, view: ReturnType<typeof wideView>) {
  const renderer = wideRenderer(m)!;
  const seen = new Set<string>();
  const predictions = new Map<string, { word: number; stale: boolean }>();
  let matches = 0,
    replaced = 0;
  return {
    sample() {
      const left = view.originX[1],
        top = view.originY[1];
      const x0 = left >> 3,
        x1 = (left + 319) >> 3;
      const y0 = top >> 3,
        y1 = (top + 223) >> 3;
      const dx = renderer.left >> 3,
        dy = renderer.top >> 3;
      for (let y = y0 - dy; y <= y1 + dy; y++) {
        for (let x = x0 - dx; x <= x1 + dx; x++) {
          const key = x + "," + y;
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
            if (seen.has(key)) continue;
            seen.add(key);
            const before = predictions.get(key);
            if (before) {
              assert.equal(renderer.mapPlaneEntry(1, x, y), before.word, "new duct cell " + key);
              matches++;
              if (before.stale) replaced++;
            }
          } else {
            const word = view.tile(1, x, y);
            assert.equal(word, 1, "outside duct " + key);
            if (!seen.has(key) && !predictions.has(key) && !view.cover(x, y))
              predictions.set(key, { word, stale: renderer.mapPlaneEntry(1, x, y) !== word });
          }
        }
      }
    },
    result() {
      assert.ok(matches > 0, "no margin reached the console");
      assert.ok(replaced > 0, "no stale slot would have differed");
      return matches + " new cells, " + replaced + " stale slots";
    },
  };
}

export const checkpoints: Record<number, [string, number]> = {
  1: ["01-start", 0],
  2: ["06-level-2-start", 0],
  3: ["08-level-3-ambush", 347],
  5: ["10-level-5-duct", 1116],
  6: ["11-level-6-duct", 4536],
  7: ["12-level-7-duct", 1243],
  13: ["09-level-13-duct", 2460],
  15: ["13-level-15-duct", 3490],
  17: ["14-level-17-duct", 2628],
};

// The saved position can fall part way through a held direction.
function remaining(level: number, skip: number) {
  const parts = routes[level].split(" ");
  while (skip > 0) {
    const [duration, buttons] = parts[0].split(":");
    if (skip < Number(duration)) {
      parts[0] = [Number(duration) - skip, buttons].join(":");
      break;
    }
    skip -= Number(duration);
    parts.shift();
  }
  return parts.join(" ");
}

export function verify(m: Genesis, level: number, skip = 0, output?: string) {
  const { ram: r, vdp } = m;
  const view = wideView(m);
  view.viewWidth = 640;
  view.viewHeight = 360;
  const finish = level === 3 ? track(m, 20, 27, 16) : level === 13 ? track(m, 30, 66, 19) : null;
  let frames = 0,
    inside = 0,
    black = 0,
    min = Infinity,
    max = -Infinity;
  // The saved alien approach in level 13 begins inside the duct.
  // The full route must still enter it from the walkway.
  const restoredInside = level === 13 && skip === checkpoints[13][1];
  let previous = restoredInside ? 32 : 0;
  const changes: number[] = [];
  let saved: Uint8Array | undefined;
  let old: Uint8Array | undefined;
  const duct = ductCheck(m, view);
  const buttons = remaining(level, skip);
  const start = layout(r)!;
  assert.equal(start.layer, previous);
  if (start.layer) {
    const base = (vdp.reg[4] & 7) << 13;
    old = vdp.vram.slice(base, base + 4096);
  }
  // Display enable and the palette can change between runFrame calls
  // and line zero. Check the renderer at the instant it draws.
  const draw = vdp.onLine!;
  vdp.onLine = (y) => {
    draw(y);
    if (y !== 0 || !(vdp.reg[1] & 64) || !vdp.cram.some(Boolean)) return;
    const l = layout(r)!;
    assert.ok(wideRenderer(m)!.mapDrawn, "wide " + level + " frame " + frames);
    assert.equal(differences(m, l, 0), 0);
    if (l.layer) duct.sample();
    else assert.equal(differences(m, l, 1), 0);
  };
  press(m, buttons, () => {
    const live = layout(r);
    const l = live ?? { ...start, layer: w(r, 0x898) };
    if (!live) assert.ok(!vdp.cram.some(Boolean));
    assert.equal(l.level, level);
    finish?.sample();
    view.beforeFrame();
    const requested = w(r, 0x896);
    if (l.layer !== previous) {
      changes.push(l.layer);
      previous = l.layer;
    }
    const a = differences(m, l, 0),
      b = differences(m, l, 1);
    if (a || b) {
      assert.ok(!vdp.cram.some(Boolean) && !view.ready(), level + " frame " + frames + " mismatch " + a + "/" + b);
      black++;
    } else {
      assert.equal(view.ready(), !!live);
    }
    const base = (vdp.reg[4] & 7) << 13;
    if (live && !l.layer && requested) old = vdp.vram.slice(base, base + 4096);
    if (live && l.layer && requested && vdp.cram.some(Boolean)) {
      assert.ok(old);
      const { x } = origin(m, 0);
      min = Math.min(min, x);
      max = Math.max(max, x);
      inside++;
      let retained = 0;
      for (let j = 0; j < 2048; j++) {
        const word = w(vdp.vram, base + j * 2);
        // Translating by the ring's width and height must never repeat the room.
        const column = j % 64,
          row = Math.floor(j / 64);
        assert.equal(view.tile(1, column - 64, row + 32), 1);
        if (word !== 1 && word !== 0x8001 && word === w(old, j * 2)) retained++;
      }
      assert.ok(retained > 0);
    }
    if (output && level !== 1 && frames === checkpoints[level][1] && !existsSync(join(output, checkpoints[level][0] + ".state")))
      saved = encodeState(m.snapshot());
    m.runFrame();
    frames++;
  });
  assert.deepEqual(changes, restoredInside ? [0] : [32, 0]);
  assert.ok(max - min >= 16);
  assert.equal(w(r, 0x89a), 0);
  assert.ok(vdp.cram.some(Boolean));
  console.log(level, frames, "frames", inside, "in duct", max - min, "px", black, "black redraws", duct.result(), finish?.result() ?? "");
  if (saved && output) writeFileSync(join(output, checkpoints[level][0] + ".state"), saved, { flag: "wx" });
}

if (import.meta.main) {
  const rom = cartridge();
  if (!rom) throw new Error("Set ALIEN3_ROM to the verified revision 01 file");
  const driver = new Genesis(rom, { sound: true });
  starts(driver, (level) => {
    if (!routes[level]) return;
    const m = new Genesis(rom, { sound: true, render: drawWide });
    m.restore(driver.snapshot());
    verify(m, level, 0, process.env.ALIEN3_STATES);
  });
}
