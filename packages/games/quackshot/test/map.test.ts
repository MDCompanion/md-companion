// The Map panel's picture: the area's lowest 32 lines, which always lie behind the status bar, stay
// empty as they do in the wide view. In Egypt they hold black filler blocks under the sand.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { artPictureFromEvent, decodeArtMap } from "../../shared/artmap.ts";
import { watch } from "../status.ts";
import { areaSize, cellEntry } from "../wideview.ts";
import { file, flyTo } from "./flights.ts";

test("the map shows nothing the game always hides", { skip: file ? false : "no QuackShot ROM found" }, () => {
  const m = flyTo("Egypt");
  const events: HookEvent[] = [];
  const w = watch(m, {
    push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
  });
  for (let f = 0; f < 120; f++) {
    m.runFrame();
    w.afterFrame();
  }
  const sent = events.map(artPictureFromEvent).find(Boolean);
  assert.ok(sent, "the picture is sent");
  const map = decodeArtMap(sent.bytes)!;
  assert.deepEqual([map.width, map.height], areaSize(m.ram, 0));
  const cols = map.width >> 3;
  const rows = map.height >> 3;
  assert.notEqual(cellEntry(m.ram, 0, 1024 >> 3, rows - 2), 0, "the game's own map has something there");
  const blank = map.grid[(rows - 1) * cols];
  assert.ok(
    map.tiles.subarray(blank * 64, blank * 64 + 64).every((v) => (v & 15) === 0),
    "an empty cell",
  );
  for (let y = rows - 4; y < rows; y++) for (let x = 0; x < cols; x++) assert.equal(map.grid[y * cols + x], blank, `${x},${y}`);
  assert.ok(new Set(map.grid.subarray((rows - 5) * cols, (rows - 4) * cols)).size > 1, "the ground above them is there");
});
