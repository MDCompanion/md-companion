// The Map panel: the picture on the left and the decision it is for on the right. The galaxy with
// the star picked, or the near ones not visited yet; the star system with its planets; a planet in
// orbit, with what the scans found; and a planet's surface with the way back to the ship. It follows
// the game; a button turns to another view.

import type { Point } from "../../core/session/planner.ts";
import { STARPORT_SHAPE } from "../../art.ts";
import type { SessionView } from "../../session.ts";
import { esc } from "../html.ts";
import { systemScale } from "../map.ts";
import { act, ui } from "../panelstate.ts";
import type { Mount } from "../panelstate.ts";
import { button, chip, screenPanel, type Scene } from "./engine.ts";
import { onTap } from "./taps.ts";
import {
  INK,
  ORE_INK,
  PLANET_INK,
  PLANET_WORD,
  STAR_CLASS,
  VERDICT_INK,
  cellPlace,
  element,
  many,
  money,
  nearStars,
  place,
  planetsOf,
  richness,
  tripTo,
  type PlanetFacts,
} from "./facts.ts";
import { clampZoom, drawGalaxy, galaxyPlace, penFor } from "./galaxy.ts";
import { pick } from "./go.ts";
import { pic, wholeScale } from "./pictures.ts";
import { globe, shipFromAbove, sky } from "./scenery.ts";
import { mapView, mapViews, st, type MapView } from "./state.ts";
import { drawSurface, surfaceParts } from "./surface.ts";
import { hands } from "./touch.ts";

const VIEW_NAMES: Record<MapView, string> = { galaxy: "Galaxy", system: "System", planet: "Planet", surface: "Ground" };

/** The map's views at the foot of the right-hand side, the one on show marked; none while there is only the galaxy. */
function views(s: Scene): string {
  const now = mapView(s.v),
    all = mapViews(s.v);
  return all.length > 1
    ? `<div class="row acts seg">${[...all]
        .reverse()
        .map((x) => button(VIEW_NAMES[x], "mapView", { view: x }, { cls: x === now ? "on" : "" }))
        .join("")}</div>`
    : "";
}

const split = (key: string, left: string, right: string): string =>
  `<div class="split" data-key="${key}"><div class="stage${key === "surface" ? " okcut" : ""}">${left}</div><div class="side">${right}</div></div>`;

function surfaceHtml(s: Scene): string {
  const [left, right] = surfaceParts(s);
  return split(
    "surface",
    left,
    right.replace("</div><!--views-->", views(s).replace(/^<div class="row acts seg">|<\/div>$/g, "") + "</div>"),
  );
}

function galaxyHtml(s: Scene): string {
  const camera =
    `<div class="row acts">${button("-", "zoom", { by: 0.7 }, { cls: "big" })}${button("+", "zoom", { by: 1.42 }, { cls: "big" })}` +
    `${button("Ship", "toShip", {}, { cls: st.camera.follow ? "on" : "" })}</div>`;
  return split(
    "galaxy",
    `<canvas class="own" data-view="galaxy"></canvas>`,
    (ui.picked ? pickedHtml(s, ui.picked) : nearHtml(s) + camera) + views(s),
  );
}

function nearHtml(s: Scene): string {
  const stars = nearStars(s.v, 8),
    beyond = nearStars(s.v, Math.max(1, 4 - stars.length), "oneway");
  if (!stars.length && !beyond.length)
    return `<div class="scroll"><p class="dim">Tap a star for its distance and the fuel it takes.</p></div>`;
  const row = (n: (typeof stars)[number]) =>
    `<button type="button" class="card row h" data-do="pickStar" data-at="${place(n)}">${chip(STAR_CLASS[n.starClass]?.[1] ?? "#ccc")}<b class="grow ${n.leads.length ? "lead" : "place"}">${place(n)}</b>` +
    `<span class="num dim">${n.trip.distance.toFixed(0)}</span><b class="num ${n.trip.kind === "return" ? "lead" : "bad"}">${n.trip.there.toFixed(1)}</b></button>`;
  const title = (text: string, cls = "") =>
    `<div class="label row ${cls}"><span class="grow">${text}</span><span class="num">Away</span><span class="num">Fuel</span></div>`;
  return (
    `<div class="scroll gap tight" data-key="near">${stars.length ? title("New stars") + stars.map(row).join("") : `<p class="lead">Nothing new in reach there and back</p>`}` +
    (beyond.length ? title("No way back", "bad") + beyond.map(row).join("") : "") +
    "</div>"
  );
}

function pickedHtml(s: Scene, to: NonNullable<typeof ui.picked>): string {
  const { v } = s,
    trip = tripTo(v, to),
    star = v.stars.find((t) => t.x === to.x && t.y === to.y),
    planets = star ? planetsOf(v, s.art, to) : [],
    round = (s.art?.systems[place(to)] ?? []).filter(([shape]) => shape !== STARPORT_SHAPE),
    leads = v.campaign.leads.filter((l) => l.state === "new" && l.system && place(l.system) === place(to)),
    goals = v.campaign.objectives.filter((o) => o.state === "active" && o.leads.some((id) => leads.some((l) => l.id === id))),
    home = v.campaign.plan?.home,
    pilot = v.pilot?.known ? v.pilot : null;
  const globes = round.map(([shape, colour]) => pic(s, `globe${shape}`, `globe${colour}`, Math.max(1, wholeScale(s, 9, 64))));
  const seen = planets.filter((p) => p.state !== "unvisited").length;
  return (
    `<div class="scroll gap" data-key="pick${place(to)}"><div class="row">${star ? chip(STAR_CLASS[star.starClass]?.[1] ?? "#ccc") : ""}<b class="h place">${star ? "Star" : "Point"} ${place(to)}</b></div>` +
    (trip
      ? `<b class="h" style="color:${VERDICT_INK[trip.kind]}">${trip.text}</b><div class="card three"><div class="fig"><b class="f">${trip.distance.toFixed(1)}</b><span class="dim">Away</span></div>` +
        `<div class="fig"><b class="f lead">${trip.there.toFixed(1)}</b><span class="dim">Fuel</span></div>` +
        `<div class="fig"><b class="f ${trip.left < 0 ? "bad" : "ok"}">${trip.left.toFixed(1)}</b><span class="dim">Home</span></div></div>`
      : "") +
    (star
      ? `<div class="label">${globes.length ? many(globes.length, "planet") : "No planets"}${planets.length ? `, ${seen} visited` : ", not visited"}</div>`
      : "") +
    (globes.length ? `<div class="row wrap globes">${globes.join("")}</div>` : "") +
    (leads.length
      ? leads
          .map(
            (l) =>
              `<button type="button" class="card" data-do="openLead" data-id="${esc(l.id)}"><b class="lead">Lead${l.planet ? `: planet ${l.planet}` : ""}${l.site ? ` ${esc(l.site.text)}` : ""}</b></button>`,
          )
          .join("")
      : "") +
    goals.map((o) => `<p class="lead">${esc(o.title)}</p>`).join("") +
    "</div>" +
    (pilot ? button("Fly here", "fly", {}, { off: pilot.flyOff, cls: "go" }) : "") +
    `<div class="row acts fit">${button("Route", "addStop")}${home && place(home) !== place(to) && star ? button("Set home", "setHome") : ""}${button("Close", "unpick")}</div>`
  );
}

function systemHtml(s: Scene): string {
  const { v } = s,
    at = v.state!.location.galaxy!,
    pilot = v.pilot?.known ? v.pilot : null,
    planets = planetsOf(v, s.art, at),
    picked = planets.find((p) => p.index === st.planet);
  const ink = (p: PlanetFacts) => (p.station ? INK.ok : PLANET_INK[p.state]);
  const word = (p: PlanetFacts) => (p.station ? "Trade, crew, repairs" : p.state === "unvisited" ? "New" : PLANET_WORD[p.state]);
  const tile = (p: PlanetFacts) =>
    `<button type="button" class="card tile${p.station ? " port" : ""}" data-do="planet" data-index="${p.index}">` +
    (p.globe ? pic(s, `globe${p.globe[0]}`, `globe${p.globe[1]}`, wholeScale(s, 9, 64)) : "") +
    `<span class="grow"><b class="h">${p.station ? "Starport" : (p.number ?? "")}</b><span style="color:${ink(p)}">${word(p)}</span></span></button>`;
  let side: string;
  if (picked) {
    const fly = pilot?.planets.find((x) => x.index === picked.index);
    side =
      `<div class="scroll gap" data-key="planet${picked.index}"><div class="row">` +
      (picked.globe ? pic(s, `globe${picked.globe[0]}`, `globe${picked.globe[1]}`, wholeScale(s, 26, 64)) : "") +
      `<div class="grow"><b class="h">${picked.name}</b><div style="color:${ink(picked)}">${picked.station ? "Trade, crew, repairs" : PLANET_WORD[picked.state]}</div></div></div>` +
      (planetFacts(s, picked) ||
        (picked.station
          ? `<p class="dim">Fly onto it to dock.</p>`
          : `${gauges(null, null)}<p class="dim">Not scanned yet: go into orbit, then Scan.</p>`)) +
      `</div>` +
      `<div class="row acts">${fly ? button("Fly", "flyPlanet", { index: picked.index! }, { off: fly.off, cls: "go" }) : ""}${button("Back", "planet", { index: picked.index! })}</div>`;
  } else
    side =
      `<div class="label row"><span class="grow">${many(planets.filter((p) => !p.station).length, "planet")}</span><span>Tap one</span></div>` +
      `<div class="tiles" data-key="system${place(at)}">${[...planets]
        .sort((a, b) => +a.station - +b.station)
        .map(tile)
        .join("")}</div>` +
      (pilot ? `<div class="row acts">${button("Leave system", "leaveSystem", {}, { off: pilot.leaveOff })}</div>` : "");
  return split("system", `<canvas class="own" data-view="system"></canvas>`, side + views(s));
}

function drawSystem(canvas: HTMLCanvasElement, s: Scene): void {
  const pen = penFor(canvas, s),
    l = s.v.state!.location,
    objects = l.systemObjects;
  if (!pen || !objects.length) return;
  const { ctx, u } = pen,
    sun = objects[0],
    ship = l.inSystem;
  const place0 = systemPlace(canvas, s.v);
  const planets = planetsOf(s.v, s.art, l.galaxy!);
  const [cx, cy] = place0(sun);
  sky(ctx, canvas.width, canvas.height, u, l.galaxy!.x * 251 + l.galaxy!.y);
  ctx.strokeStyle = "#46548c";
  ctx.lineWidth = 2 * u;
  for (const p of planets) {
    ctx.beginPath();
    const [x, y] = place0(p);
    ctx.arc(cx, cy, Math.hypot(x - cx, y - cy), 0, 6.3);
    ctx.stroke();
  }
  const size = 46 * u;
  const starClass = s.v.stars.find((t) => place(t) === place(l.galaxy!))?.starClass ?? 12;
  if (!globe(ctx, s, [0, starClass], cx, cy, size * 1.5, 1.1)) {
    ctx.fillStyle = STAR_CLASS[starClass]?.[1] ?? "#fff";
    ctx.beginPath();
    ctx.arc(cx, cy, 30 * u, 0, 6.3);
    ctx.fill();
  }
  for (const p of planets) {
    const [x, y] = place0(p);
    if (!p.globe || !globe(ctx, s, p.globe, x, y, p.station ? size * 0.9 : size, 0.35)) {
      ctx.fillStyle = PLANET_INK[p.state];
      ctx.beginPath();
      ctx.arc(x, y, 20 * u, 0, 6.3);
      ctx.fill();
    }
    if (p.index === st.planet) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 4 * u;
      ctx.beginPath();
      ctx.arc(x, y, size * 0.8, 0, 6.3);
      ctx.stroke();
    }
    const below = y + size * 0.5 + 24 * u;
    pen.write(
      p.station ? "Starport" : String(p.number ?? ""),
      x,
      below > canvas.height - 10 * u ? y - size * 0.5 - 18 * u : below,
      p.station ? INK.ok : "#fff",
      "center",
      true,
    );
  }
  if (ship && !l.inOrbit) {
    const [x, y] = place0(ship);
    shipFromAbove(ctx, s, null, x, y, Math.max(1, Math.round(2 * u)), l.headingDegrees ?? 0);
  }
}
function systemPlace(canvas: HTMLCanvasElement, v: SessionView): (p: Point) => [number, number] {
  const l = v.state!.location,
    sun = l.systemObjects[0];
  const k = systemScale(sun, l.inSystem ? [...l.systemObjects, l.inSystem] : l.systemObjects, canvas.width, canvas.height);
  return (p) => [canvas.width / 2 + (p.x - sun.x) * k, canvas.height / 2 + (p.y - sun.y) * k];
}

/** Minerals and life on the game's own scale of 0 to 127, or question marks before a scan. */
function gauges(minerals: number | null, life: number | null): string {
  const one = (name: string, n: number | null, ink: string) =>
    `<div class="gauge"><div class="row"><span class="grow">${name}</span><b class="f" style="color:${n == null ? INK.dim : ink}">${n ?? "?"}</b></div>` +
    `<span class="bar"><i style="width:${(((n ?? 0) / 127) * 100).toFixed(1)}%;background:${ink}"></i></span></div>`;
  return `<div class="card two-up">${one("Minerals", minerals, INK.lead)}${one("Life", life, INK.ok)}</div>`;
}

/** The readouts worth a line: the game's other ones only repeat where the planet is. */
const NAMES: Record<string, string> = { ATMOSPHERE: "Air", HYDROSPHERE: "Water" };

function airAndWater(p: PlanetFacts | undefined, cls = "card"): string {
  const rows = Object.entries(NAMES).flatMap(([label, name]) => {
    const found = p?.log?.readouts[label];
    return found
      ? [`<span class="dim">${name}</span><b>${esc(found.map((t) => `${t[0]}${t.slice(1).toLowerCase()}`).join(", "))}</b>`]
      : [];
  });
  return rows.length ? `<div class="${cls} facts">${rows.join("")}</div>` : "";
}

/** What the scans found on a planet, in the game's own words, with what its elements sell for. */
export function planetFacts(s: Scene, p: PlanetFacts, pictured = false): string {
  const { v } = s,
    rich = richness(v, p.log),
    read = p.log?.readouts ?? {},
    found = read.LITHOSPHERE ? p.log?.minerals : undefined;
  return (
    (rich.minerals != null ? gauges(rich.minerals, rich.bio) : "") +
    (found
      ? `<div class="card"><div class="row dim"><span class="grow">Ore here</span><span>MU each</span></div>${found.elements
          .map((e, slot) => ({ ...element(v, e), e, slot }))
          .filter((e, i, all) => all.findIndex((x) => x.e === e.e) === i)
          .sort((a, b) => (b.price ?? 0) - (a.price ?? 0))
          .map(
            (e) =>
              `<div class="row"><i class="dot" style="background:${ORE_INK[e.slot]}"></i><b class="grow">${e.name}</b><b class="lead">${e.price == null ? "?" : money(e.price)}</b></div>`,
          )
          .join("")}</div>`
      : p.log?.minerals
        ? `<p class="dim">Analyse names the air, the water and the ore.</p>`
        : "") +
    (pictured ? "" : airAndWater(p)) +
    (p.log?.landings
      ? `<p class="ok">Landed ${many(p.log.landings, "time")}${p.log.lastLanding ? `, last at <span class="place">${cellPlace(p.log.lastLanding)}</span>` : ""}</p>`
      : "")
  );
}

/** The planet the ship is at, or was last. */
function planetHere(s: Scene): PlanetFacts | undefined {
  const { v } = s,
    ref = v.state!.planet ?? v.state!.lastPlanet;
  return ref
    ? planetsOf(v, s.art, v.state!.location.galaxy!).find((x) =>
        ref.index ? x.index === ref.index : Math.hypot(x.x - ref.x, x.y - ref.y) < 250,
      )
    : undefined;
}

function planetHtml(s: Scene): string {
  const { v } = s,
    state = v.state!,
    p = planetHere(s),
    cursor = state.location.class === "surface" ? null : state.surface;
  const left =
    `<canvas class="own" data-view="planet"></canvas>` +
    (cursor
      ? `<div class="spot"><span class="dim">Landing site</span> <b class="h place">${cursor.lat}${cursor.latHemisphere} ${cursor.lon}${cursor.lonHemisphere}</b></div>`
      : `<b class="spot" style="color:${PLANET_INK[p?.state ?? "unvisited"]}">${p?.station ? "Trade, crew, repairs" : PLANET_WORD[p?.state ?? "unvisited"]}</b>`) +
    airAndWater(p, "spot low");
  const scanned = !!p?.log?.minerals,
    analysed = !!p?.log && Object.keys(p.log.readouts).some((x) => x in NAMES || x === "LITHOSPHERE");
  const command = (id: string, cls: string) => {
    const c = v.pilot?.known ? v.pilot.commands.find((x) => x.id === id) : undefined;
    return c ? button(c.label, "command", { id }, { off: c.off, cls: `grow ${cls}` }) : "";
  };
  const orders =
    state.location.inOrbit && !p?.station
      ? `<div class="row acts">${command("scan", scanned ? "" : "go")}${command("analyse", scanned && !analysed ? "go" : "")}</div><div class="row acts">${command("logplanet", "")}${command("land", analysed ? "go" : "")}</div>`
      : "";
  return split(
    "planet",
    left,
    `<div class="scroll gap" data-key="planet${p?.index ?? ""}">${
      p?.station
        ? `<b class="h">Starport</b><p class="dim">Fly onto it to dock.</p>`
        : p && (scanned || analysed)
          ? planetFacts(s, p, true)
          : `${gauges(null, null)}<b class="h lead">Not scanned yet</b><p class="dim">Scan counts minerals and life. Analyse then names the air, the water and the ore.</p>`
    }</div>${orders}${views(s)}`,
  );
}

/** The planet as it hangs in the sky, with the ship going round it as on the game's own screen. */
function drawPlanet(canvas: HTMLCanvasElement, s: Scene): void {
  const pen = penFor(canvas, s),
    l = s.v.state!.location,
    p = planetHere(s);
  if (!pen) return;
  const { ctx, u } = pen,
    { width: w, height: h } = canvas,
    cx = w / 2,
    cy = h / 2,
    high = Math.min(w, h) * 0.6;
  sky(ctx, w, h, u, (l.galaxy?.x ?? 1) * 251 + (p?.index ?? 0));
  if (p?.globe) globe(ctx, s, p.globe, cx, cy, high, 0.45);
  if (!l.inOrbit || l.headingDegrees == null) return;
  const r = high * 0.69,
    round = ((l.headingDegrees + 90) * Math.PI) / 180;
  ctx.strokeStyle = "rgba(70,84,140,.9)";
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 6.3);
  ctx.stroke();
  shipFromAbove(ctx, s, null, cx + r * Math.sin(round), cy - r * Math.cos(round), Math.max(1, Math.round(3 * u)), l.headingDegrees);
}

const ready = new WeakSet<HTMLCanvasElement>();
function watch(canvas: HTMLCanvasElement, m: Mount): void {
  if (ready.has(canvas)) return;
  ready.add(canvas);
  new ResizeObserver(() => canvas.isConnected && m.fill()).observe(canvas);
  if (canvas.dataset.view === "galaxy") {
    const u = () => (m.size.mm * (globalThis.devicePixelRatio || 1)) / 8.13;
    hands(canvas, {
      drag(dx, dy) {
        const { k } = galaxyPlace(canvas, u());
        st.camera.follow = false;
        st.camera.x -= dx / k;
        st.camera.y += dy / k;
        m.fill();
      },
      zoom(by, x, y) {
        const before = galaxyPlace(canvas, u()).back(x, y);
        st.camera.zoom = clampZoom(st.camera.zoom * by);
        const after = galaxyPlace(canvas, u()).back(x, y);
        if (!st.camera.follow) {
          st.camera.x += before.x - after.x;
          st.camera.y += before.y - after.y;
        }
        m.fill();
      },
      tap(x, y) {
        const { at } = galaxyPlace(canvas, u());
        let best: Point | null = null,
          near = 48 * u(); // half a fingertip
        const leads = m.views.campaign.leads.filter((l) => l.state === "new" && l.system);
        // A pin stands above its place: a tap on its head counts for it.
        for (const l of leads) {
          const [px, py] = at(l.system!),
            d = Math.min(Math.hypot(px - x, py - y), Math.hypot(px - x, py - 22 * u() - y));
          if (d < near) [best, near] = [l.system!, d];
        }
        for (const t of m.views.stars) {
          const [px, py] = at(t),
            d = Math.hypot(px - x, py - y);
          if (d < near) [best, near] = [t, d];
        }
        if (best) {
          pick(m, best, leads.find((l) => place(l.system!) === place(best))?.id ?? null);
          st.show = false;
          st.camera.follow = false;
        } else ui.picked = null;
        st.say = "";
        m.fill();
      },
    });
  } else if (canvas.dataset.view === "system") {
    hands(canvas, {
      tap(x, y) {
        const v = m.views;
        if (!v.state?.location.systemObjects.length) return;
        const at = systemPlace(canvas, v);
        const hit = v.state.location.systemObjects
          .slice(1)
          .map((o) => ({ o, d: Math.hypot(at(o)[0] - x, at(o)[1] - y) }))
          .sort((a, b) => a.d - b.d)[0];
        st.planet = hit && hit.d < (70 * m.size.mm * (globalThis.devicePixelRatio || 1)) / 8.13 ? hit.o.index : null;
        m.fill();
      },
    });
  }
}

const DRAW: Partial<Record<MapView, (canvas: HTMLCanvasElement, s: Scene, m: Mount) => void>> = {
  galaxy: drawGalaxy,
  system: drawSystem,
  planet: drawPlanet,
  surface: drawSurface,
};
const HTML: Record<MapView, (s: Scene) => string> = { galaxy: galaxyHtml, system: systemHtml, planet: planetHtml, surface: surfaceHtml };

/** The Map panel's HTML for a moment (pure, for the tests). */
export const mapHtml = (s: Scene): string => HTML[mapView(s.v)](s);

export const mapScreen = screenPanel({
  id: "map",
  title: "Map",
  html: mapHtml,
  after(el, s, m) {
    const canvas = el.querySelector<HTMLCanvasElement>("canvas[data-view]");
    if (!canvas) return;
    watch(canvas, m);
    DRAW[mapView(s.v)]?.(canvas, s, m);
  },
});

/** The Map tab's name: the view on show; null before a game is in play. */
export const mapLabel = (v: SessionView): string | null =>
  v.state ? { galaxy: "Galaxy map", system: "Star system", planet: "Planet", surface: "Surface map" }[mapView(v)] : null;

onTap({
  mapView: (d) => {
    st.map = d.view as MapView;
  },
  zoom: (d) => {
    st.camera.zoom = clampZoom((st.camera.zoom || 9) * Number(d.by));
  },
  toShip: () => {
    st.camera.follow = true;
    ui.picked = null;
  },
  pickStar: (d, m) => {
    const [x, y] = d.at!.split(",").map(Number);
    pick(m, { x, y }, m.views.campaign.leads.find((l) => l.state === "new" && l.system && place(l.system) === d.at)?.id ?? null);
  },
  unpick: () => {
    ui.picked = null;
    st.camera.follow = true;
  },
  fly: () => {
    if (ui.picked) act({ on: "pilot", do: "fly", x: ui.picked.x, y: ui.picked.y, star: ui.picked.star });
  },
  stop: () => act({ on: "pilot", do: "stop" }),
  flyPlanet: (d) => act({ on: "pilot", do: "planet", index: Number(d.index) }),
  leaveSystem: () => act({ on: "pilot", do: "leave" }),
  command: (d) => act({ on: "pilot", do: "command", id: d.id }),
  addStop: () => {
    if (!ui.picked) return;
    act({ on: "plan", body: { do: "add", x: ui.picked.x, y: ui.picked.y } });
    st.say = "Added to the route in Mission.";
  },
  setHome: () => {
    if (!ui.picked) return;
    act({ on: "plan", body: { do: "home", x: ui.picked.x, y: ui.picked.y } });
    st.say = `Home is now ${place(ui.picked)}.`;
  },
  planet: (d) => {
    const index = Number(d.index);
    st.planet = st.planet === index ? null : index;
  },
  openLead: (d, m) => {
    st.mission = "leads";
    st.lead = d.id!;
    m.tools?.show("goals");
  },
});
