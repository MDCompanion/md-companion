import { writePatch } from "../../../machine/src/patch.ts";
import { ALL_PLACES, INFINITE_LIVES, balancedWords } from "../houserules.ts";
import { bytes } from "../../shared/relocate.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { GAMES } from "../../index.ts";
import { localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { artPictureFromEvent, decodeArtMap } from "../../shared/artmap.ts";
import { areaSize, wideView } from "../wideview.ts";
import { status, observe, watch } from "../status.ts";
import { lines, mapStats, pagePanels } from "../pagepanels.ts";

/**
 * The console's 32-line window at the foot of a 640-wide picture (its first line at `top + 192`):
 * the left half at the left edge and the right half at the right edge, pixel for pixel, each with
 * a closed inner end in the gap made of the panel's own outer edge, mirrored. The right half's
 * first column holds the lives box's right side on lines 16 to 23; there it shows the plate (the
 * column after it) instead.
 */
function bottomHalves(wide: Uint32Array, width: number, top: number, plain: Uint32Array, label?: string): void {
  for (let y = 0; y < 32; y++) {
    const row = (top + 192 + y) * width,
      console = (192 + y) * 320;
    for (let x = 0; x < 320; x++) {
      const from = x === 160 && y >= 16 && y < 24 ? 161 : x;
      assert.equal(wide[row + x + (x < 160 ? 0 : width - 320)], plain[console + from], label);
    }
    for (let k = 0; k < 8; k++) assert.equal(wide[row + 160 + k], plain[console + 7 - k], label);
    for (let k = 0; k < 7; k++) assert.equal(wide[row + width - 160 - 7 + k], plain[console + 319 - k], label);
  }
}

const file = findGames().find((g) => g.known.game.id === "quackshot" && g.identity.support === "supported");
const path = (n: string) => localPath("states/quackshot/" + n + ".state");
test("QuackShot Status and Map open without a server", () => {
  assert.equal(GAMES.find((g) => g.game.id === "quackshot")?.pagePanels, pagePanels);
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["status", "map"],
  );
  assert.equal(pagePanels.quick?.panel, "map");
  // Inspect every registered map source. An absent bottom option gives exactly the original offsets.
  // Only the games whose status bar sits at the bottom of the picture use it, by design.
  const bottomBar = new Set(["quackshot", "toejam-and-earl", "castle-of-illusion"]);
  for (const { game } of GAMES) {
    if (!game.wideView || bottomBar.has(game.id)) continue;
    const rules = game.wideView(new Genesis(new Uint8Array(65536), { render: drawWide }));
    assert.ok(!("bottomPanel" in rules), game.id);
  }
  assert.equal(status(new Uint8Array(65536)).on, false);
});
for (const [i, name] of ["duckburg", "mexico", "transylvania", "rooftops", "flight"].entries()) {
  test(name + " figures, map and window positions", { skip: !file || !existsSync(path(name)) }, async () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(file!.path)));
    const load = () => {
      const m = new Genesis(rom, { sound: true, render: drawWide });
      m.restore(decodeState(new Uint8Array(readFileSync(path(name)))) as never);
      return m;
    };
    const m = load(),
      v = status(m.ram);
    if (name === "flight") {
      assert.deepEqual(lines(v), ["Flight to Duckburg"]);
      return;
    }
    assert.ok(v.on);
    assert.equal(v.place, ["Duckburg", "Mexico", "Transylvania", "Duckburg"][i]);
    assert.deepEqual([v.power, v.lives, v.temper, v.popcorn, v.gum, v.score], [5, 3, 0, 0, 0, i === 3 ? 1000 : 0]);
    assert.equal(v.x, [61, 48, 64, 348][i]);
    const plain = load(),
      rules = wideView(m);
    rules.panelsAtEdges = true;
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    const events: HookEvent[] = [];
    const w = watch(m, {
      push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
    });
    let stored: Uint8Array | null = null;
    const page = observe({
      get: async () => stored,
      set: async (_k, b) => {
        stored = b;
      },
      keys: async () => [],
    });
    let checked = 0,
      far = 0;
    for (let f = 0; f < 100; f++) {
      const keys = buttonMask(f < 50 ? ["Right"] : ["Left"]);
      for (const g of [m, plain]) g.setButtons(0, keys);
      rules.beforeFrame();
      if (rules.extraCount) far++;
      m.runFrame();
      plain.runFrame();
      w.afterFrame();
      const r = wideRenderer(m)!,
        p = wideRenderer(plain)!;
      if (!r.mapDrawn || f % 10) continue;
      assert.equal(r.outWidth, 640);
      bottomHalves(r.pixels, 640, 360 - 224, p.pixels);
      // The area's last 32 lines (behind the bar even at the lowest camera) are black, between the corners.
      const camY = (m.ram[0x8520] << 8) | m.ram[0x8521];
      const maxY = (m.ram[0x8508] << 8) | m.ram[0x8509];
      const from = 68 + maxY + 192 - camY;
      assert.ok(from < 360 - 8, `hidden rows start at ${from}`);
      for (let y = from; y < Math.min(360, from + 32); y++)
        for (let x = 176; x < 464; x++) assert.equal(r.pixels[y * 640 + x] >>> 0, 0xff000000, `${x},${y}`);
      checked++;
    }
    assert.deepEqual(m.ram, plain.ram);
    console.log(name, "windows", checked, "far frames", far);
    assert.ok(checked > 1);
    assert.ok(far > 0);
    assert.equal(v.plunger, "Basic");
    assert.equal(v.y, [176, 208, 160, 176][i]);
    assert.ok(lines(v).includes("Power  5 / 8"));
    const pic = events.map(artPictureFromEvent).find(Boolean);
    assert.ok(pic, "terrain built");
    const map = decodeArtMap(pic.bytes)!;
    assert.deepEqual([map.width, map.height], areaSize(m.ram, 0));
    assert.ok(map.tileCount > 30);
    page.take(m.frame, m.ram, events);
    await Promise.resolve();
    assert.equal(page.views().key, pic.key);
    assert.ok(page.views().stored && stored);
    if (name === "rooftops") {
      m.setButtons(0, buttonMask("Start"));
      m.runFrame();
      m.setButtons(0, 0);
      for (let i = 0; i < 120; i++) m.runFrame();
      assert.equal(status(m.ram).on, false);
    }
  });
}

test("contextual map follows flight selections, landing and saved rooms", {
  skip: !file || !["duckburg", "flight", "rooftops", "transylvania"].every((n) => existsSync(path(n))),
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(file!.path)));
  const m = new Genesis(rom, { sound: true, render: drawWide });
  const events: HookEvent[] = [];
  const w = watch(m, {
    push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
  });
  const page = observe({ get: async () => null, set: async () => {}, keys: async () => [] });
  const take = () => {
    page.take(m.frame, m.ram, events.splice(0));
    return page.views();
  };
  const load = (name: string) => {
    m.restore(decodeState(new Uint8Array(readFileSync(path(name)))) as never);
    return take();
  };
  const hold = (n: number, key?: string) => {
    m.setButtons(0, key ? buttonMask(key) : 0);
    for (let i = 0; i < n; i++) {
      m.runFrame();
      w.afterFrame();
    }
    return take();
  };
  load("duckburg");
  const duckburg = hold(100);
  assert.ok(duckburg.key);
  assert.ok(duckburg.status.on);
  assert.deepEqual(mapStats(duckburg.status), ["Power 5/8", "Plunger Basic", "Popcorn 0 shots", "Gum 0"]);
  assert.deepEqual(mapStats({ ...duckburg.status, power: 1, plunger: "Red", popcorn: 14, gum: 3 }), [
    "Power 1/8 · Low",
    "Plunger Red",
    "Popcorn 2 shots",
    "Gum 3",
  ]);
  const flight = load("flight");
  assert.equal(flight.key, "");
  assert.deepEqual(lines(flight.status), ["Flight to Duckburg"]);
  hold(5, "Right");
  const mexico = hold(65);
  assert.deepEqual(lines(mexico.status), ["Flight to Mexico"]);
  assert.equal(mexico.key, "");
  hold(5, "Start");
  const landing = hold(420);
  assert.ok(landing.status.on);
  assert.equal(landing.status.place, "Mexico");
  assert.ok(landing.key && landing.key !== duckburg.key);
  assert.equal(load("rooftops").key, "");
  assert.ok(hold(100).key);
  assert.equal(load("transylvania").key, "");
  assert.ok(hold(100).key);
  page.take(0, new Uint8Array(65536), []);
  assert.equal(page.views().key, "");
  assert.equal(page.views().status.place, "");
});

// Check the four additional flights through the player's Places patch.
test("full flight map: four more destinations, terrain and pieces outside the picture", { skip: !file }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(file!.path)));
  writePatch(rom, ALL_PLACES, true);
  const m = new Genesis(rom, { sound: true, render: drawWide });
  function hold(n: number, key?: string) {
    m.setButtons(0, key ? buttonMask(key) : 0);
    for (let i = 0; i < n; i++) m.runFrame();
  }
  function press(key: string, delay: number) {
    hold(5, key);
    hold(delay);
  }
  hold(600);
  for (let i = 0; i < 4; i++) press("Start", 150);
  hold(250);
  const flight = m.snapshot();
  for (const [name, route] of [
    ["Viking Ship", ["Up"]],
    ["South Pole", ["Down", "Down"]],
    ["Egypt", ["Down", "Right", "Down"]],
    ["Maharajah’s land", ["Down", "Right", "Down", "Right"]],
  ] as const) {
    m.restore(flight);
    for (const key of route) press(key, 65);
    assert.deepEqual(lines(status(m.ram)), ["Flight to " + name]);
    press("Start", 420);
    const v = status(m.ram);
    assert.ok(v.on, name);
    assert.deepEqual([v.place, v.power, v.lives, v.score], [name, 5, 3, 0]);
    const size = areaSize(m.ram, 0);
    const level = new Genesis(rom, { sound: true, render: drawWide });
    level.restore(m.snapshot());
    const rules = wideView(level);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    rules.panelsAtEdges = true;
    const events: HookEvent[] = [];
    const w = watch(level, {
      push: (kind, fields, bytes) => events.push({ frame: level.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
    });
    let drawn = 0,
      far = 0;
    for (let f = 0; f < 240; f++) {
      const keys = buttonMask([f < 180 ? "Right" : "Left", ...(f % 50 < 12 ? ["C"] : []), ...(f % 16 < 3 ? ["B"] : [])]);
      level.setButtons(0, keys);
      m.setButtons(0, keys);
      rules.beforeFrame();
      level.runFrame();
      m.runFrame();
      w.afterFrame();
      const r = wideRenderer(level)!;
      if (!r.mapDrawn) continue;
      if (rules.extraCount) far++;
      if (++drawn % 30) continue;
      const p = wideRenderer(m)!;
      bottomHalves(r.pixels, 640, 136, p.pixels, name);
    }
    assert.deepEqual(level.ram, m.ram);
    const pic = events.map(artPictureFromEvent).find(Boolean);
    assert.ok(pic, name);
    const map = decodeArtMap(pic.bytes)!;
    assert.deepEqual([map.width, map.height], size);
    assert.ok(map.tileCount > 30 && v.x < map.width && v.y < map.height);
    console.log(name, drawn, far, map.width, map.height);
    assert.ok(drawn >= 60 && far > 0, name);
  }
});

// Later rooms and boss rooms. A test-only patch of the map's departure ($9D72: the entry point is
// cleared, or taken from a table once a place is cleared) sets a fixed entry point, and for the hideout
// and the island the full map's "up" from Duckburg leads there. Buttons only from then on.
const entryAt = (place: number, entry: number) =>
  balancedWords(
    "test-entry",
    [
      { at: 0x9d7a, expect: bytes("6216"), put: bytes("4e71") },
      { at: 0x9d88, expect: bytes("6708"), put: bytes("4e71") },
      { at: 0x9d8c, expect: bytes("31fb 0008 8f74"), put: [0x31, 0xfc, 0, entry, 0x8f, 0x74] },
      ...(place >= 8 ? [{ at: 0x9fb1, expect: [4], put: [place] }] : []),
    ],
    0x7fff6,
  );
test("later rooms and boss rooms: wider with the console's middle, the same work RAM, figures and terrain", { skip: !file }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(file!.path)));
  writePatch(rom, ALL_PLACES, true);
  writePatch(rom, INFINITE_LIVES, true);
  const boot = new Genesis(rom, { render: drawWide });
  const run = (ms: Genesis[], n: number, key?: string) => {
    for (const g of ms) g.setButtons(0, key ? buttonMask(key) : 0);
    for (let i = 0; i < n; i++) for (const g of ms) g.runFrame();
  };
  run([boot], 600);
  for (let i = 0; i < 4; i++) run([boot], 5, "Start"), run([boot], 150);
  run([boot], 250);
  const map = boot.snapshot();
  for (const [name, place, entry, room, route] of [
    ["Transylvania", 3, 6, 6, ["Down", "Right"]],
    ["Viking Ship", 4, 4, 4, ["Up"]],
    ["Egypt", 7, 5, 5, ["Down", "Right", "Down"]],
    ["Hideout", 8, 4, 4, ["Up"]],
    ["Island", 9, 3, 3, ["Up"]],
  ] as const) {
    const plain = new Genesis(rom, { render: drawWide }),
      wide = new Genesis(rom, { render: drawWide }),
      both = [plain, wide];
    for (const g of both) g.restore(map), g.applyPatch(entryAt(place, entry));
    const rules = wideView(wide);
    rules.viewWidth = 424;
    const events: HookEvent[] = [];
    const w = watch(wide, {
      push: (kind, fields, bytes) => events.push({ frame: wide.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
    });
    for (const key of route) run(both, 5, key), run(both, 65);
    run(both, 5, "Start");
    let drawn = 0;
    for (let f = 0; f < 900; f++) {
      const keys = f < 400 ? 0 : buttonMask([f < 750 ? "Right" : "Left", ...(f % 50 < 12 ? ["C"] : []), ...(f % 16 < 3 ? ["B"] : [])]);
      for (const g of both) g.setButtons(0, keys);
      rules.beforeFrame();
      for (const g of both) g.runFrame();
      w.afterFrame();
      const r = wideRenderer(wide)!,
        p = wideRenderer(plain)!;
      if (!r.mapDrawn || ++drawn % 30) continue;
      for (let y = 0; y < 224; y += 4)
        for (let x = 0; x < 320; x++) assert.equal(r.pixels[y * 424 + r.left + x], p.pixels[y * 320 + x], name);
    }
    assert.deepEqual(wide.ram, plain.ram, name);
    const v = status(wide.ram);
    assert.ok(v.on, name);
    assert.deepEqual([v.place, wide.ram[0x8f37]], [name, room]);
    const pic = events.map(artPictureFromEvent).find(Boolean);
    assert.ok(pic, name);
    assert.deepEqual([decodeArtMap(pic.bytes)!.width, decodeArtMap(pic.bytes)!.height], areaSize(wide.ram, 0), name);
    console.log(name, "room", room, "wide frames", drawn);
    assert.ok(drawn > 300, name);
  }
});
