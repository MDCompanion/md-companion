// The Map's views from invented memory: the room's size from plane A's record, the parts of the
// room on screen, Shion's place, a room picture matched to its room, the parts seen kept, and the
// Unexplored choice kept and flipped by the panel's button.

import assert from "node:assert/strict";
import { test } from "node:test";
import { AREA, ROOM, chunksInView, roomKey, roomPixels, shionAt } from "../artmap.ts";
import { LAYER } from "../wideview.ts";
import { MAP_NAME, wbLogic } from "../companion/pagepanels.ts";
import { readFileSync } from "node:fs";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const us =
  findGames()
    .filter((g) => g.known.game.id === game.id)
    .map((g) => cartridgeImage(new Uint8Array(readFileSync(g.path))))
    .find((rom) => game.identify(rom).version?.includes("US/Europe")) ?? null;

const put = (b: Uint8Array, at: number, v: number) => ((b[at] = (v >> 8) & 0xff), (b[at + 1] = v & 0xff));

/** A room 6 chunks across and one down (95 block columns, 11 block rows), camera at (300, 32), Shion at (430, 140), in play. */
function room(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  put(ram, LAYER + 0x22, 0x0100);
  put(ram, LAYER + 0x44, 95);
  put(ram, LAYER + 0x46, 11 << 6);
  put(ram, LAYER + 4, 0x1000 + 300);
  put(ram, LAYER + 6, 0x1000 + 32);
  put(ram, 0x9eee, 0x0040);
  put(ram, (0x0040 - 0x3800) & 0xffff, 0x1000 + 430);
  put(ram, (0x0040 - 0x3700) & 0xffff, 0x1000 + 140);
  ram[AREA] = 1;
  ram[ROOM] = 2;
  put(ram, 0x9f00, 0x0300); // three hearts at most: a game in progress
  return ram;
}

test("the room's size, the parts on screen and Shion's place come from the layer record and his entity", () => {
  const ram = room();
  assert.deepEqual(roomPixels(ram), [1536, 192]);
  assert.deepEqual(chunksInView(ram), [1, 2], "x 300 to 555: the second and third chunks");
  assert.deepEqual(shionAt(ram), [430, 140]);
  assert.equal(roomKey(ram), "wb:1-2");
  put(ram, LAYER + 0x22, 0);
  assert.equal(roomPixels(ram), null, "no layer loaded: no room");
  assert.deepEqual(chunksInView(ram), []);
});

test("the Map's views: a picture only for its own room, the parts seen kept, Unexplored flipped and kept", {
  skip: us ? false : "no US/Europe Wonder Boy in Monster World ROM found",
}, () => {
  const kept: Record<string, unknown> = {};
  const logic = wbLogic({ rom: us, kept: {}, keep: (n, v) => (kept[n] = JSON.parse(JSON.stringify(v))) });
  const ram = room();
  let map = logic.observe(ram).map!;
  assert.equal(map.on, false, "no picture yet");
  assert.deepEqual([map.width, map.height, map.x, map.y, map.across, map.seen, map.hidden], [1536, 192, 430, 140, 6, [1, 2], false]);
  const event = (key: string, areaKey: string) => ({
    frame: 1,
    kind: "art_map",
    fields: { key, width: "1536", height: "192", areaKey },
    data: new Uint8Array(32),
  });
  logic.event!(event("wb:1-1#a", "wb:1-1"));
  assert.equal(logic.observe(ram).map!.on, false, "another room's picture");
  logic.event!(event("wb:1-2#b", "wb:1-2"));
  put(ram, LAYER + 4, 0x1000 + 900);
  map = logic.observe(ram).map!;
  assert.equal(map.on, true);
  assert.equal(map.key, "wb:1-2#b");
  assert.deepEqual(map.seen, [1, 2, 3, 4]);
  logic.act!({ type: "unexplored" });
  assert.equal(logic.observe(ram).map!.hidden, true);
  assert.deepEqual(kept[MAP_NAME], { seen: { "wb:1-2": [1, 2, 3, 4] }, hidden: true });
  // Opened again, the choice and the parts seen come back; a number out of range is dropped.
  const again = wbLogic({ rom: us, kept: { [MAP_NAME]: { seen: { "wb:1-2": [0, 99999] }, hidden: true } }, keep: () => {} });
  map = again.observe(ram).map!;
  assert.equal(map.hidden, true);
  assert.deepEqual(map.seen, [0, 3, 4]);
});
