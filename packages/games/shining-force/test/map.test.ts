import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { decodeArtMap, base64ToBytes } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { ForceView } from "../wideview.ts";
import { openCompanion } from "../companion.ts";
import { readViews } from "../panels.ts";
import { pagePanels, turnLine } from "../companion/pagepanels.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import { Driver } from "../bot/play.ts";

const path = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
const file = (name: string) => localPath("states/shining-force/" + name + ".state");
const missing = (name: string) => !path || !existsSync(file(name));
function load(name: string) {
  const m = new Genesis(cartridgeImage(readFileSync(path!)), { sound: true, battery: true, render: drawWide });
  m.restore(decodeState(readFileSync(file(name))) as MachineState);
  const view = new ForceView(m);
  view.viewWidth = 512;
  view.viewHeight = 400;
  const logic = openCompanion({ rom: m.rom, kept: {}, keep() {} });
  const watch = game.watch!(m, {
    push(kind, fields, data) {
      logic.event!({ kind, fields, frame: m.frame, data: Uint8Array.from(data ?? []) });
    },
  });
  const play = (frames: number, pad = 0) => {
    m.setButtons(0, pad);
    let shown = 0;
    for (let i = 0; i < frames; i++) {
      view.beforeFrame();
      m.runFrame();
      watch.afterFrame();
      if (wideRenderer(m)!.mapDrawn) shown++;
    }
    return shown;
  };
  const panel = () => logic.observe(m.ram, m.frame);
  const map = () => {
    const town = panel().town;
    assert.ok(town);
    const pic = decodeArtMap(base64ToBytes(town.art)!)!;
    assert.ok(pic);
    const grid = view.explored.grid(Number(town.key))!;
    assert.equal(pic.grid.length, grid.cells.length);
    for (let i = 0; i < grid.cells.length; i++) assert.equal(!!pic.grid[i], !!grid.cells[i]);
    assert.ok(grid.count > 0 && grid.count < grid.cells.length);
    return { town, count: grid.count };
  };
  return { m, view, play, panel, map, watch };
}

test("Map follows Max and restores only the ground seen at save time, even in Original", { skip: missing("start") }, () => {
  const { m, view, play, map, watch } = load("start");
  view.forceConsole = true;
  play(24);
  const first = map(),
    state = m.snapshot(),
    marks = view.stateSave();
  assert.deepEqual([first.town.x, first.town.y], [6, 9]);
  play(8, buttonMask("Right"));
  play(36);
  const moved = map();
  assert.equal(moved.town.x, 7);
  assert.ok(moved.count > first.count);
  m.restore(state);
  view.stateLoad(marks);
  watch.reset();
  play(24);
  assert.equal(map().count, first.count);
});

test("Unexplored: Hidden covers only town ground not yet seen, never a battlefield", {
  skip: missing("start") || missing("battle1"),
}, () => {
  for (const name of ["start", "battle1"]) {
    const { view, play } = load(name);
    play(30);
    view.showUnexplored = false;
    let hidden = 0;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) if (view.cover(x, y) === 2) hidden++;
    if (name === "battle1") assert.equal(hidden, 0);
    else {
      assert.ok(hidden > 0);
      // The console's own picture around Max (6, 9) is seen.
      assert.equal(view.cover(6 * 3, 9 * 3), 0);
      view.showUnexplored = true;
      assert.equal(view.cover(0, 0) === 2, false);
    }
  }
});

test("the march to the gate uses the field camera while the version still says town", { skip: missing("gate") }, (t) => {
  const { m, play, map } = load("gate");
  assert.ok(new Driver(m).walk("U1R2D3"));
  const shown = play(120);
  // Compare at the watcher's next delivery, every sixth frame.
  play((6 - (m.frame % 6)) % 6);
  const first = map();
  assert.equal(shown, 120);
  assert.equal(play(90), 90);
  const later = map();
  assert.ok(later.town.x > first.town.x && later.count > first.count);
  t.diagnostic("first 120 march frames wide " + shown + ", explored " + first.count + " to " + later.count);
});

test("the empty gate points south and shows explored terrain after the Rune Knight falls", { skip: missing("gate-clear") }, () => {
  const { play, map, panel } = load("gate-clear");
  assert.equal(play(20), 20);
  assert.match(panel().goal!, /south/);
  assert.deepEqual([map().town.x, map().town.y], [9, 11]);
});

for (const [name, slot] of [
  ["battle1", 33],
  ["battle2", 30],
  ["battle2", 26],
] as const) {
  test(name + " slot " + slot + " shows the parked foe's own sprite in the margin and preserves the centre", {
    skip: missing(name),
  }, (t) => {
    const { m, view, play } = load(name);
    if (slot === 26) view.viewWidth = 800; // Only X is parked on the opening field.
    play(60);
    const f = readViews(m.ram, null).field!;
    assert.match(f.objective!, name === "battle1" ? /Rune Knight/ : /Guardiana/);
    assert.equal(f.width, name === "battle1" ? 16 : 32);
    const state = m.snapshot();
    const r = wideRenderer(m)!;
    view.beforeFrame();
    const at = slot * 4,
      x = view.spriteEntry[at],
      y = view.spriteEntry[at + 1];
    assert.equal(view.spriteSet[slot], 1);
    const unit = f.units[slot - 22];
    assert.deepEqual([x, y], [(unit.x - m.ram[0x9c48]) * 24 - 4, (unit.y - m.ram[0x9c49]) * 24 - 16]);
    assert.equal(view.spriteEntry[at + 3] & 65535, u16(m.vdp.vram, ((m.vdp.reg[5] & 127) << 9) + slot * 8 + 4));
    m.runFrame();
    assert.ok(r.mapDrawn);
    const drawn = r.pixels.slice();
    m.restore(state);
    view.beforeFrame();
    view.spriteSet[slot] = 0;
    m.runFrame();
    let changed = 0;
    for (let j = 0; j < r.outHeight; j++)
      for (let i = 0; i < r.outWidth; i++) {
        const p = j * r.outWidth + i;
        if (drawn[p] === r.pixels[p]) continue;
        const a = i - r.left,
          b = j - r.top;
        assert.ok(a < 0 || a >= 256 || b < 0 || b >= 224);
        if (a >= x && a < x + 24 && b >= y && b < y + 24) changed++;
      }
    assert.ok(changed > 0);
    t.diagnostic("foe at " + x + "," + y + " changed " + changed + " pixels");
  });
}

test("Battle 2 on the north road stays wide and gives the objective with the grid", { skip: missing("battle2-north") }, () => {
  {
    // Max acts at entry 11 of the round's order; in play the foe in slot 7 moved next, then a new round.
    const { m } = load("battle2-north");
    const f = readViews(m.ram, null).field!;
    assert.deepEqual(f.turns, [0, 7]);
    assert.equal(turnLine(f, readViews(m.ram, null)), "Now Max, then Foe 6");
  }
  const { play, panel } = load("battle2-north");
  assert.equal(play(32), 32);
  const v = panel();
  assert.equal(v.field?.units.filter((u) => u.enemy).length, 10);
  assert.match(v.field!.objective!, /Guardiana/);
  assert.equal(v.town, undefined);
});

test("the return after a defeat uses a town map despite the old battle version", { skip: missing("road-defeat") }, () => {
  const { play, map, panel, view } = load("road-defeat");
  assert.equal(play(36), 36);
  assert.equal(view.scene, "town");
  assert.equal(panel().field, null);
  assert.deepEqual([map().town.x, map().town.y], [11, 8]);
});

test("the Map tab draws the explored area, zooms and switches to the battle grid", { skip: missing("start") || missing("battle2") }, () => {
  installDom();
  // The stand-in page normally takes ImageData(bytes, width, height).
  // The shared map canvas asks for a blank band by its dimensions.
  Object.assign(globalThis, {
    ImageData: class {
      data: Uint8ClampedArray;
      constructor(w: number, h: number) {
        this.data = new Uint8ClampedArray(w * h * 4);
      }
    },
  });
  const root = new El("div");
  const tab = pagePanels.panels.find((p) => p.id === "map")!;
  const draw = (name: string) => {
    const { panel, play } = load(name);
    play(30);
    tab.draw(root as unknown as HTMLElement, { ...panel(), gameStyle: null }, { width: 640, height: 400, mm: 4 });
    return root.querySelector("canvas")!;
  };
  const canvas = draw("start");
  assert.equal(canvas.width, 640);
  const initial = Number(canvas.dataset.scale);
  assert.ok(initial > 0);
  canvas.dispatchEvent({ type: "wheel", clientX: 320, clientY: 200, deltaY: -1, preventDefault() {} } as never);
  assert.ok(Number(canvas.dataset.scale) > initial);
  const field = draw("battle2");
  assert.notEqual(canvas, field);
  assert.equal(field.width, field.height);
  assert.ok(field.width > 0);
  assert.match(root.textContent, /Guardiana/);
});

test("Battle 2 keeps Fill through the opening camera pans and scrolls a parked enemy into the margin", {
  skip: missing("battle2"),
}, (t) => {
  const { m, view } = load("battle2");
  let wide = 0,
    moving = 0;
  const render = m.vdp.onLine!;
  let copied = false;
  for (let i = 0; i < 400; i++) {
    if (i === 361)
      m.vdp.onLine = (line) => {
        render(line);
        const renderer = wideRenderer(m)!;
        // The horizontal transfer runs ahead of the beam. At line 64
        // lower rows are still being copied. Check every displayed row
        // as it is used, then the whole plane as soon as the copy ends.
        if (line === 0) assert.equal(renderer.mapMismatches(view, 1), 415);
        if (line === 64) assert.equal(renderer.mapMismatches(view, 1), 283);
        const left = (view.originX[1] + ((view.scrollX[1] - u16(m.vdp.vram, ((m.vdp.reg[13] & 63) << 10) + 2)) & 511)) >> 3;
        const row = (view.originY[1] + line) >> 3;
        let mismatches = 0;
        for (let x = left; x < left + 32; x++) {
          if (renderer.mapPlaneEntry(1, x, row) !== view.tile(1, x, row)) mismatches++;
        }
        assert.equal(mismatches, 0, "visible row at line " + line);
        if (line === 160) {
          assert.equal(renderer.mapMismatches(view, 1), 0);
          copied = true;
        }
        if (line === 223) m.vdp.onLine = render;
      };
    m.setButtons(0, [110, 111, 230, 231, 350, 351].includes(i) ? buttonMask("C") : 0);
    view.beforeFrame();
    // The first enemy is parked above the picture. Its hidden Y moves
    // with the other sprites before the camera crosses the next block.
    const addr = ((m.vdp.reg[5] & 127) << 9) + 24 * 8;
    const y = u16(m.vdp.vram, addr);
    if (y > 1 && y < 24 && view.spriteEntry[24 * 4 + 1] >= -24 && view.spriteEntry[24 * 4 + 1] < 224 && view.spriteEntry[24 * 4] <= -24) {
      assert.equal(view.spriteSet[24], 1);
      moving++;
    }
    m.runFrame();
    if (wideRenderer(m)!.mapDrawn) wide++;
  }
  t.diagnostic("Battle 2 opening wide frames " + wide + ", parked unit scrolling " + moving);
  assert.equal(wide, 400);
  assert.ok(moving > 0);
  assert.ok(copied);
});
