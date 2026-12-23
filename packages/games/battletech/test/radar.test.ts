// BattleTech's live radar: blip positions relative to the mech, range filtering, offscreen
// objective direction, clockwise sweep angle and phosphor glow, and look persistence.

import { test } from "node:test";
import assert from "node:assert/strict";
import { MAP_OFF, MissionMapBook } from "../panels.ts";
import type { MissionMapView } from "../panels.ts";
import { AIRCRAFT_FRAMES, OBJECT_LIST, PLAYER_PIECES, POOL, POOL_PICKUP, SLOTS, SLOT_FRAMES } from "../objects.ts";
import { CAMERA_X, CAMERA_Y, GROUND, MAP_COLUMNS, MAP_ROWS } from "../wideview.ts";
import {
  RADAR_RANGE_BLOCKS,
  RADAR_SWEEP_MS,
  fullRadarCount,
  fullRadarScene,
  radarCenter,
  radarCount,
  radarGlow,
  radarPoint,
  radarScene,
  radarSweepAngle,
} from "../companion/radar.ts";
import { DISPLAY_SETTINGS, FULL_RADAR_KEY, LOOK_KEY, keepFullRadar, keepLook, keptFullRadar, keptLook } from "../companion/pagepanels.ts";

const W = (m: Uint8Array, at: number, v: number) => {
  m[at] = (v >> 8) & 0xff;
  m[at + 1] = v & 0xff;
};
const L = (m: Uint8Array, at: number, v: number) => {
  m[at] = (v >>> 24) & 0xff;
  m[at + 1] = (v >>> 16) & 0xff;
  m[at + 2] = (v >>> 8) & 0xff;
  m[at + 3] = v & 0xff;
};

function sampleView(overrides: Partial<MissionMapView> = {}): MissionMapView {
  return {
    on: true,
    width: MAP_COLUMNS,
    height: MAP_ROWS,
    squares: "1".repeat(MAP_COLUMNS * MAP_ROWS),
    at: { x: 50, y: 30 },
    mech: { x: 50.5, y: 30.5 },
    facing: 0,
    marks: [],
    structures: [],
    down: 0,
    fallen: [],
    ...overrides,
  };
}

test("radarCenter prefers exact mech coordinates, falls back to at, and is null when off", () => {
  assert.equal(radarCenter(MAP_OFF), null);
  assert.deepEqual(radarCenter(sampleView({ mech: { x: 42.3, y: 18.7 } })), { x: 42.3, y: 18.7 });
  assert.deepEqual(radarCenter(sampleView({ mech: undefined, at: { x: 40, y: 20 } })), { x: 40.5, y: 20.5 });
});

test("radarPoint projects cardinal directions, angles and range relative to the mech", () => {
  const c = { x: 50, y: 30 };
  const r = 240;
  // 12 blocks (half of 24-block range) in each cardinal direction -> 120 px offset.
  const north = radarPoint(50, 18, c, r);
  assert.ok(Math.abs(north.x) < 1e-6 && Math.abs(north.y + 120) < 1e-6);
  assert.ok(Math.abs(north.angle) < 1e-6);
  assert.equal(north.inRange, true);

  const east = radarPoint(62, 30, c, r);
  assert.ok(Math.abs(east.x - 120) < 1e-6 && Math.abs(east.y) < 1e-6);
  assert.ok(Math.abs(east.angle - Math.PI / 2) < 1e-6);

  const south = radarPoint(50, 42, c, r);
  assert.ok(Math.abs(south.x) < 1e-6 && Math.abs(south.y - 120) < 1e-6);
  assert.ok(Math.abs(south.angle - Math.PI) < 1e-6);

  const west = radarPoint(38, 30, c, r);
  assert.ok(Math.abs(west.x + 120) < 1e-6 && Math.abs(west.y) < 1e-6);
  assert.ok(Math.abs(west.angle - (3 * Math.PI) / 2) < 1e-6);

  const far = radarPoint(50 + RADAR_RANGE_BLOCKS + 1, 30, c, r);
  assert.equal(far.inRange, false);
});

test("radarScene filters contacts by range, drops wrecks, and points to nearest offscreen current objective", () => {
  const view = sampleView({
    mech: { x: 50, y: 30 },
    marks: [
      { x: 56, y: 30, kind: "enemy" }, // 6 blocks east -> in range
      { x: 50, y: 24, kind: "pickup" }, // 6 blocks north -> in range
      { x: 53, y: 34, kind: "wreck" }, // wreck -> excluded
      { x: 50, y: 30 + RADAR_RANGE_BLOCKS + 5, kind: "enemy" }, // out of range
      { x: 46, y: 30, kind: "aircraft" }, // 4 blocks west -> in range
    ],
    structures: [
      { x: 50, y: 36, kind: "building" }, // 6 blocks south -> in range
      { x: 54, y: 30, kind: "target", objective: 2 }, // in range, later objective
      { x: 50, y: 2, kind: "target", objective: 1, now: true }, // 28 blocks north -> offscreen current objective
      { x: 90, y: 30, kind: "target", objective: 1, now: true }, // 40 blocks east -> further offscreen current objective
    ],
  });

  const scene = radarScene(view, 240)!;
  assert.equal(scene.enemies.length, 2);
  assert.deepEqual(
    scene.enemies.map((e) => e.kind),
    ["enemy", "aircraft"],
  );
  assert.ok(Math.abs(scene.enemies[0].x - 60) < 1e-6 && Math.abs(scene.enemies[0].y) < 1e-6);
  assert.ok(Math.abs(scene.enemies[1].x + 40) < 1e-6 && Math.abs(scene.enemies[1].y) < 1e-6);
  assert.equal(scene.pickups.length, 1);
  assert.ok(Math.abs(scene.pickups[0].y + 60) < 1e-6);
  assert.equal(scene.buildings.length, 1);
  assert.equal(scene.targets.length, 1);
  // Nearest offscreen current-objective target is 28 blocks north (angle 0).
  assert.ok(scene.offscreenNow);
  assert.ok(Math.abs(scene.offscreenNow.angle) < 1e-6);
  assert.equal(scene.offscreenNow.dist, 28);
  assert.equal(radarCount(view), "2 enemies in range, 1 pick-up, 1 target");
});

test("radarSweepAngle turns clockwise over RADAR_SWEEP_MS and radarGlow decays cleanly", () => {
  assert.equal(radarSweepAngle(0), 0);
  assert.ok(Math.abs(radarSweepAngle(RADAR_SWEEP_MS / 4) - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(radarSweepAngle(RADAR_SWEEP_MS) - 0) < 1e-6);
  // Freshly swept blip is full brightness; ahead of the sweep stays readable at baseline 0.55.
  assert.equal(radarGlow(1, 1), 1);
  assert.ok(radarGlow(1, 1.3) > 0.8 && radarGlow(1, 1.3) < 1);
  assert.equal(radarGlow(1, 0.9), 0.55);
});

test("MissionMapBook reads exact mech position, enemies, aircraft and pick-ups from work RAM for the radar", () => {
  const ram = new Uint8Array(0x10000);
  ram.fill(7, GROUND, GROUND + MAP_COLUMNS * MAP_ROWS);
  // Camera at (1440, 848) -> centre (1600, 960) = block (50, 30), while player mech is at world (1632, 928) = block (51, 29).
  W(ram, CAMERA_X, 1440);
  W(ram, CAMERA_Y, 848);
  // Solid-object list: entry 0 player mech at (1632, 928), entry 1 enemy vehicle at (1792, 928) = 5 blocks east.
  L(ram, OBJECT_LIST + 4, 0xff0000 | PLAYER_PIECES);
  W(ram, OBJECT_LIST + 8, 1616);
  W(ram, OBJECT_LIST + 10, 912);
  W(ram, OBJECT_LIST + 12, 1648);
  W(ram, OBJECT_LIST + 14, 944);
  L(ram, OBJECT_LIST + 20, 0xff0000 | SLOTS);
  W(ram, OBJECT_LIST + 24, 1776);
  W(ram, OBJECT_LIST + 26, 912);
  W(ram, OBJECT_LIST + 28, 1808);
  W(ram, OBJECT_LIST + 30, 944);
  // Pick-up in pool 0 at (1632, 1088) = 5 blocks south of mech.
  L(ram, POOL, 0x001000);
  W(ram, POOL + 0x16, 1632);
  W(ram, POOL + 0x18, 1088);
  W(ram, POOL + 0x1a, POOL_PICKUP);
  L(ram, POOL + 0x1c, 0x006000);
  // Aircraft in slot 1 at (1632, 768) = 5 blocks north of mech.
  const airSlot = SLOTS + 0x140;
  L(ram, airSlot, 0x001000);
  W(ram, airSlot + 0x16, 1632);
  W(ram, airSlot + 0x18, 768);
  L(ram, airSlot + SLOT_FRAMES, AIRCRAFT_FRAMES);

  const view = new MissionMapBook().observe(ram);
  assert.deepEqual(view.mech, { x: 51, y: 29 });
  const scene = radarScene(view, 240)!;
  assert.equal(scene.enemies.length, 2);
  assert.ok(Math.abs(scene.enemies[0].x - 50) < 1e-6 && Math.abs(scene.enemies[0].y) < 1e-6);
  assert.ok(Math.abs(scene.enemies[1].x) < 1e-6 && Math.abs(scene.enemies[1].y + 50) < 1e-6);
  assert.equal(scene.pickups.length, 1);
  assert.ok(Math.abs(scene.pickups[0].x) < 1e-6 && Math.abs(scene.pickups[0].y - 50) < 1e-6);
});

test("Map/Radar look choice defaults to mission map and persists through keepLook", () => {
  assert.equal(LOOK_KEY, "sfp.battletech.map-look");
  keepLook("map");
  assert.equal(keptLook(), "map");
  keepLook("radar");
  assert.equal(keptLook(), "radar");
  keepLook("map");
  assert.equal(keptLook(), "map");
});

test("fullRadarScene shows every live mark across the whole map with no range cutoff", () => {
  assert.equal(fullRadarScene(MAP_OFF, 500, 320), null);
  const view = sampleView({
    mech: { x: 10, y: 16 },
    marks: [
      { x: 90, y: 48, kind: "enemy" }, // far outside 24-block radar circle
      { x: 50, y: 32, kind: "aircraft" },
      { x: 20, y: 8, kind: "pickup" },
      { x: 12, y: 16, kind: "wreck" }, // excluded
    ],
    structures: [
      { x: 80, y: 16, kind: "target", objective: 1, now: true },
      { x: 40, y: 60, kind: "building" },
      { x: 15, y: 15, kind: "other" }, // excluded
    ],
  });
  const scene = fullRadarScene(view, 500, 320)!;
  assert.deepEqual(scene.mech, { x: 50, y: 80 });
  assert.equal(scene.enemies.length, 2);
  assert.deepEqual(scene.enemies[0], { x: 450, y: 240, kind: "enemy" });
  assert.deepEqual(scene.enemies[1], { x: 250, y: 160, kind: "aircraft" });
  assert.equal(scene.pickups.length, 1);
  assert.deepEqual(scene.pickups[0], { x: 100, y: 40, kind: "pickup" });
  assert.equal(scene.targets.length, 1);
  assert.deepEqual(scene.targets[0], { x: 400, y: 80, kind: "target", objective: 1, now: true });
  assert.equal(scene.buildings.length, 1);
  assert.equal(fullRadarCount(view), "2 enemies, 1 pick-up, 1 target");
});

test("Whole-map radar Display option defaults to off and updates keptFullRadar", () => {
  assert.equal(FULL_RADAR_KEY, "sfp.battletech.radarFull");
  assert.equal(DISPLAY_SETTINGS.length, 1);
  const opt = DISPLAY_SETTINGS[0];
  assert.equal(opt.label, "Whole-map radar");
  assert.equal(opt.normal, "off");
  keepFullRadar(false);
  assert.equal(keptFullRadar(), false);
  opt.changed("on");
  assert.equal(keptFullRadar(), true);
  opt.changed("off");
  assert.equal(keptFullRadar(), false);
});
