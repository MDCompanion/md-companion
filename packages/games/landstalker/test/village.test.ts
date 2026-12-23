import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { toVillage } from "../bot/village.ts";
import { roomView, roomPlan } from "../status.ts";
import { wideView } from "../wideview.ts";
const file = localPath("states/landstalker/cave.state"),
  found = findGames().find((g) => g.known.game.id === "landstalker");
test("from the first cave across the box and down the waterfall", { skip: !found || !existsSync(file), timeout: 180000 }, () => {
  const m = new Genesis(readFileSync(found!.path), { sound: true, render: drawWide });
  m.restore(decodeState(readFileSync(file)) as MachineState);
  const rules = wideView(m);
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  rules.panelsAtEdges = true;
  const rooms = new Set<number>(),
    wide = new Set<number>(),
    maps = new Set<number>(),
    hud = new Set<number>();
  const checkpoints = new Set<number>(),
    items = new Set<string>(),
    closest = new Map<number, number>();
  let active: NonNullable<ReturnType<typeof roomView>>["guide"] = null,
    previous = 0;
  rules.beforeFrame();
  toVillage(m, () => {
    const r = m.ram,
      id = u16(r, 0x1204);
    rooms.add(id);
    if (m.renderer!.outWidth === 480) {
      wide.add(id);
      if (rules.topPanel === 24) hud.add(id);
    }
    if (m.frame % 20 === 0) {
      const v = roomView(r);
      if (v && roomPlan(v).points.length) {
        maps.add(id);
        active = v.guide;
        previous = id;
        if (active) {
          const { target, item } = active;
          if (roomPlan(v).points.some((p) => p.u === target.u && p.v === target.v)) checkpoints.add(id);
          if (item) items.add([item.name, item.u, item.v].join());
        }
      }
    }
    if (previous === id && active) {
      const x = r[0x5400],
        y = r[0x5401];
      closest.set(id, Math.min(closest.get(id) ?? Infinity, Math.abs(x - y - active.target.u) + Math.abs(x + y - active.target.v)));
    }
    rules.beforeFrame();
  });
  console.log([...rooms].join(), [...wide].join(), [...hud].join(), [...maps].join(), m.ram[0x5400], m.ram[0x5401]);
  console.log([...checkpoints].join(), [...items].join(" "), JSON.stringify([...closest]));
  const route = [149, 151, 153, 155, 157, 144, 146, 159, 163, 165, 167, 168, 169, 498, 426, 593];
  for (const seen of [rooms, wide, hud, maps]) assert.deepEqual([...seen], route);
  assert.deepEqual([...checkpoints], route.slice(0, 8));
  for (const distance of closest.values()) assert.equal(distance, 0);
  assert.ok(items.has("Chest,6,48"));
  assert.ok(items.has("Box,3,67") && items.has("Box,-1,61"));
  assert.equal(roomView(m.ram)?.guide, null);
});
