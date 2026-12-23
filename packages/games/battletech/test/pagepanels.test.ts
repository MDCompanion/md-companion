// BattleTech's panels: registered for the page host, fed by the Node host's btViews, and posting
// the same views the Node host serves. Invented work RAM only (the module test reaches a mission
// with the player's ROM).

import { test } from "node:test";
import assert from "node:assert/strict";
import { GAMES } from "../../index.ts";
import { PageHost } from "../../../standalone/pagehost.ts";
import type { ViewsMessage } from "../../../standalone/panelchannel.ts";
import { createCompanionHost } from "../host.ts";
import { MAP_OFF } from "../panels.ts";
import { chromeHeight } from "../companion/pagepanels.ts";
import type { BtViews } from "../panels.ts";
import { MECH_OFF, MISSIONS_OFF } from "../status.ts";
import { BUILDINGS, CAMERA_X, CAMERA_Y, GROUND, MAP_COLUMNS, MAP_ROWS } from "../wideview.ts";

const word = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

function missionRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram.fill(7, GROUND, GROUND + MAP_COLUMNS * MAP_ROWS);
  ram[GROUND + 3 * MAP_COLUMNS + 4] = 9;
  ram[BUILDINGS + 5 * MAP_COLUMNS + 6] = 1;
  word(ram, CAMERA_X, 32 * 10 - 160);
  word(ram, CAMERA_Y, 32 * 20 - 112);
  return ram;
}

async function pageHost(): Promise<{ host: PageHost; posted: ViewsMessage[] }> {
  const known = GAMES.find((g) => g.game.id === "battletech")!;
  const posted: ViewsMessage[] = [];
  const observer = await known.pagePanels!.observe!({} as never);
  const host = new PageHost({ id: known.game.id, title: known.game.title }, known.pagePanels!, (m) => posted.push(m as ViewsMessage), {
    now: () => 0,
    observer,
  });
  return { host, posted };
}

test("BattleTech has three page panels, the mech, the missions and the mission map, from work RAM and the game look; the Node host stays", () => {
  const known = GAMES.find((g) => g.game.id === "battletech")!;
  assert.ok(known.pagePanels?.observe);
  assert.deepEqual(
    known.pagePanels.panels.map((p) => p.id),
    ["map", "mech", "missions"],
  );
  assert.ok(known.host);
});

test("the page host posts the map the Node host serves, and nothing off the map", async () => {
  const { host, posted } = await pageHost();
  const ram = missionRam();
  host.offer(4, ram);
  const views = posted[0].views as BtViews;
  const v = views.map;
  assert.equal(v.on, true);
  assert.deepEqual(v.at, { x: 10, y: 20 });
  assert.equal(v.squares[3 * MAP_COLUMNS + 4], "2");
  assert.equal(v.squares[5 * MAP_COLUMNS + 6], "3");
  assert.equal(v.squares[0], "1");
  const node = createCompanionHost({ rom: new Uint8Array(0), dataDir: "" });
  node.sink.deliver({ frame: 4, ram, events: [] });
  const status = node.status() as BtViews;
  assert.deepEqual(status.map, { ...v, squares: undefined });
  assert.deepEqual(status.mech, views.mech);
  assert.deepEqual(status.missions, views.missions);
  // Mission word 0 on invented RAM: Satalice, the first objective now.
  assert.equal(views.missions.planet, "Satalice");
  assert.equal(views.missions.objectives[0].now, true);
  const off = await pageHost();
  off.host.offer(4, new Uint8Array(0x10000));
  assert.deepEqual(off.posted[0].views, { map: MAP_OFF, mech: MECH_OFF, missions: MISSIONS_OFF, gameStyle: null });
});

test("with the Key closed the map keeps all but the header row; opened, the legend's drawn height comes off", () => {
  const size = { width: 568, height: 392, mm: 4.3 };
  const closed = chromeHeight({ key: { hidden: true, offsetHeight: 0 } as HTMLElement }, size);
  const open = chromeHeight({ key: { hidden: false, offsetHeight: 66 } as HTMLElement }, size);
  assert.equal(closed, 13 * size.mm, "header row and one gap only");
  assert.equal(open, closed + 1 * size.mm + 66, "a gap and the whole legend");
});
