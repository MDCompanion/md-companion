// The Planets panel: every star system the ship has been in, newest first, each with its planets'
// globes (the ones not visited yet faint); a tap opens the system, its planets and what the scans
// found. Page "Where is ore" is every scanned planet by what its best element sells for.

import type { TravelSystem } from "../../core/session/travel.ts";
import { esc } from "../html.ts";
import { button, chip, screenPanel, type Scene } from "./engine.ts";
import {
  INK,
  PLANET_INK,
  PLANET_WORD,
  STAR_CLASS,
  many,
  money,
  oreLeftOut,
  orePlanets,
  place,
  planetsOf,
  type PlanetFacts,
} from "./facts.ts";
import { pickPlace } from "./go.ts";
import { planetFacts } from "./map.ts";
import { pic, wholeScale } from "./pictures.ts";
import { st } from "./state.ts";
import { onTap } from "./taps.ts";

const tabs = (now: "systems" | "ore"): string =>
  `<div class="row acts tabs">${(
    [
      ["systems", "Systems"],
      ["ore", "Where is ore"],
    ] as const
  )
    .map(
      ([p, name]) =>
        `<button type="button" class="b grow${p === now ? " on" : ""}" data-do="planetsPage" data-page="${p}" aria-pressed="${p === now}">${name}</button>`,
    )
    .join("")}</div>`;

const globeOf = (s: Scene, p: PlanetFacts, units: number, cls = ""): string =>
  p.globe ? pic(s, `globe${p.globe[0]}`, `globe${p.globe[1]}`, wholeScale(s, units, 64), cls) : "";

const here = (s: Scene, t: TravelSystem): boolean => {
  const g = s.v.state?.location.galaxy;
  return !!g && s.v.state!.location.class !== "hyperspace" && place(g) === place(t);
};

function systemsHtml(s: Scene): string {
  const list = [...(s.v.campaign.travel?.systems ?? [])].sort((a, b) => Number(here(s, b)) - Number(here(s, a)) || b.lastSeq - a.lastSeq);
  if (!list.length)
    return `<div class="scroll"><b class="h">No systems yet</b><p class="dim">Each star system you fly into is kept here with its planets and what the scans found.</p></div>`;
  // With few systems there is room: each planet large, its number and state under it.
  const roomy = list.length <= 3,
    units = list.length === 1 ? 30 : 16;
  const card = (t: TravelSystem) => {
    const planets = planetsOf(s.v, s.art, t).filter((p) => !p.station);
    const seen = planets.filter((p) => p.state !== "unvisited").length;
    const globes = roomy
      ? `<span class="row wrap globes roomy">${planets
          .map(
            (p) =>
              `<span class="fig${p.state === "unvisited" ? " faint" : ""}">${globeOf(s, p, units)}<b class="h">${p.number ?? ""}</b><span style="color:${PLANET_INK[p.state]}">${p.state === "unvisited" ? "New" : PLANET_WORD[p.state]}</span></span>`,
          )
          .join("")}</span>`
      : `<span class="row wrap globes">${planets.map((p) => globeOf(s, p, 7, p.state === "unvisited" ? "faint" : "")).join("")}</span>`;
    return (
      `<button type="button" class="card" data-do="openSystem" data-key="${esc(t.key)}"><span class="row">${chip(STAR_CLASS[t.starClass ?? 12]?.[1] ?? "#ccc")}` +
      `<b class="h place grow">${place(t)}</b>${here(s, t) ? `<b class="ok">Here now</b>` : `<span class="dim">${esc(t.lastStardate ?? "")}</span>`}</span>` +
      globes +
      `<span class="dim">${planets.length ? `${seen} of ${many(planets.length, "planet")} visited` : "Planets not known yet"}</span></button>`
    );
  };
  return `<div class="scroll gap tight" data-key="systems">${list.map(card).join("")}</div>`;
}

function systemHtml(s: Scene, t: TravelSystem): string {
  const planets = planetsOf(s.v, s.art, t);
  const card = (p: PlanetFacts) => {
    const facts = p.station ? "" : planetFacts(s, p);
    return (
      `<div class="card"><div class="row">${globeOf(s, p, 12, p.state === "unvisited" ? "faint" : "")}<span class="grow stack"><b class="h">${p.name}</b>` +
      `<span style="color:${p.station ? INK.ok : PLANET_INK[p.state]}">${p.station ? "Trade, crew, repairs" : PLANET_WORD[p.state]}</span></span></div>${facts}</div>`
    );
  };
  return (
    `<div class="row">${chip(STAR_CLASS[t.starClass ?? 12]?.[1] ?? "#ccc")}<b class="h place grow">System ${place(t)}</b><span class="dim">${many(t.visits, "visit")}</span></div>` +
    `<div class="scroll gap tight" data-key="system${esc(t.key)}">${planets.map(card).join("") || `<p class="dim">Its planets are not known yet.</p>`}</div>` +
    `<div class="row acts">${button("Show on map", "systemMap", { x: t.x, y: t.y }, { cls: "go" })}${button("Back", "closeSystem")}</div>`
  );
}

function oreHtml(s: Scene): string {
  const list = orePlanets(s.v, s.art);
  const { unread, deadly } = oreLeftOut(s.v, s.art);
  const out =
    (unread ? `<p class="dim">Not listed: ${many(unread, "planet")} whose gravity you do not know. Analyse in orbit tells it.</p>` : "") +
    (deadly ? `<p class="dim">Not listed: ${many(deadly, "planet")} that would cost you the ship.</p>` : "");
  if (!list.length)
    return `<div class="scroll">${out || `<b class="h">No planet scanned yet</b><p class="dim">In orbit, choose Scan then Analyse to see ore and sale prices.</p>`}</div>`;
  // Every element of each planet with its price, the dearest first; the planets by their dearest.
  return `<div class="label row"><span class="grow">Ore, MU each</span><span class="num">Away</span></div><div class="scroll gap tight" data-key="ore">${list
    .map(
      (o) =>
        `<button type="button" class="card" data-do="systemMap" data-x="${o.system.x}" data-y="${o.system.y}"><span class="row">${globeOf(s, o.planet, 9)}` +
        `<b class="h place">${place(o.system)}</b><span class="grow dim">${o.planet.name}${o.minerals == null ? "" : `, minerals ${o.minerals}`}</span><b class="h num">${o.away == null ? "" : o.away.toFixed(0)}</b></span>` +
        `<span class="elements">${o.elements
          .map(
            (e) =>
              `<span class="row"><b class="h grow cut">${esc(e.name)}</b><b class="h lead">${e.price == null ? "?" : money(e.price)}</b></span>`,
          )
          .join("")}</span></button>`,
    )
    .join("")}${out}</div>`;
}

export function planetsHtml(s: Scene): string {
  if (st.planets === "ore") return tabs("ore") + oreHtml(s);
  const open = st.system ? s.v.campaign.travel?.systems.find((t) => t.key === st.system) : null;
  return tabs("systems") + (open ? systemHtml(s, open) : systemsHtml(s));
}

export const planetsScreen = screenPanel({ id: "systems", title: "Planets", html: planetsHtml });

onTap({
  planetsPage: (d) => {
    st.planets = d.page as "systems" | "ore";
    st.system = null;
  },
  openSystem: (d) => void (st.system = d.key!),
  closeSystem: () => void (st.system = null),
  systemMap: (d, m) => pickPlace(m, { x: Number(d.x), y: Number(d.y) }),
});
