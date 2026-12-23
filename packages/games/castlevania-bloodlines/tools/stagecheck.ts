// From the repository root, run this file with Node. Default is the route
// with original rules. --display checks the same inputs with Health and Lives.
// --later follows the longer routes from power-on without Tweaks.
// --later --display <states directory> starts at the saved positions with Health and Lives.
// --encounters --display <states directory> checks the late bosses and John's paths.
// Add --save to write missing checkpoints. Existing files are always verified.
// A final number selects a single stage.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { encounters, encounterButtons, type Encounter } from "../bot/encounters.ts";
import { later, laterButtons } from "../bot/later.ts";
import { findGames } from "../../library.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { game } from "../module.ts";
import { buttons, opening } from "../opening.ts";
import { stageWalk } from "../bot/stages.ts";
import { pagePanels, rows } from "../companion/pagepanels.ts";
import { enemyMeter, status } from "../status.ts";
import { cameraRange, planeAX, playCamera, wideView } from "../wideview.ts";
import { farPixels } from "./farpixels.ts";

const found = findGames().find((g) => g.known.game.id === game.id);
if (!found) throw Error("US cartridge required");
const rom = new Uint8Array(readFileSync(found.path));
const display = process.argv.includes("--display");

const follow = process.argv.includes("--encounters");
const extended = follow || process.argv.includes("--later");
const states = extended && display ? process.argv[process.argv.indexOf("--display") + 1] : undefined;
if ((follow || (extended && display)) && (!states || states.startsWith("--"))) throw Error("Pass the states directory after --display");

function position(directory: string, file: string) {
  return decodeState(readFileSync(join(directory, file))) as MachineState;
}

function check(stage: number, encounter?: Encounter) {
  const m = new Genesis(rom, { render: drawWide });
  const route = later[stage];
  if (encounter?.start && states) m.restore(position(states, encounter.start + ".state"));
  else if (states && !encounter) {
    m.restore(position(states, route.start));
    assert.equal(m.frame, route.frame, route.start);
    assert.equal(status(m.ram).area, route.area);
  }
  const rules = wideView(m);
  rules.viewWidth = 480;
  const panel = pagePanels.open!({ rom, kept: {}, keep() {} });
  const watch = game.watch!(m, {
    push(kind, fields) {
      panel.event!({ frame: m.frame, kind, fields, data: new Uint8Array() });
    },
  });
  function frame(mask: number) {
    rules.beforeFrame();
    m.setButtons(0, mask);
    m.runFrame();
    watch.afterFrame();
  }
  const intro = opening(stage, encounter ? false : undefined);
  // The first walk starts on frame 3164. Password stages use the full opening.
  if (stage === 1) intro[intro.length - 1][0] -= 98;
  if (!states || (encounter && !encounter.start)) for (const key of buttons(intro)) frame(key);
  if (display)
    for (const id of ["health", "lives"]) assert.equal(m.applyPatch(game.houseRules!.find((rule) => rule.id === id)!.patch), "done");
  else assert.deepEqual(m.patchIds(), []);
  function* walk() {
    if (encounter) {
      yield* encounterButtons(m, encounter);
      return;
    }
    if (!extended) {
      yield* stageWalk(stage);
      return;
    }
    if (!states) {
      // Keep the original approach and stop on a loss even before the checkpoint.
      for (const key of stageWalk(stage)) {
        if (m.frame === route.frame) break;
        yield key;
      }
      assert.equal(m.frame, route.frame);
    }
    yield* laterButtons(route.inputs);
  }
  const roomKey = (area: number, id: number, enemy: number) => area + "/$" + id.toString(16) + (enemy ? " enemy" : "");
  const rooms = new Map<
    string,
    { wide: number; narrow: number; left: number; right: number; fixed: number; columns: number; split: number }
  >();
  const checkpoints = encounter?.checkpoints.slice() ?? [];
  const bosses = states && !encounter ? route.bosses.map((file) => ({ file, saved: position(states, file) })) : [];
  const areas = new Map<number, { wide: number; console: number; left: number; right: number; meter: number[] }>();

  // The knight's hall has a different origin from its left clamp. Check that
  // the foreground at the far edge is what arrives on the console later.
  const ahead = new Map<number, number[]>();
  let columns = 0;
  for (const key of walk()) {
    frame(key);

    const s = panel.observe(m.ram);
    // Compare at the exact frame, before continuing to attack. The watcher
    // and wider renderer must leave both memories as they were in the headless run.
    if (bosses.length && m.frame === bosses[0].saved.frame) {
      const { file, saved } = bosses.shift()!;
      assert.ok(s.on && s.enemy === 20);
      assert.ok(Buffer.from(m.ram).equals(saved.ram), file);
      assert.ok(Buffer.from(m.vdp.vram).equals(saved.vdp.vram), file);
      console.log("Health + Lives", file, m.frame, "RAM and VRAM match");
    }
    if (states && encounter && checkpoints[0]?.[1] === m.frame) {
      const [name, , area, room, enemy] = checkpoints.shift()!;
      assert.ok(s.on);
      assert.equal(s.character, encounter.start ? "Eric Lecarde" : "John Morris");
      assert.deepEqual([s.stage, s.area, m.ram[0x9123], s.enemy], [stage, area, room, enemy], "checkpoint " + m.frame);
      if (name) {
        const file = name + ".state";
        const path = join(states, file);
        if (process.argv.includes("--save") && !existsSync(path)) writeFileSync(path, encodeState(m.snapshot()), { flag: "wx" });
        const saved = position(states, file);
        assert.equal(saved.frame, m.frame);
        assert.ok(Buffer.from(m.ram).equals(saved.ram), file);
        assert.ok(Buffer.from(m.vdp.vram).equals(saved.vdp.vram), file);
        console.log("Health + Lives", file, m.frame, "RAM and VRAM match");
      }
    }
    if (!s.on) continue;
    assert.equal(s.stage, stage);
    let a = areas.get(s.area);
    if (!a) {
      a = { wide: 0, console: 0, left: 0, right: 0, meter: [] };
      areas.set(s.area, a);
    }
    assert.equal(s.enemy, enemyMeter(m.vdp.vram));
    if (a.meter.at(-1) !== s.enemy) {
      assert.deepEqual(rows(s)[2], ["Enemy", s.enemy + " / 20", s.enemy]);
      a.meter.push(s.enemy);
    }
    if (!display && s.health === 0) {
      console.log("Stopped at loss", stage, s.area, m.frame);
      break;
    }
    const rt = m.renderer!;
    if (stage === 6 && (!extended || s.area <= 2)) assert.equal(rt.outWidth, 320);
    const room = roomKey(s.area, m.ram[0x9123], s.enemy);
    let sample = rooms.get(room);
    if (!sample) {
      sample = { wide: 0, narrow: 0, left: 0, right: 0, fixed: 0, columns: 0, split: 0 };
      rooms.set(room, sample);
    }
    if (rt.outWidth === 480) {
      a.wide++;
      sample.wide++;
      if (stage === 1 && s.area === 11 && display && playCamera(m) >= 0) {
        const edge = (playCamera(m) + 319) >> 3;
        const column = (x: number) => Array.from({ length: 24 }, (_, y) => rules.tile(0, x, y + 36));
        const seen = ahead.get(edge);
        if (seen) {
          assert.deepEqual(column(edge), seen, "knight hall column " + edge);
          ahead.delete(edge);
          columns++;
        }
        if ((edge + 10) * 8 < 816 + 320 && !ahead.has(edge + 10)) ahead.set(edge + 10, column(edge + 10));
      }
      const far = farPixels(m, rules);
      a.left += far.left;
      a.right += far.right;
      sample.left += far.left;
      sample.right += far.right;
    } else {
      assert.equal(rt.outWidth, 320);
      a.console++;
      sample.narrow++;
      const [min, max] = cameraRange(m);
      if (min === max) sample.fixed++;
      if (m.vdp.reg[11] & 4) sample.columns++;
      const x = planeAX(m, 32);
      for (let line = 33; line < 224; line++) {
        if (planeAX(m, line) !== x) {
          sample.split++;
          break;
        }
      }
    }
    if (stage === 1 && s.area === 11 && s.enemy > 0 && display && s.enemy < 20) {
      assert.deepEqual(cameraRange(m).map(Math.abs), [0, 816]);
      assert.equal(playCamera(m), 816);
      assert.equal(rt.outWidth, 480);
    }
  }
  const label = display ? "Health + Lives" : "original";
  for (const [area, a] of areas)
    console.log(label, stage + "-" + area, "wide", a.wide, "console", a.console, "far pixels", a.left, a.right, "enemy", a.meter.join(","));
  if (extended && display) {
    for (const [room, a] of rooms) {
      const counts = [a.wide, a.narrow, a.left, a.right, a.fixed, a.columns, a.split];
      console.log(label, stage + "-" + room, "wide/console/left/right/fixed/columns/split", counts.join("/"));
    }
  }
  if (encounter) {
    assert.equal(checkpoints.length, 0, "Missing checkpoint");
    // The approach can have far sprites even if the fight itself stays at 320.
    for (const [area, id, view] of encounter.enemyViews) {
      const key = roomKey(area, id, 1);
      const sample = rooms.get(key);
      assert.ok(sample, key);
      if (view === "fixed") {
        assert.equal(sample.wide, 0, key);
        assert.equal(sample.fixed, sample.narrow, key);
      } else {
        assert.ok(sample.wide > 0, key);
        if (view !== "right") assert.ok(sample.left > 0, key + " left");
        if (view !== "left") assert.ok(sample.right > 0, key + " right");
      }
    }
    return;
  }
  if (extended) {
    if (display) {
      assert.equal(bosses.length, 0, "Did not reach all saved encounters");
      assert.deepEqual(
        [...areas].filter(([, a]) => a.wide).map(([area]) => area),
        route.wide,
      );
      for (const area of route.wide) {
        const a = areas.get(area)!;
        // No fully off-screen pieces counted in the inverted hall on this walk.
        if (stage !== 6 || area !== 3) assert.ok(a.left + a.right > 0, "No far pixels in " + stage + "-" + area);
      }
      assert.equal(status(m.ram).area, route.end);
      for (const [area, expected] of route.meters) {
        const meter = areas.get(area)!.meter;
        assert.ok(meter.includes(20) && meter.at(-1) === expected);
      }
    }
    console.log(label, "end", stage, m.frame, status(m.ram).area, status(m.ram).health);
    return;
  }
  if (!display) return;
  assert.equal(areas.size, [0, 11, 1, 2, 2, 1, 2][stage]);
  if (stage === 1) {
    console.log("Knight hall foreground columns checked", columns);
    assert.ok(columns > 0);
    for (const area of [5, 11]) {
      const a = areas.get(area)!;
      assert.ok(a.wide > 0 && a.meter.includes(20) && a.meter.some((n) => n > 0 && n < 20));
    }
    assert.equal(areas.get(5)!.meter.at(-1), 0);
  }
}
const only = Number(process.argv.at(-1));
if (follow) {
  for (const route of encounters) if (!only || only === route.stage) check(route.stage, route);
} else for (let stage = extended ? 2 : 1; stage <= 6; stage++) if (!only || only === stage) check(stage);
