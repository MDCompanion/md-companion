// The checks played by buttons from power-on, for one build of the game: the opening, both Tweaks,
// both menus and the wide view. One test file a build (played-<version>.test.ts), so that they run
// side by side. No game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonMask } from "../../../machine/src/genesis.ts";
import type { Genesis, MachineState } from "../../../machine/src/genesis.ts";
import { patchFits } from "../../../machine/src/patch.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import { beyondOasis } from "../../catalogue/games.ts";
import { u16 } from "../../shared/bytes.ts";
import { BUILDS, buildOf } from "../builds.ts";
import { openCompanion } from "../companion.ts";
import { statusLines } from "../companion/pagepanels.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { BEACH, OPENING, OPENING_WITH_CODE, areaList, frames, stepsFor } from "../opening.ts";
import { HP, MISC, SP, WEAPON_CHOSEN, inPlay, itemNames, readRoom } from "../panels.ts";
import { machineFor, play } from "../tools/positions.ts";
import { farPieces, wideView } from "../wideview.ts";
import { romOf } from "./builds.ts";
import { liveMenus } from "./livemenus.ts";

const word = u16;

function run(m: Genesis, frames: number, buttons: string): void {
  for (let f = 0; f < frames; f++) {
    m.setButtons(0, buttons ? buttonMask(buttons) : 0);
    m.runFrame();
  }
}

export function played(version: string): void {
  const build = BUILDS.find((b) => b.version === version)!;
  const rom = romOf(build);
  const lines = build.lines;
  let beach: MachineState | undefined;
  /** On the first beach with everything the title code gives. */
  const withCode = (): MachineState => {
    if (!beach) {
      const m = machineFor(rom!);
      play(m, stepsFor(OPENING_WITH_CODE, build));
      beach = m.snapshot();
    }
    return beach;
  };

  test(`${build.version}: the opening route by buttons reaches Ali walking on the first beach`, {
    skip: rom ? false : "this version is not here",
    timeout: 240000,
  }, () => {
    assert.equal(buildOf(rom), build);
    assert.equal(beyondOasis.identify(rom!).sha1, build.sha1);
    const names = itemNames(rom);
    assert.equal(names.length, 64, "the item names table is where the build keeps it");
    const m = machineFor(rom!);
    play(m, stepsFor(OPENING, build));
    assert.ok(frames(OPENING) < 9000);
    assert.ok(inPlay(m.ram), "in play");
    assert.equal(m.renderer!.pictureHeight, build.lines);
    const views = openCompanion({ rom, kept: {}, keep() {} }).observe(m.ram);
    const room = views.room!;
    assert.equal(room.room, BEACH.room);
    assert.deepEqual(room.ali, { x: BEACH.x / 8, y: BEACH.y / 8 });
    assert.equal(room.view!.height * 8, build.lines);
    const s = views.status!;
    assert.deepEqual([s.hp, s.hpMax], [200, 200]);
    assert.equal(s.weapons.length, 1, "the first weapon only");
    assert.equal(s.weapons[0].name, names[1]);
    assert.match(names[1], /^[A-Z]+$/);
    assert.equal(s.weapons[0].count, null, "unlimited");
    assert.equal(s.spirit, null);
    assert.equal(views.inventory?.weapons[0].equipped, true);
    assert.match(statusLines(s).goal, /^Next: Head north/);
    // Ali walks: left moves him.
    play(m, [
      [30, "Left"],
      [10, ""],
    ]);
    assert.ok(readRoom(m.ram)!.ali.x < BEACH.x / 8);
  });

  test(`${build.version}, in play: hits take no health, a spirit out uses no spirit points; the plain game loses both`, {
    skip: rom ? false : "this version is not here",
  }, () => {
    const [noDamage, spiritStays] = HOUSE_RULES.map((rule) => rule.patchFor!(rom!)!);
    for (const patch of [noDamage, spiritStays]) {
      assert.ok(patchFits(rom!, patch));
      const changed = rom!.slice();
      for (const e of patch.edits) changed.set(e.put, e.at);
      const sum = (r: Uint8Array) => {
        let n = 0;
        for (let at = 0x200; at < 0x300000; at += 2) n = (n + word(r, at)) & 0xffff;
        return n;
      };
      assert.equal(sum(rom!), word(rom!, 0x18e), "the game's own sum");
      assert.equal(sum(changed), word(rom!, 0x18e), `${patch.id} keeps it`);
    }
    const beach = withCode();
    const first = machineFor(rom!);
    first.restore(beach);
    play(first, stepsFor(areaList(0x001b, 2, 1), build));
    const shrine = first.snapshot();

    // A spirit: walk left, the armlet's shot at the sea, then stand for ten seconds.
    const spirit = (patched: boolean) => {
      const m = machineFor(rom!);
      m.restore(beach);
      if (patched) assert.equal(m.applyPatch(spiritStays), "done");
      for (let tries = 0; tries < 6 && word(m.ram, 0x1aa4) !== 0x18; tries++) {
        run(m, 40, "Left");
        run(m, 10, "A");
        run(m, 150, "");
      }
      assert.equal(word(m.ram, 0x1aa4), 0x18, "the water spirit is out");
      const before = word(m.ram, SP);
      run(m, 600, "");
      return before - word(m.ram, SP);
    };
    assert.ok(spirit(false) >= 5, "the plain game uses spirit points while a spirit is out");
    assert.equal(spirit(true), 0, "none used with the Tweak");

    // Hits: the same walk among the snakes.
    const hits = (patched: boolean) => {
      const m = machineFor(rom!);
      m.restore(shrine);
      if (patched) assert.equal(m.applyPatch(noDamage), "done");
      const before = word(m.ram, HP);
      for (const way of ["Down", "Left", "Down", "Right", "Up", "Down", "Left", "Down", "Right", "Up"]) run(m, 60, way);
      return before - word(m.ram, HP);
    };
    assert.ok(hits(false) >= 16, "the plain game loses health among the snakes");
    assert.equal(hits(true), 0, "none lost with the Tweak");
  });

  test(`${build.version}: the panel follows both menus from both ways in, and a food's forecast comes true`, {
    skip: rom ? false : "this version is not here",
  }, () => {
    const back = build.confirm === "A" ? "B" : "A";
    const { m, view, tap, step, menuEvents } = liveMenus(rom!, withCode());
    tap("Y");
    assert.equal(view().inventory?.menu, "weapons");
    tap("Right");
    assert.equal(view().inventory?.selected, 1);
    tap(build.confirm);
    assert.equal(m.ram[WEAPON_CHOSEN], 1);
    assert.equal(view().inventory?.menu, null);
    step(60);
    tap("Start");
    assert.equal(view().inventory?.menu, null);
    tap(build.confirm);
    assert.equal(view().inventory?.menu, "weapons");
    tap(back);
    assert.equal(view().inventory?.menu, null);
    tap("Down");
    tap(build.confirm);
    assert.equal(view().inventory?.menu, "items");
    tap(back);
    tap("Start");
    step(60);
    menuEvents.length = 0;
    // Checking may write: health low, so that the food has something to restore.
    m.ram.set([0, 20], HP);
    tap("Z");
    tap("Down");
    const { items, selected } = view().inventory!;
    assert.equal(selected, 4);
    const food = items.find((i) => i.slot === selected)!;
    assert.equal(food.id, 0x1e);
    assert.equal(view().inventory!.confirm, build.confirm);
    assert.ok(food.recovery[0].gain > 0);
    // Health comes back by itself while it is low, so it is read as soon as the food changes it.
    step(3, build.confirm);
    for (let i = 0; i < 30 && word(m.ram, HP) === 20; i++) step(1);
    assert.equal(m.ram[MISC + selected! * 2], 0);
    assert.equal(u16(m.ram, HP), food.recovery[0].after);
    step(18);
    assert.deepEqual(menuEvents, ["items", ""]);
  });

  test(`${build.version}, from power-on by buttons: wider on the beach and among enemies, the console's middle, the bars at the edges, the same work RAM, true ground and every dropped piece`, {
    skip: rom ? false : "this version is not here",
  }, () => {
    const first = machineFor(rom!);
    first.restore(withCode());
    assert.equal(word(first.ram, 0x0e40), 0x001b, "the first beach");
    const walks: [string, string[]][] = [
      ["the beach", ["Left", "Down", "Right", "Right", "Up", "Left"]],
      ["a room of enemies", ["Right", "Down", "Down", "Left", "Up", "B", "Right", "Up"]],
    ];
    for (const [place, plan] of walks) {
      if (place !== "the beach") {
        play(first, stepsFor(areaList(0x001b, 2, 1), build));
        assert.equal(word(first.ram, 0x0e40), 0x0201, "the fire shrine's room");
      }
      const state = first.snapshot();
      const plain = machineFor(rom!);
      const wide = machineFor(rom!);
      plain.restore(state);
      wide.restore(state);
      const rules = wideView(wide);
      rules.viewWidth = 480;
      rules.viewHeight = 270;
      // The game's list as it is when its own build ends, against the second machine's (an address the module does not watch).
      let lists = 0;
      let listsEqual = 0;
      const pieces = new Int16Array(80 * 4);
      wide.onExec(build.sprites + 0x128, (m) => {
        lists++;
        if (farPieces(rules.scratch!.ram, m.ram, pieces, build) >= 0) listsEqual++;
      });
      const drawnAs = new Map<number, number>();
      let on = 0;
      let barFrames = 0;
      let barPixels = 0;
      let barWrong = 0;
      let barStillInMiddle = 0;
      const inBars = new Uint8Array(320 * lines);
      let middleDiffers = 0;
      let far = 0;
      let ground = 0;
      let groundWrong = 0;
      const frames = 150 * plan.length;
      for (let f = 0; f < frames; f++) {
        rules.beforeFrame();
        const mask = buttonMask(plan[Math.floor(f / 150)]);
        plain.setButtons(0, mask);
        wide.setButtons(0, mask);
        const tilesBefore = wide.vdp.vram.slice();
        plain.runFrame();
        wide.runFrame();
        const r = wideRenderer(wide)!;
        const p = wideRenderer(plain)!;
        if (f % 50 === 0)
          assert.ok(
            plain.ram.every((v, a) => v === wide.ram[a]),
            `${place}: work RAM differs at frame ${f}`,
          );
        if (r.outWidth === 320 || !r.mapDrawn) continue;
        on++;
        assert.deepEqual([r.outWidth, r.outHeight], [480, 270]);
        if (rules.extraCount > 0) far++;
        // The bars: every pixel of each moved piece is what the console drew at the piece's own place, and
        // the piece is no longer in the middle (there the console's picture would match on all of it).
        inBars.fill(0);
        if (rules.barCount > 0) barFrames++;
        for (let n = rules.barFirst; n < rules.barFirst + rules.barCount; n++) {
          const [x, y, size, attr] = rules.spriteEntry.subarray(n * 4, n * 4 + 4);
          const ownX = x < 160 ? x + r.left : x - r.left; // the console's place for the piece
          const ownY = y + r.top;
          const high = (size & 3) + 1;
          let seen = 0;
          let kept = 0;
          for (let row = 0; row < high * 8; row++) {
            for (let col = 0; col < (((size >> 2) & 3) + 1) * 8; col++) {
              const cx = ownX + col;
              const cy = ownY + row;
              if (cx < 0 || cx >= 320 || cy < 0 || cy >= lines) continue;
              inBars[cy * 320 + cx] = 1;
              const at = ((((attr & 0x7ff) + (col >> 3) * high + (row >> 3)) & 0x7ff) << 5) + ((row & 7) << 2) + ((col & 7) >> 1);
              const shift = col & 1 ? 0 : 4;
              // A pixel the piece shows (and showed before this frame: the game redraws the bars' tiles between frames).
              if (((wide.vdp.vram[at] >> shift) & 15) === 0 || ((tilesBefore[at] >> shift) & 15) === 0) continue;
              seen++;
              barPixels++;
              const console = p.pixels[cy * 320 + cx];
              if (r.pixels[(y + row + r.top) * r.outWidth + r.left + x + col] !== console) barWrong++;
              if (r.pixels[(cy + r.top) * r.outWidth + r.left + cx] === console) kept++;
            }
          }
          if (seen > 20 && kept === seen) barStillInMiddle++;
        }
        let differs = false;
        for (let y = 0; y < lines && !differs; y += 3) {
          for (let x = 0; x < 320; x++) {
            if (inBars[y * 320 + x] === 0 && r.pixels[(y + r.top) * r.outWidth + r.left + x] !== p.pixels[y * 320 + x]) differs = true;
          }
        }
        if (differs) middleDiffers++;
        if (f % 4 !== 0) continue;
        // Ground: what the margins were given for a cell, against the game's own plane once the cell is inside the picture.
        const cx0 = (rules.originX[0] + 7) >> 3;
        const cy0 = (rules.originY[0] + 7) >> 3;
        for (let cy = cy0 - 4; cy < cy0 + lines / 8 + 3; cy++) {
          for (let cx = cx0 - 11; cx < cx0 + 50; cx++) {
            if (rules.cover(cx, cy)) continue;
            const key = cy * 1024 + cx;
            const inside = cx >= cx0 && cx < cx0 + 39 && cy >= cy0 && cy < cy0 + lines / 8 - 1;
            if (!inside) {
              if (!drawnAs.has(key)) drawnAs.set(key, rules.tile(0, cx, cy));
            } else if (drawnAs.has(key)) {
              ground++;
              // The game rewrites cells of the room's table as things in the room change (and the plane with
              // them): a cell is wrong only when the plane shows something the table never said.
              const plane = r.mapPlaneEntry(0, cx, cy);
              if (plane !== drawnAs.get(key) && plane !== rules.tile(0, cx, cy)) groundWrong++;
              drawnAs.delete(key);
            }
          }
        }
      }
      assert.ok(on > frames * 0.9, `${place}: the wide view was on for ${on} of ${frames} frames`);
      // The bigger picture lifts the console's sprites-per-line limit, so a crowded line may differ for a few frames.
      assert.ok(middleDiffers <= frames * 0.02, `${place}: the middle differed on ${middleDiffers} frames`);
      assert.ok(barFrames > on * 0.95, `${place}: the bars were at the edges on ${barFrames} of ${on} wide frames`);
      assert.ok(barPixels > 100000, `${place}: ${barPixels} bar pixels looked at`);
      assert.equal(barWrong, 0, `${place}: bar pixels at the edge that the console drew otherwise`);
      assert.equal(barStillInMiddle, 0, `${place}: bar pieces still drawn in the middle`);
      assert.ok(lists > frames * 0.4, `${place}: ${lists} sprite lists built`);
      assert.equal(listsEqual, lists, `${place}: the second machine's list is the game's plus pieces its tests drop`);
      assert.ok(ground > 300, `${place}: ${ground} margin cells later seen on the console's picture`);
      assert.equal(groundWrong, 0, `${place}: margin cells that the game's plane showed otherwise`);
      if (place !== "the beach") assert.ok(far > 100, `${place}: dropped pieces drawn in ${far} frames`);
    }
  });
}
