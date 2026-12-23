// Dune's mission map beside the game. Browser only. Read from /companion/panels.
//
// Ground the player has not uncovered is drawn dark, as the game's own shroud; the tick box
// (off by default, kept for this game) draws its kind as well. Units and buildings are only ever
// drawn on uncovered squares.
//
// A click on the map makes the camera jump there at once (jump.ts, which writes the game's memory),
// made by the player between two frames (PlayerHandle.setBetweenFrames), or refused outside the
// battlefield in play with a note.

import { DUNE_LEGEND, drawDune, duneReady } from "./draw.ts";
import type { DuneMapView } from "../panels.ts";
import { SQUARE_PIXELS } from "../panels.ts";
import { CameraJumper } from "../jump.ts";

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";
const ALL_KEY = "sfp.dune.map-all";

const all = $("all") as HTMLInputElement;
all.checked = localStorage.getItem(ALL_KEY) === "1";
all.addEventListener("change", () => {
  localStorage.setItem(ALL_KEY, all.checked ? "1" : "0");
  // Give the keyboard back to the game.
  all.blur();
});

const jumper = new CameraJumper();
let shown: { v: DuneMapView; cell: number } | null = null;

function drawMap(v: DuneMapView): void {
  const where = $("where");
  const canvas = $("map") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  if (!duneReady(v)) {
    where.textContent = "No mission";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  where.textContent = DUNE_LEGEND;
  const wrap = $("wrap");
  const cell = Math.max(3, Math.min(12, Math.floor((wrap.clientWidth - 24) / v.width)));
  canvas.width = v.width * cell;
  canvas.height = v.height * cell;
  drawDune(ctx, v, cell, all.checked);
  shown = { v, cell };
  if (jumper.note) where.textContent = jumper.note;
}

($("map") as HTMLCanvasElement).addEventListener("click", (e) => {
  if (!shown || alone) return;
  const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
  const sx = (e.clientX - r.left) / shown.cell,
    sy = (e.clientY - r.top) / shown.cell;
  jumper.note = "";
  jumper.ask((shown.v.left + sx) * SQUARE_PIXELS, (shown.v.top + sy) * SQUARE_PIXELS);
});

async function tick(): Promise<void> {
  try {
    const panels = (await (await fetch("/companion/panels")).json()) as { map: DuneMapView };
    drawMap(panels.map);
  } catch {
    $("where").textContent = "Waiting for the game";
  }
  setTimeout(() => void tick(), 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(
      el: HTMLElement,
      game: unknown,
      place?: { storagePrefix?: string; canChangeGame?: boolean },
    ): { setBetweenFrames(fn: ((machine: Parameters<CameraJumper["between"]>[0]) => void) | null): void };
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  const handle = player.mountPlayer($("gamehost"), chosen.game, chosen.place);
  // Only when a click asked for a jump does anything happen between frames.
  handle.setBetweenFrames((machine) => {
    if (jumper.waiting) jumper.between(machine);
  });
}
void tick();
