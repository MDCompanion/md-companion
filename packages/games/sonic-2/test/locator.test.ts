import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { tweakRows } from "../../../player/tweaks.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { appendFarRings, LIST } from "../rings.ts";
import { nearby } from "../status.ts";
import { wideView, CAMERA_X, CAMERA_Y } from "../wideview.ts";

test("Find player is optional, hidden outside play and Map is on N", () => {
  const view = wideView(new Genesis(new Uint8Array(0x100000)));
  assert.equal(view.aidOn, false);
  assert.deepEqual(
    tweakRows([], view.aid).map((t) => t.label),
    ["Find player"],
  );
  view.aidOn = true;
  assert.deepEqual(view.pointer(), []);
  assert.deepEqual(pagePanels.quick, { label: "Map", panel: "map", key: "n" });
});

test("The console rectangle stays near the player across a vertical wrap", () => {
  const ram = new Uint8Array(65536);
  ram[CAMERA_X] = 1;
  ram[CAMERA_Y] = 7;
  ram[CAMERA_Y + 1] = 240;
  const { u, v, frame } = nearby(ram, 384, 96);
  assert.equal(u - frame.u, 8);
  assert.equal(v - frame.v, 7);
});

test("Distant rings leave room for a ring touching the right margin", () => {
  // Invent one square of art and two placements. Only one extra slot is available.
  const rom = new Uint8Array(0x100000),
    ram = new Uint8Array(65536),
    vram = new Uint8Array(65536);
  rom[0x1736a + 1] = 16;
  vram[(0x26bc & 0x7ff) * 32] = 1;
  const words = new DataView(ram.buffer);
  words.setUint16(LIST + 8, 480);
  words.setUint16(LIST + 14, 479);
  const model = { ram, rom, vdp: { vram } } as Genesis;
  const dest = new Int16Array(4);
  assert.equal(appendFarRings(model, dest, 0, 640, 360), 1);
  assert.equal(dest[0], 479);
  assert.equal(appendFarRings(model, dest, 0, 400, 224), 0);
});
