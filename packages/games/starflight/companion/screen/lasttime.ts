// "Last time": what the session before this one came to, and what is open, shown once over any panel
// after a break and from Mission whenever asked.

import type { Recap } from "../../core/session/recap.ts";
import { esc, textOf } from "../html.ts";
import { keep, ui } from "../panelstate.ts";
import { closeRecap } from "../recapcard.ts";
import { button, type Scene } from "./engine.ts";
import { onTap } from "./taps.ts";
import { leadName, money, many } from "./facts.ts";
import { pickPlace } from "./go.ts";
import { st } from "./state.ts";

const PLACES: Record<string, string> = {
  starport: "At the starport",
  system: "In a star system",
  orbit: "In orbit",
  surface: "On a planet",
  hyperspace: "In hyperspace",
  encounter: "In an encounter",
};

function ago(ms: number): string {
  const hours = ms / 3_600_000;
  return hours < 1.5 ? "about an hour ago" : hours < 36 ? `about ${Math.round(hours)} hours ago` : `${Math.round(hours / 24)} days ago`;
}
const length = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? many(minutes, "minute") : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};
const change = (n: number, digits = 0): string =>
  `<b class="h ${n < 0 ? "bad" : "ok"}">${n < 0 ? "-" : "+"}${digits ? Math.abs(n).toFixed(digits) : money(Math.abs(n))}</b>`;

export function lastTimeHtml(s: Scene, r: Recap | null): string {
  const { v } = s,
    say = textOf(v, ui);
  const foot = `<div class="row acts">${button("Close", "closeRecap", {}, { cls: "go grow" })}${button(ui.recapAuto ? "Show after a break: on" : "Show after a break: off", "recapAuto", {}, { cls: "grow" })}</div>`;
  if (!r)
    return `<header class="head"><b class="h">Last time</b></header><div class="scroll"><p>No earlier session in this log yet. One ends after half an hour with nothing happening.</p></div>${foot}`;
  const c = r.counts;
  const figures = [
    [String(c.distinctSystems), c.distinctSystems === 1 ? "system" : "systems"],
    [String(c.landings), c.landings === 1 ? "landing" : "landings"],
    [String(c.planetsScanned), c.planetsScanned === 1 ? "scan" : "scans"],
  ].map(([n, name]) => `<div class="card mid"><b class="f">${n}</b><span class="dim">${name}</span></div>`);
  const where = `${PLACES[r.place as string] ?? "Last seen"}${r.at ? `, ${r.at.x},${r.at.y}` : ""}`;
  const changes = [
    r.balance && r.balance.end !== r.balance.start ? `${change(r.balance.end - r.balance.start)} MU` : "",
    r.fuel && Math.abs(r.fuel.end - r.fuel.start) >= 0.1 ? `${change(r.fuel.end - r.fuel.start, 1)} fuel` : "",
  ].filter(Boolean);
  const goals = v.campaign.objectives.filter((o) => o.state === "active").slice(0, 2);
  return (
    `<header class="head"><b class="h grow">Last time</b><span class="dim">${ago(r.awayMs)}</span></header><div class="scroll gap">` +
    `<div class="card"><b class="h place">${esc(where)}</b><div class="dim">${length(r.durationMs)} of play${changes.length ? "." : ""} ${changes.join(", ")}</div></div>` +
    `<div class="three">${figures.join("")}</div>` +
    (goals.length
      ? `<div class="label">What next</div>${goals.map((o) => `<button type="button" class="card" data-do="openGoal" data-id="${esc(o.id)}"><b>${esc(o.title)}</b></button>`).join("")}`
      : "") +
    (r.leads.length
      ? `<div class="label">Newest leads</div>${r.leads
          .slice(0, 3)
          .map(
            (l) =>
              `<button type="button" class="card" data-do="showLead" data-id="${esc(l.id)}"><b class="lead">${esc(leadName(l))}</b><span class="dim two">${esc(say(l.sentence ?? ""))}</span></button>`,
          )
          .join("")}`
      : "") +
    (r.lines.length
      ? `<div class="label">Last words read</div><div class="card">${r.lines.map((l) => `<div>${esc(say(l.text))}</div>`).join("")}</div>`
      : "") +
    `</div>${foot}`
  );
}

onTap({
  closeRecap: () => closeRecap(),
  recapAuto: () => {
    ui.recapAuto = !ui.recapAuto;
    keep("sfc.recapAuto", ui.recapAuto ? "1" : "0");
  },
  showLead: (d, m) => {
    closeRecap();
    const l = m.views.campaign.leads.find((x) => x.id === d.id);
    if (l?.system) pickPlace(m, l.system, l.id);
  },
  openGoal: (d, m) => {
    closeRecap();
    st.mission = "next";
    st.goal = d.id!;
    m.tools?.show("goals");
  },
});
