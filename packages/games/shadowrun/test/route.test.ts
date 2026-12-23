// The opening route's follower (bot/follow.ts): the walk planner on a made-up area, the run
// record and the names from made-up memory, then (with a ROM in the library and the saved position
// sr_o2) steps 2 and 3 headless by buttons only, and the wide view in each district the route
// reached (local/bot/shadowrun, made by bot/run.ts). Skipped without them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { RECTS } from "../areamap.ts";
import { AREA, CAMERA_MAX_X, CAMERA_MAX_Y, CAMERA_X, ROW_BYTES, word } from "../map.ts";
import { AreaTracker } from "../panels.ts";
import { DISTRICT_PHRASES, PLACE_TABLES, districtName, placeName } from "../names.ts";
import { Follower, JOB_DELIVERY, readJob } from "../bot/follow.ts";
import { RUN as JOB } from "../runs.ts";
import { enterJumpHouse, JUMP_HOUSE_AREA, takeDelivery } from "../bot/route.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";
import { Walker, pathTo, playerAt, towards } from "../bot/walk.ts";
import { localPath } from "../../shared/localdata.ts";

const put16 = (b: Uint8Array, at: number, v: number) => {
  b[at] = (v >> 8) & 0xff;
  b[at + 1] = v & 0xff;
};
const put32 = (b: Uint8Array, at: number, v: number) => {
  put16(b, at, v >>> 16);
  put16(b, at + 2, v & 0xffff);
};

/** A made-up area 512 x 384 with a wall across the middle (a gap at the right) and a way in set into the top wall. */
function madeUp(): { rom: Uint8Array; ram: Uint8Array } {
  const rom = new Uint8Array(0x10000);
  const ram = new Uint8Array(0x10000);
  put16(ram, AREA, 7);
  put16(ram, CAMERA_MAX_X, (512 - 272) * 16);
  put16(ram, CAMERA_MAX_Y, (384 - 224) * 16);
  put16(ram, ROW_BYTES, 32);
  put32(ram, RECTS, 0x2000);
  const rects = [
    [0, 511, 0, 63, 0x7f],
    [0, 399, 192, 223, 0x7f],
    [96, 127, 32, 63, 0xc2],
  ];
  rects.forEach((r, n) => {
    r.forEach((v, k) => {
      put16(rom, 0x2000 + n * 10 + k * 2, v);
    });
  });
  put16(rom, 0x2000 + rects.length * 10, 0xffff);
  // The player character at (100, 320), heading up.
  put16(ram, 0x100, 100 * 16);
  put16(ram, 0x104, 320 * 16);
  return { rom, ram };
}

test("the walk goes round the wall through its gap and ends at the way in's middle line", () => {
  const { rom, ram } = madeUp();
  const goal = { left: 96, right: 127, top: 32, bottom: 63, kind: 0xc2 };
  const path = pathTo(rom, ram, goal);
  assert.ok(path.length >= 3, JSON.stringify(path));
  // Through the gap (x beyond 400 + margin) at the wall's height.
  assert.ok(path.some((p) => p.x > 400));
  const end = path[path.length - 1];
  assert.ok(end.y <= 63 && end.y >= 32);
  assert.ok(Math.abs(end.x - 112) <= 4, `ends at x ${end.x}`);
  assert.deepEqual(towards({ x: 10, y: 10 }, { x: 30, y: 10 }), ["Right"]);
  assert.deepEqual(towards({ x: 10, y: 10 }, { x: 11, y: 30 }), ["Down"]);
});

test("the run record and the names are read from made-up memory", () => {
  const ram = new Uint8Array(0x10000);
  put16(ram, JOB, 0xffff);
  assert.equal(readJob(ram), null);
  [0, 2, 2, 3, 10, 2, 6, 1, 0, 45].forEach((v, k) => {
    ram[JOB + k] = v;
  });
  assert.deepEqual(readJob(ram), { type: JOB_DELIVERY, fromDistrict: 2, fromPlace: 3, toDistrict: 2, toPlace: 6, pay: 45 });
  const rom = new Uint8Array(0x100000);
  const str = (at: number, s: string) => {
    for (let k = 0; k < s.length; k++) rom[at + k] = s.charCodeAt(k);
    rom[at + s.length] = 0xff;
  };
  put32(rom, DISTRICT_PHRASES + 2 * 4, 0x80000);
  str(0x80000, "in the Middle Ward.");
  put32(rom, PLACE_TABLES + 2 * 4, 0x81000);
  put32(rom, 0x81000 + 4 * 4, 0x82000);
  put32(rom, 0x81000 + 8 * 4, 0x82100);
  str(0x82000, "the Corner Bar");
  str(0x82100, "NO NAME");
  assert.equal(districtName(rom, 2), "Middle Ward");
  assert.equal(districtName(rom, 9), "");
  assert.equal(placeName(rom, 2, 4), "Corner Bar");
  assert.equal(placeName(rom, 2, 8), "");
});

const rom = shadowrunRom();
const STREET = stateFile("sr_o2.state");

test("route steps 2 and 3 by buttons: into the Jump House, and the fixer's first run is a delivery; the map names the district and the bar", {
  skip: !rom ? "no ROM found" : !STREET ? "no saved state" : false,
  timeout: 180000,
}, () => {
  assert.equal(districtName(rom!, 2), "Redmond Barrens");
  assert.equal(placeName(rom!, 2, 2), "Stoker's Coffin Motel");
  const fw = new Follower(startAt(rom!, STREET!));
  const tracker = new AreaTracker(rom!);
  let streetName = "";
  const onStreet = fw.ram.slice();
  const watch = () => {
    const v = tracker.observe(fw.ram);
    if (v.on && v.area === 2) streetName = v.name;
  };
  watch();
  // Feed the map as the page does while the follower walks (every frame here: cheap enough).
  const frame = fw.frame.bind(fw);
  fw.frame = (b?: string[]) => {
    frame(b);
    if (fw.machine.frame % 4 === 0) watch();
  };
  assert.ok(enterJumpHouse(fw), fw.log.join("\n"));
  assert.equal(fw.area(), JUMP_HOUSE_AREA);
  assert.equal(streetName, "Redmond Barrens");
  assert.equal(tracker.observe(fw.ram).name, "Jump House");
  // The street, then a title screen (a death, a load), then a building: not named after the street's door.
  const loaded = new AreaTracker(rom!);
  loaded.observe(onStreet);
  loaded.observe(new Uint8Array(0x10000));
  assert.equal(loaded.observe(fw.ram).name, "");
  assert.ok(takeDelivery(fw), fw.log.join("\n"));
  // From this start the first offer is a delivery from the power plant to the greenhouse.
  assert.deepEqual(readJob(fw.ram), { type: JOB_DELIVERY, fromDistrict: 2, fromPlace: 3, toDistrict: 2, toPlace: 6, pay: 45 });
  assert.equal(fw.free(), true);
});

// The districts reached by the route (bot/run.ts): the wide view grows and stays on while standing.
const ROUTE = [localPath("bot/shadowrun")].find((d) => existsSync(d));
for (const area of [5, 0, 3, 1, 4]) {
  const file = `district_${area}.state`;
  const path = ROUTE ? join(ROUTE, file) : "";
  test(`in district area ${area} (reached by the route) the wide view fits and the map is named`, {
    skip: !rom ? "no ROM found" : !existsSync(path) ? "no saved district" : false,
    timeout: 120000,
  }, () => {
    const fw = new Follower(startAt(rom!, path));
    assert.equal(fw.area(), area);
    let on = 0;
    for (let i = 0; i < 90; i++) {
      fw.frame();
      if (fw.free()) on++;
    }
    assert.ok(on >= 55, `wide view on for ${on} of 90 frames`);
    const v = new AreaTracker(rom!).observe(fw.ram);
    assert.equal(v.name, districtName(rom!, area));
    assert.ok(v.name.length > 3);
  });
}

test("at the first district's right end (the camera at its limit) the wide view stays on: the planes beyond the area do not count", {
  skip: !rom ? "no ROM found" : !STREET ? "no saved state" : false,
  timeout: 120000,
}, () => {
  const fw = new Follower(startAt(rom!, STREET!));
  // Walk towards the clinic's way in at the area's right end, stopping short of it.
  const goal = fw.rect(0xc1)!;
  const walker = new Walker(rom!, goal);
  for (let f = 0; f < 3000; f++) {
    const at = playerAt(fw.ram);
    if (Math.abs(at.x - 1776) < 30 && at.y - goal.bottom < 60) break;
    fw.frame(walker.buttons(fw.ram) ?? []);
  }
  let on = 0;
  for (let i = 0; i < 90; i++) {
    fw.frame();
    if (fw.free()) on++;
  }
  // The camera is at its right limit: the console's picture reaches 48 pixels past the area, under the party panel.
  assert.equal(word(fw.ram, CAMERA_X), word(fw.ram, CAMERA_MAX_X));
  assert.equal(on, 90);
});
