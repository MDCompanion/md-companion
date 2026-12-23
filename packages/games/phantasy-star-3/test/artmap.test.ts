// The Map panel's game-art map of a town, a castle's cell and the open field, through the page's own
// observer (companion/pagepanels.ts) fed by the module's watch, on saved positions. Needs the ROM and
// the positions; skipped without them. The chest reader is also tested on a made-up table.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { ART_STORE_KEY, decodeArtMap, renderArtMapRgba } from "../../shared/artmap.ts";
import type { ArtMapPicture } from "../../shared/artmap.ts";
import { observeCompanion, pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { CHEST_FLAGS, CHEST_HANDLER, chestsOf, OBJECTS } from "../panels.ts";
import type { PanelViews } from "../panels.ts";
import { LAYOUT, wideView } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-3");
const statePath = (name: string) => localPath(`states/phantasy-star-3/${name}.state`);
const skipFor = (...names: string[]) =>
  !found
    ? "no Phantasy Star III ROM found"
    : names.find((n) => !existsSync(statePath(n)))
      ? `needs states/phantasy-star-3/${names.join(", ")}`
      : false;
const load = (m: Genesis, name: string) => m.restore(decodeState(new Uint8Array(readFileSync(statePath(name)))) as MachineState);

/** Runs `frames` frames, feeding the watch's events and the snapshots to a fresh page observer. */
async function run(name: string, frames: number) {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { sound: true, render: true });
  load(m, name);
  const mem = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => mem.get(k) ?? null,
    set: async (k: string, b: Uint8Array) => void mem.set(k, b),
    keys: async () => [...mem.keys()],
  };
  const observer = await observeCompanion({ rom, store, now: () => 0 } as unknown as Parameters<typeof observeCompanion>[0]);
  const events: HookEvent[] = [];
  const watch = game.watch!(m, {
    push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
  });
  const pictures: ArtMapPicture[] = [];
  let agreed = -1;
  const step = (count: number, buttons: (m: Genesis, f: number) => number = () => 0) => {
    for (let f = 0; f < count; f++) {
      m.setButtons(0, buttons(m, f));
      m.runFrame();
      watch.afterFrame();
      const batch = events.splice(0);
      for (const ev of batch) {
        const pic = ev.kind === "art_map" ? decodeArtMap(ev.data) : null;
        if (!pic) continue;
        pictures.push(pic);
        // The console's own picture on the frame the art was built, against the art at plane A's
        // camera: all but the people and objects (sprites) agree.
        const art = renderArtMapRgba(pic);
        const [camX, camY] = LAYOUT.cameras(m.ram);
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
  return { m, mem, observer, step, pictures, agreed: () => agreed, views: () => observer.views() as PanelViews };
}

/** Cells whose composed 8 x 8 pixels differ between two pictures of the same map (colours aside: the palette cycles). */
function cellsDiffering(a: ArtMapPicture, b: ArtMapPicture): number {
  assert.deepEqual([a.width, a.height], [b.width, b.height]);
  let diff = 0;
  for (let i = 0; i < a.grid.length; i++) {
    const ta = a.tiles.subarray(a.grid[i]! * 64, a.grid[i]! * 64 + 64);
    const tb = b.tiles.subarray(b.grid[i]! * 64, b.grid[i]! * 64 + 64);
    if (ta.some((v, k) => v !== tb[k])) diff++;
  }
  return diff;
}

const AREAS = [
  { name: "open-field-near-start", width: 3072, height: 1536, world: true },
  { name: "town-people-in-margins", width: 1024, height: 768, world: false },
  { name: "castle-cell-chests", width: 1536, height: 768, world: false },
];

for (const a of AREAS) {
  test(`${a.name}: the Map panel gets the map's art with the party and the screen on it`, { skip: skipFor(a.name) }, async () => {
    const r = await run(a.name, 60);
    const v = r.views();
    assert.equal(v.art?.on, true);
    assert.equal(v.loading, false);
    assert.deepEqual([v.art.width, v.art.height], [a.width, a.height]);
    assert.ok(r.agreed() > 0.9, `the picture agrees with the console's on ${Math.round(r.agreed() * 100)}% of the screen`);
    assert.ok(r.mem.has(ART_STORE_KEY), "kept for the panel's own window");
    const { party, screen } = v.art;
    assert.ok(party && screen);
    assert.ok(party.x >= screen.x && party.x < screen.x + screen.width && party.y >= screen.y && party.y < screen.y + screen.height);
    assert.equal(v.area.field, a.world);
    assert.equal(pagePanels.follow!(v), "map", "walking: the surface shows the map");
  });
}

test("the castle's cell shows its chests, all shut", { skip: skipFor("castle-cell-chests") }, async () => {
  const r = await run("castle-cell-chests", 60);
  const { chests } = r.views().art!;
  assert.equal(chests.length, 8);
  assert.ok(chests.every((c) => !c.opened));
  // The three in the party's own cell (the opening route's step 3), at their feet in the map's pixels.
  for (const x of [496, 624, 752])
    assert.ok(
      chests.some((c) => c.x === x && c.y === 208),
      `a chest at ${x},208`,
    );
});

test("chestsOf: a chest object is open once its flag byte is set", () => {
  const ram = new Uint8Array(0x10000);
  ram[0xd208 + 1] = 48;
  ram[0xd20e + 1] = 24;
  const o = OBJECTS + 0x80;
  ram[o] = 0xc0;
  ram.set([CHEST_HANDLER >>> 24, (CHEST_HANDLER >> 16) & 0xff, (CHEST_HANDLER >> 8) & 0xff, CHEST_HANDLER & 0xff], o + 4);
  ram.set([0x02, 0x70, 0x01, 0x50], o + 8);
  ram[o + 0x32] = 5;
  assert.deepEqual(chestsOf(ram), [{ x: 496, y: 208, opened: false, white: false }]);
  ram[CHEST_FLAGS + 5] = 0xff;
  assert.equal(chestsOf(ram)[0]!.opened, true);
  ram[o] = 0;
  assert.deepEqual(chestsOf(ram), [], "a slot not in use is not a chest");
});

test("a battle keeps the field's map, and the picture built after it equals a clean one", {
  skip: skipFor("open-field-near-start", "battle-knife-held"),
}, async () => {
  const r = await run("open-field-near-start", 60);
  const before = r.views().art;
  assert.equal(r.pictures.length, 1);
  load(r.m, "battle-knife-held");
  r.step(10);
  const v = r.views();
  assert.notEqual(v.enemies, undefined, "in battle");
  assert.equal(pagePanels.follow!(v), "party", "in battle: the surface shows the party");
  assert.equal(v.art?.key, before?.key);
  // Fight (C with the cursor where it starts) until the field is back.
  const word = (m: Genesis, a: number) => (m.ram[a]! << 8) | m.ram[a + 1]!;
  for (let i = 0; i < 40 && word(r.m, 0xd022) !== 0; i++) r.step(60, (m, f) => (f < 2 && word(m, 0xd022) !== 0 ? buttonMask("C") : 0));
  r.step(120);
  assert.equal(word(r.m, 0xd022), 0, "back on the field");
  assert.equal(r.views().art?.on, true);
  assert.ok(r.pictures.length <= 2, `${r.pictures.length} pictures`);
  assert.equal(cellsDiffering(r.pictures[0]!, r.pictures.at(-1)!), 0);
});

test("the map's Unexplored and style choices apply at once and are kept for the next session", {
  skip: skipFor("open-field-near-start"),
}, async () => {
  const r = await run("open-field-near-start", 30);
  assert.deepEqual([r.views().mapStyle, r.views().unexplored], ["art", "shown"]);
  r.observer.act!({ unexplored: "hidden" });
  assert.equal(r.views().unexplored, "hidden");
  // The explored record marks from the second steady look on (the page looks a few times a second).
  r.step(5);
  r.views();
  r.step(5);
  assert.ok(r.views().area.cells.includes("0") && /[124]/.test(r.views().area.cells), "the record says what was seen, for Hidden");
  await new Promise((done) => setTimeout(done, 0));
  const store = { get: async (k: string) => r.mem.get(k) ?? null, set: async () => {}, keys: async () => [...r.mem.keys()] };
  const again = await observeCompanion({ rom: null, store, now: () => 0 } as unknown as Parameters<typeof observeCompanion>[0]);
  assert.equal((again.views() as PanelViews).unexplored, "hidden");
});

test("the wide view says when the party is on a world map (Auto zoom on world map)", {
  skip: skipFor("open-field-near-start", "town-people-in-margins"),
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const seen: Record<string, boolean | undefined> = {};
  for (const name of ["open-field-near-start", "town-people-in-margins", "battle-knife-held"]) {
    const m = new Genesis(rom, { render: drawWide });
    load(m, name);
    const view = wideView(m);
    view.viewWidth = 480;
    view.viewHeight = 320;
    for (let f = 0; f < 30; f++) {
      view.beforeFrame();
      m.runFrame();
    }
    seen[name] = view.onWorldMap;
  }
  assert.deepEqual(seen, { "open-field-near-start": true, "town-people-in-margins": false, "battle-knife-held": false });
});
