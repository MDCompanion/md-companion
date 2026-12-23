// The status panel and the level map beside the game, for the Strike games (Jungle Strike's page
// loads this file too). Browser only. Both come from /companion/panels.

import { drawLevel, drawMark, hiddenMissions, legendRows, levelReady, markLook, statusRows } from "./draw.ts";
import type { LevelView, StatusView } from "../panels.ts";

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

// The player's choice "Show all missions", off by default (the original lists only the missions it
// has revealed): the host keeps it (/companion/option) and sends it with the views.
let allMissions = false;
/** When the box was last changed here: a view asked for before the host heard of it is not let undo it. */
let changedAt = 0;
let lastMap: LevelView | null = null;

function drawStatus(s: StatusView): void {
  const host = $("status");
  if (!s.on) {
    host.textContent = "Start a game to see this.";
    return;
  }
  host.replaceChildren();
  for (const [label, value] of statusRows(s)) {
    const a = document.createElement("span");
    a.textContent = label;
    const b = document.createElement("b");
    b.textContent = value;
    host.append(a, b);
  }
}

function drawMap(v: LevelView): void {
  const where = $("where");
  const canvas = $("map") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  if (!levelReady(v)) {
    where.textContent = "No level";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  where.textContent = `Campaign ${v.campaign}`;
  // As wide as the column lets it be, each square a whole number of screen pixels.
  const dpr = devicePixelRatio || 1;
  const room = Math.max(120, $("wrap").clientWidth - 24);
  const cell = Math.max(2, Math.floor((room * dpr) / v.width));
  canvas.width = v.width * cell;
  canvas.height = v.height * cell;
  canvas.style.width = `${canvas.width / dpr}px`;
  canvas.style.height = `${canvas.height / dpr}px`;
  drawLevel(ctx, v, cell, !allMissions);
  drawKey(v);
}

let keyDrawn = "";

/** The key under the map: missions first, then what else the map marks, each with how many are left. */
function drawKey(v: LevelView): void {
  const key = document.getElementById("key");
  if (!key) return;
  const legend = v.legend ?? [];
  const now = JSON.stringify([legend, allMissions]);
  if (now === keyDrawn) return;
  keyDrawn = now;
  key.replaceChildren();
  const dpr = devicePixelRatio || 1;
  const px = Math.round(14 * dpr);
  const rows = legendRows(v, !allMissions);
  const lastMission = rows.filter((r) => r.line.mission > 0).at(-1);
  const more = allMissions ? 0 : hiddenMissions(v);
  const noteMore = () => {
    const note = document.createElement("span");
    note.className = "more";
    note.textContent = `${more} more not yet revealed`;
    key.append(document.createElement("span"), note, document.createElement("span"));
  };
  if (more && !lastMission) noteMore();
  for (const row of rows) {
    const swatch = document.createElement("canvas");
    swatch.width = swatch.height = px;
    swatch.style.width = swatch.style.height = "14px";
    const look = markLook(legend, row.index);
    drawMark(swatch.getContext("2d")!, look, px / 2, px / 2, Math.max(4, Math.round(((px - 2) * look.size) / 2.6)));
    const name = document.createElement("span");
    name.textContent = row.text;
    if (row.line.mission > 0) name.className = "goal";
    const count = document.createElement("b");
    count.textContent = row.count;
    key.append(swatch, name, count);
    // Under the missions, how many the game has not revealed yet.
    if (more && row === lastMission) noteMore();
  }
  drawOption(legend.some((l) => l.mission > 0));
}

/** The "Show all missions" box under the key, shown while there are missions to list. */
function drawOption(missions: boolean): void {
  const box = document.getElementById("allmissions") as HTMLInputElement | null;
  if (!box) return;
  (box.parentElement as HTMLElement).hidden = !missions;
  box.checked = allMissions;
}

const option = document.getElementById("allmissions") as HTMLInputElement | null;
if (option) {
  option.addEventListener("change", () => {
    allMissions = option.checked;
    changedAt = Date.now();
    if (lastMap) drawMap(lastMap);
    void fetch(`/companion/option?allMissions=${allMissions ? 1 : 0}`).catch(() => {});
  });
}

async function tick(): Promise<void> {
  try {
    const panels = (await (await fetch("/companion/panels")).json()) as { status: StatusView; map: LevelView; allMissions?: boolean };
    drawStatus(panels.status);
    if (Date.now() - changedAt > 1500) allMissions = panels.allMissions === true;
    lastMap = panels.map;
    drawMap(panels.map);
  } catch {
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
