// The one line over every panel: where the game is on the left, the fuel (or the starport's balance,
// or the vehicle's fuel on a planet) on the right. An answer to the last tap takes the left side
// until the next one; while the pilot works, what it is doing and its Stop button do.

import { homeWarning, shipFuel } from "../html.ts";
import { ui } from "../panelstate.ts";
import { button, type Scene } from "./engine.ts";
import { esc } from "../html.ts";
import { money, moment, tripTo, wayBack, whereText } from "./facts.ts";
import { st } from "./state.ts";

function figure(s: Scene): string {
  const { v } = s,
    m = moment(v),
    vehicle = v.state?.vehicle;
  const read = (name: string, value: string, lamp: string) =>
    `<i class="lamp ${lamp}"></i><span class="plate">${name}</span><b class="h lcd">${value}</b>`;
  if (m === "starport" && v.state?.ship) return read("MU", money(v.state.ship.balance), "lead");
  if (m === "surface" && vehicle) {
    const back = wayBack(v)?.state ?? "ok";
    return read("Vehicle", `${Math.round(vehicle.fuel)}%`, back === "ok" ? "ok" : back === "soon" ? "lead" : "bad");
  }
  const fuel = shipFuel(v);
  if (fuel == null) return "";
  const home = v.campaign.plan && m === "space" ? tripTo(v, v.campaign.plan.home) : null;
  return read("Fuel", fuel.toFixed(1), fuel < 5 || home?.kind === "out" ? "bad" : "ok");
}

export function headHtml(s: Scene, panel: string): string {
  const { v } = s,
    pilot = v.pilot;
  if (pilot?.state === "working")
    return `<header class="head busy"><span class="lcd say grow">${esc(pilot.text)}</span>${button("Stop", "stop", {}, { cls: "go" })}</header>`;
  // In a fight the way home can wait.
  const warn = !st.say && moment(v) !== "meeting" && homeWarning(v, ui) ? "Not enough fuel to get home" : "";
  const left = st.say
    ? `<span class="lcd say grow">${esc(st.say)}</span>`
    : warn
      ? `<b class="lcd warn grow">${warn}</b>`
      : `<b class="h lcd grow cut">${esc(whereText(v, s.art))}</b>`;
  const switchView = panel === "fight" ? button(st.fightOrders ? "Fight" : "Bridge", "fightOrders") : "";
  return `<header class="head">${left}${switchView}${st.say ? "" : figure(s)}</header>`;
}
