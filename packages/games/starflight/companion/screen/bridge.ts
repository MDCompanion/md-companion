// The Bridge panel: the view outside over the crew's stations, and at each station who is there, how
// they are and every order they can be given, all on one page (the game has them behind a list of
// stations and a list of orders). In the starport it is the corridor's five doors instead. Orders
// are pressed on the game's own menus (../../pilot.ts).

import { SKILLS } from "../../core/ram/map-rev01.ts";
import { esc, nameOf } from "../html.ts";
import { act, keep, ui } from "../panelstate.ts";
import { button, screenPanel, type Scene } from "./engine.ts";
import { onTap } from "./taps.ts";
import { many, moment, money } from "./facts.ts";
import { penFor } from "./galaxy.ts";
import { pic, wholeScale } from "./pictures.ts";
import { drawWindow } from "./scenery.ts";

const STATIONS = ["Science", "Navigator", "Engineer", "Comms", "Doctor"] as const;

function corridorHtml(s: Scene): string {
  const { v } = s,
    pilot = v.pilot!,
    ship = v.state?.ship,
    k = wholeScale(s, 18, 24);
  const news: Record<string, string> = {
    operations: "Notices and orders",
    personnel: v.state?.crew.length ? many(v.state.crew.length, "crew member") : "No crew yet",
    shipyard: ship?.engineClass ? `Engines class ${ship.engineClass}` : "Name and fit the ship",
    trade: v.state?.trade?.value ? `Hold: ${money(v.state.trade.value)} MU` : "Buy and sell",
    dock: ship ? `To the ship, fuel ${ship.fuel.toFixed(1)}` : "To the ship",
  };
  const doors = pilot.doors.map(
    (d) =>
      `<button type="button" class="card door ${d.id}${d.off ? " faint" : ""}" data-do="${d.off ? "why" : "door"}" data-id="${d.id}" data-why="${esc(d.off)}">` +
      (d.id === "dock" ? pic(s, "ship0", "starport", wholeScale(s, 25, 32)) : pic(s, d.id, "starport", k)) +
      `<span class="sign"><b class="h">${esc(d.id === "shipyard" ? "Ship config" : d.label)}</b><span class="dim">${news[d.id] ?? ""}</span></span></button>`,
  );
  return (
    `<div class="doors">${doors.join("")}</div>` +
    `<div class="row foot"><span class="grow dim">Tap a door: the crew walks there</span>${button(`Walk: ${ui.roomsFast ? "fast" : "normal"}`, "walk")}</div>`
  );
}

/** One station as a row: who is at it and how they are on the left, every order it gives on the right. */
function stationHtml(s: Scene, i: number, waiting: boolean): string {
  const { v } = s,
    who = v.state?.crew.find((c) => c.slot === v.state!.posts[i]);
  const orders = (v.pilot?.known ? v.pilot.commands : []).filter((c) => c.station === i);
  return (
    `<div class="station"><div class="who">` +
    (who
      ? `<div class="row"><b class="h grow">${STATIONS[i]}</b><b class="${who.vitality < 50 ? "bad" : "ok"}">${who.vitality}%</b></div>` +
        `<div class="row"><span class="cut grow dim">${esc(nameOf(ui, who.name))}</span><span class="dim">Skill</span><b>${who.skills[SKILLS[i]]}</b></div>`
      : `<b class="h">${STATIONS[i]}</b><b class="bad">Nobody here</b>`) +
    `</div><div class="orders${waiting ? " faint" : ""}">${orders.map((c) => button(esc(c.label), "command", { id: c.id }, { off: c.off })).join("")}</div></div>`
  );
}

export function bridgeHtml(s: Scene): string {
  const { v } = s,
    pilot = v.pilot;
  if (!v.state?.ship) return `<p class="dim">The crew and the orders you can give them show here once a game is under way.</p>`;
  if (pilot?.known && (pilot.corridor || pilot.going)) return corridorHtml(s);
  const offs = new Set(pilot?.known ? pilot.commands.map((c) => c.off) : []);
  const one = offs.size === 1 ? [...offs][0] : "";
  const m = moment(v);
  const note = !pilot
    ? "Orders work on the page that is playing"
    : !pilot.known
      ? "Orders work with the verified copies of the game only"
      : m === "surface" || m === "starport"
        ? "Orders wait until the ship flies"
        : one && one !== "busy"
          ? `Orders wait: ${one}`
          : "";
  return (
    `<div class="stage window"><canvas class="own" data-view="window"></canvas>${note ? `<span class="spot lead">${esc(note)}</span>` : ""}</div>` +
    `<div class="stations">${STATIONS.map((_, i) => stationHtml(s, i, !!one)).join("")}</div>`
  );
}

export function paintBridge(el: HTMLElement, s: Scene): void {
  const canvas = el.querySelector<HTMLCanvasElement>('canvas[data-view="window"]'),
    pen = canvas && penFor(canvas, s);
  if (pen) drawWindow(pen, s, canvas.width, canvas.height);
}

export const bridgeScreen = screenPanel({
  id: "bridge",
  title: "Bridge",
  html: bridgeHtml,
  after: paintBridge,
});

onTap({
  door: (d) => act({ on: "pilot", do: "door", id: d.id, fast: ui.roomsFast }),
  walk: () => {
    ui.roomsFast = !ui.roomsFast;
    keep("sfc.rooms", ui.roomsFast ? "fast" : "normal");
  },
});
