import assert from "node:assert/strict";
import test from "node:test";
import { bearing, nearScale, swimAdvice } from "../companion/swimmap.ts";
import { facingDegrees } from "../map.ts";
import { AIR_FULL, HEALTH_FULL, AIR, HEALTH, statusOf } from "../status.ts";
import { LOW } from "../../shared/eccostatuspanel.ts";
import { viewportLimits } from "../../shared/artmappanel.ts";

test("the eight directions follow the facing byte, including the wrap back to east", () => {
  assert.deepEqual([0, 32, 64, 96, 128, 160, 192, 224, 255].map(facingDegrees).map(bearing), [
    "E",
    "SE",
    "S",
    "SW",
    "W",
    "NW",
    "N",
    "NE",
    "E",
  ]);
});

test("the map distinguishes an empty air meter from the last unit, with the same quarter threshold as Status", () => {
  const snapshot = new Uint8Array(65536);
  const words = new DataView(snapshot.buffer);
  const read = (air: number, health = HEALTH_FULL) => {
    words.setUint16(AIR, air);
    words.setUint16(HEALTH, health);
    return swimAdvice(statusOf(snapshot));
  };
  assert.equal(read(0).label, "No air");
  assert.equal(read(1).label, "Low air");
  assert.equal(read(AIR_FULL * LOW - 1).label, "Low air");
  assert.equal(read(AIR_FULL * LOW).label, "Air");
  assert.match(read(AIR_FULL, HEALTH_FULL - 1).tip, /regain health/);
  assert.equal(read(AIR_FULL + 1, HEALTH_FULL + 1).label, "Air");
});

test("the local map shows the same stretch at either picture resolution and can return to the entire level", () => {
  for (const sq of [16, 32]) {
    const scale = nearScale(480, 300, sq);
    const limits = viewportLimits(8192 / sq, 4096 / sq, 480, 300, scale);
    assert.equal((480 / limits.defaultScale) * sq, 960);
    assert.equal(limits.minScale, limits.fitScale);
    assert.ok(limits.fitScale < limits.defaultScale);
  }
});
