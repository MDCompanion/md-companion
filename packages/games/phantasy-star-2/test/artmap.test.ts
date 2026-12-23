// The Map panel's game-art map of a town, the open field and a dungeon floor, through the page's own observer
// (companion/pagepanels.ts) fed by the module's watch, on saved positions: the first walking
// scene, Paseo, the field, a battle after the field, and Shure's first floor. Needs the ROM and
// the positions; skipped without them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { ART_STORE_KEY, decodeArtMap, renderArtMapRgba } from "../../shared/artmap.ts";
import { observeCompanion, pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import type { PanelViews } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const statePath = (name: string) => localPath(`states/phantasy-star-2/${name}.state`);
const skipFor = (...names: string[]) =>
  !found
    ? "no Phantasy Star II ROM found"
    : names.find((n) => !existsSync(statePath(n)))
      ? `needs states/phantasy-star-2/${names.join(", ")}`
      : false;
const load = (m: Genesis, name: string) => m.restore(decodeState(new Uint8Array(readFileSync(statePath(name)))) as MachineState);

/** Runs `frames` frames, feeding the watch's events and the snapshots to a fresh page observer. */
async function run(rom: Uint8Array, name: string, frames: number) {
  const m = new Genesis(rom, { sound: true, render: true });
  load(m, name);
  const mem = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => mem.get(k) ?? null,
    set: async (k: string, b: Uint8Array) => void mem.set(k, b),
    keys: async () => [...mem.keys()],
  };
  const observer = await observeCompanion({ rom, store, now: () => 0 } as Parameters<typeof observeCompanion>[0]);
  const events: HookEvent[] = [];
  const watch = game.watch!(m, {
    push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
  });
  let agreed = -1;
  const step = (count: number) => {
    for (let f = 0; f < count; f++) {
      m.runFrame();
      watch.afterFrame();
      const batch = events.splice(0);
      for (const ev of batch) {
        const pic = ev.kind === "art_map" ? decodeArtMap(ev.data) : null;
        if (!pic) continue;
        // The console's own picture on the frame the art was built, against the art at plane A's camera:
        // all but the people and objects (sprites) agree.
        const art = renderArtMapRgba(pic);
        const camX = (m.ram[0xf71e]! << 8) | m.ram[0xf71f]!;
        const camY = (m.ram[0xf71c]! << 8) | m.ram[0xf71d]!;
        const r = m.renderer!;
        let same = 0;
        for (let y = 0; y < 224; y++)
          for (let x = 0; x < 320; x++) {
            const p = r.pixels[y * r.outWidth + x]!;
            const k = ((camY + y) * pic.width + camX + x) * 4;
            if ((p & 0xff) === art[k] && ((p >> 8) & 0xff) === art[k + 1] && ((p >> 16) & 0xff) === art[k + 2]) same++;
          }
        agreed = same / (320 * 224);
      }
      observer.take(m.frame, m.ram.slice(), batch);
    }
  };
  step(frames);
  await new Promise((r) => setTimeout(r, 0));
  return { m, mem, observer, step, agreed: () => agreed, views: () => observer.views() as PanelViews };
}

const AREAS = [
  { name: "ps2_first_walk", width: 1024, height: 512 },
  { name: "ps2_town", width: 1024, height: 512 },
  { name: "ps2_field", width: 3072, height: 2048 },
];

for (const a of AREAS) {
  test(`${a.name}: the Map panel gets the town or field's art with the party on it`, { skip: skipFor(a.name) }, async () => {
    const r = await run(new Uint8Array(readFileSync(found!.path)), a.name, 60);
    const v = r.views();
    assert.equal(v.art?.on, true);
    assert.deepEqual([v.art.width, v.art.height], [a.width, a.height]);
    assert.ok(r.agreed() > 0.9, `the picture agrees with the console's on ${Math.round(r.agreed() * 100)}% of the screen`);
    assert.ok(r.mem.has(ART_STORE_KEY), "kept for the panel's own window");
    const { party, screen } = v.art;
    assert.ok(party && screen);
    assert.ok(party.x >= screen.x && party.x < screen.x + screen.width && party.y >= screen.y && party.y < screen.y + screen.height);
    assert.match(v.areaTitle, /^Map \d+$/);
    assert.equal(pagePanels.panels.find((p) => p.id === "map")!.tabLabel!(v), a.name === "ps2_field" ? "Motavia" : v.areaTitle);
  });
}

test("a battle after the field keeps the field's map", { skip: skipFor("ps2_field", "ps2_battle") }, async () => {
  const r = await run(new Uint8Array(readFileSync(found!.path)), "ps2_field", 60);
  const before = r.views().art;
  assert.equal(pagePanels.follow!(r.views()), "map", "walking: the surface shows the map");
  load(r.m, "ps2_battle");
  r.step(10);
  const v = r.views();
  assert.notEqual(v.enemies, undefined, "in battle");
  assert.equal(pagePanels.follow!(v), "party", "in battle: the surface shows the party");
  assert.equal(v.art?.on, true);
  assert.equal(v.art.key, before?.key);
});

test("Shure's first floor gets its game art, veiled where not yet seen", { skip: skipFor("ps2_shure") }, async () => {
  const r = await run(new Uint8Array(readFileSync(found!.path)), "ps2_shure", 60);
  const v = r.views();
  assert.equal(v.area.on, true);
  assert.equal(v.art?.on, true);
  assert.deepEqual([v.art.width, v.art.height], [v.area.width * 32, v.area.height * 32]);
  // The floor alone: the console's pipe overlay (plane A, about a quarter of this screen) is left out (artmap.ts).
  assert.ok(r.agreed() > 0.7, `the picture agrees with the console's on ${Math.round(r.agreed() * 100)}% of the screen`);
  assert.ok(v.art.party, "the party is on the picture");
  assert.ok(v.area.cells.includes("0") && /[12]/.test(v.area.cells), "the floor's record says what was seen, for Unexplored: Hidden");
  assert.match(v.areaTitle, /^Map \d+$/);
});

test("the field's blocks on screen are marked seen, the rest not", { skip: skipFor("ps2_field") }, async () => {
  const r = await run(new Uint8Array(readFileSync(found!.path)), "ps2_field", 60);
  const { area, spot } = r.views();
  assert.equal(area.cells.length, area.width * area.height);
  const at = (x: number, y: number) => area.cells[(y >> 5) * area.width + (x >> 5)];
  assert.ok(spot?.party);
  assert.equal(at(spot.party.x, spot.party.y), "4", "where the party stands is seen");
  assert.ok(area.cells.includes("0"), "far away is not");
});

test("the map's Unexplored and style choices apply at once and are kept for the next session", { skip: skipFor("ps2_field") }, async () => {
  const r = await run(new Uint8Array(readFileSync(found!.path)), "ps2_field", 10);
  assert.deepEqual([r.views().mapStyle, r.views().unexplored], ["art", "shown"]);
  r.observer.act!({ unexplored: "hidden" });
  assert.equal(r.views().unexplored, "hidden");
  await new Promise((done) => setTimeout(done, 0));
  const store = { get: async (k: string) => r.mem.get(k) ?? null, set: async () => {}, keys: async () => [...r.mem.keys()] };
  const again = await observeCompanion({ rom: null, store, now: () => 0 } as unknown as Parameters<typeof observeCompanion>[0]);
  assert.equal((again.views() as PanelViews).unexplored, undefined, "no map yet: no options shown");
  again.take(r.m.frame, r.m.ram.slice(), []);
  assert.equal((again.views() as PanelViews).unexplored, "hidden");
});
