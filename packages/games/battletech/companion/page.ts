// BattleTech's mech, objectives and mission map beside the game. Browser only. Read from
// /companion/panels.

import { MISSION_LEGEND, drawMission, missionCount, missionReady, missionTitle } from "./draw.ts";
import { fillMech, fillMissions } from "./pagepanels.ts";
import type { BtViews, MissionMapView } from "../panels.ts";

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

function drawMap(v: MissionMapView): void {
  const where = $("where");
  const canvas = $("map") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  if (!missionReady(v)) {
    where.textContent = "No mission";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  where.textContent = `${missionCount(v)}. ${MISSION_LEGEND}`;
  const wrap = $("wrap");
  const cell = Math.max(2, Math.min(6, Math.floor((wrap.clientWidth - 24) / v.width)));
  canvas.width = v.width * cell;
  canvas.height = v.height * cell;
  drawMission(ctx, v, cell);
}

/** What was drawn last: the views as fetched and the column's width; nothing is drawn again while both stay. */
let drawn = "";

async function tick(): Promise<void> {
  try {
    const text = await (await fetch("/companion/panels")).text();
    const key = `${$("wrap").clientWidth} ${text}`;
    if (key !== drawn) {
      drawn = key;
      const panels = JSON.parse(text) as BtViews;
      $("title").textContent = missionTitle(panels.mech);
      $("status").hidden = !panels.mech.on;
      fillMech($("mech"), panels);
      $("mech").className = "rows";
      fillMissions($("goals"), panels);
      drawMap(panels.map);
    }
  } catch {
    drawn = "";
    $("where").textContent = "Waiting for the game";
  }
  setTimeout(() => void tick(), 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(el: HTMLElement, game: unknown, place?: { storagePrefix?: string; canChangeGame?: boolean }): void;
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  player.mountPlayer($("gamehost"), chosen.game, chosen.place);
}
void tick();
