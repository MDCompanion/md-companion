// Dune's Map panel: registered for the page host with its own companion (artmap.ts: the map the
// Node host's readMap gives, the picture, the marks and the camera jump), posting the same map, and
// the flat map's near view kept inside the map. Invented work RAM only (the module test reaches a
// mission with a ROM in the library).

import { test } from "node:test";
import assert from "node:assert/strict";
import { GAMES } from "../../index.ts";
import { PageHost } from "../../../standalone/pagehost.ts";
import type { ViewsMessage } from "../../../standalone/panelchannel.ts";
import { createCompanionHost } from "../host.ts";
import { CAMERA_X, CAMERA_Y, GRID, GRID_SIDE, SEEN } from "../panels.ts";
import type { DuneMapView } from "../panels.ts";
import type { DuneViews } from "../artmap.ts";
import { nearView, wholeMap } from "../companion/draw.ts";
import { MenuNav, stepChoice } from "../../../player/menu.ts";
import { secondPage } from "../../../player/settingpages.ts";
import type { PageView } from "../../../player/pagekit.ts";
import { NEAR, pagePanels } from "../companion/pagepanels.ts";

const word = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

/** A 32 by 32 mission from square 16, 16: sand, uncovered round the camera. */
function missionRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  for (let y = 16; y < 48; y++) {
    for (let x = 16; x < 48; x++) {
      const i = y * GRID_SIDE + x;
      ram[GRID + i * 4 + 1] = 0x7f;
      if (x < 30 && y < 30) ram[GRID + i * 4 + 2] = SEEN;
    }
  }
  word(ram, CAMERA_X, 18 * 32);
  word(ram, CAMERA_Y, 19 * 32);
  return ram;
}

const context = { rom: new Uint8Array(0), store: { get: async () => null, set: async () => {}, keys: async () => [] }, now: () => 0 };

test("Dune has three page panels, the map, Build and Status, with their own companion; the Node host stays", () => {
  const known = GAMES.find((g) => g.game.id === "dune")!;
  assert.ok(known.pagePanels?.observe);
  assert.deepEqual(
    known.pagePanels.panels.map((p) => p.id),
    ["map", "build", "status"],
  );
  assert.ok(known.host);
});

test("the page host posts the map the Node host serves", async () => {
  const known = GAMES.find((g) => g.game.id === "dune")!;
  const posted: ViewsMessage[] = [];
  const host = await PageHost.open(
    { id: "dune", title: known.game.title },
    known.pagePanels!,
    (m) => posted.push(m as ViewsMessage),
    context,
    { now: () => 0 },
  );
  const ram = missionRam();
  host.offer(4, ram);
  const views = posted[0].views as DuneViews;
  const v = views.map;
  assert.deepEqual(views.screen, { x: 2 * 32, y: 3 * 32, width: 320, height: 224 });
  assert.equal(views.art.on, false, "no picture before the builder sends one");
  // A tap asks for a jump; with no machine between frames it waits.
  host.act({ jump: { x: 500, y: 400 } });
  assert.equal((host.latest()!.views as DuneViews).jump.waiting, true);
  assert.equal(v.on, true);
  assert.deepEqual([v.left, v.top, v.width, v.height], [16, 16, 32, 32]);
  assert.deepEqual(v.view, { x: 2, y: 3, width: 10, height: 7 });
  const node = createCompanionHost({ rom: new Uint8Array(0), dataDir: "" });
  node.sink.deliver({ frame: 4, ram, events: [] });
  let body = "";
  const res = {
    writeHead() {},
    end(s: string) {
      body = s;
    },
  } as unknown as Parameters<typeof node.routes>[1];
  await node.routes({} as Parameters<typeof node.routes>[0], res, new URL("http://localhost/companion/panels"));
  assert.deepEqual(JSON.parse(body).map, v);
});

test("the near view is 16 by 12 squares round the camera's view and stays inside the map", async () => {
  const known = GAMES.find((g) => g.game.id === "dune")!;
  const observer = await known.pagePanels!.observe!(context);
  observer.take(1, missionRam(), []);
  const v = (observer.views() as DuneViews).map as DuneMapView;
  assert.deepEqual(NEAR, { width: 16, height: 12 });
  assert.deepEqual(nearView(v, 16, 12), { x: 0, y: 1, width: 16, height: 12 }, "clamped at the left");
  assert.deepEqual(nearView({ ...v, view: { x: 20, y: 20, width: 10, height: 7 } }, 16, 12), { x: 16, y: 18, width: 16, height: 12 });
  assert.deepEqual(
    nearView({ ...v, view: { x: 30, y: 30, width: 10, height: 7 } }, 16, 12),
    { x: 16, y: 20, width: 16, height: 12 },
    "clamped at the bottom right",
  );
  assert.deepEqual(nearView({ ...v, width: 10, height: 8 }, 16, 12).width, 10, "never wider than the map");
  assert.deepEqual(wholeMap(v), { x: 0, y: 0, width: 32, height: 32 });
});

test("Second screen puts Map style after the radar choice and keeps the saved Simple value", () => {
  const extraSettings = pagePanels.displaySettings!.map((row) => ({ ...row, page: "second" }));
  const style = extraSettings.find((row) => row.key === "dune.map-look")!;
  assert.equal(style.normal, "art");
  const view = {
    game: { title: "Dune" },
    place: {},
    state: {},
    settings: { "dune.map-look": "flat" },
    extraSettings,
  } as unknown as PageView;
  const { items } = secondPage("second", view);
  const nav = new MenuNav();
  nav.open("second", "dune.map-needs-radar");
  assert.equal(items[nav.focusIndex(items)].label, "Map needs a powered Outpost");
  const row = items[nav.move(items, 1)];
  assert.equal(row.label, "Map style");
  assert.equal(row.value, "flat");
  assert.deepEqual(row.choices, [
    { value: "art", label: "Game art" },
    { value: "flat", label: "Simple" },
  ]);
  assert.equal(stepChoice(row, -1, false), "art");
  assert.equal(stepChoice({ ...row, value: "art" }, 1, false), "flat");
});
