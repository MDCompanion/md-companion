// Starflight's map, drawn on a canvas from the session's view: the galaxy (stars from the ROM's
// table, systems entered, lead pins, how far the fuel reaches, the route, home, the destination),
// the star system the ship is in, and a planet's surface grid. Browser only (a 2D context).
//
// `u` is how many canvas pixels one layout pixel is: the device-pixel ratio on the PC page, more on a
// second screen read at arm's length; `minText` is the smallest text in canvas pixels (0 on the PC
// page).

import { numberSystemObjects } from "../core/session/travel.ts";
import type { SessionView } from "../session.ts";
import type { SurfaceMapView } from "../surfacemap.ts";
import { ELEMENT_NAMES } from "../core/ram/trade.ts";
import {
  esc,
  PSTATE_COLOUR,
  STAR_COLOURS,
  VERDICT_COLOUR,
  pickVerdict,
  planReach,
  planRule,
  shipAt,
  shipLive,
  travelSystem,
} from "./html.ts";
import type { Ui } from "./html.ts";

export interface PinHit {
  id: string;
  x: number;
  y: number;
  px: number;
  py: number;
}
export interface MapDrawn {
  title: string;
  range: string;
  /** Lead pins drawn, in canvas pixels: the head (x, y) and the point (px, py). */
  pins: PinHit[];
  /** The system view's placing of the game's fine units, when it drew one. */
  at: ((x: number, y: number) => [number, number]) | null;
}
export interface MapUnits {
  u: number;
  minText: number;
  /** With "Second screen theme: Game": every label in the game's font at this size (canvas pixels), in capitals. */
  game?: { family: string; px: number };
}

type Ctx = CanvasRenderingContext2D;
const PIN = "#f472b6";

/** Canvas pixels for a map unit, and the two conversions. */
export function mapScale(ui: Ui, m: MapUnits): number {
  return ui.view.scale * m.u;
}
export function toScreen(cv: { width: number; height: number }, ui: Ui, m: MapUnits, x: number, y: number): [number, number] {
  const k = mapScale(ui, m);
  return [cv.width / 2 + (x - ui.view.cx) * k, cv.height / 2 - (y - ui.view.cy) * k];
}
export function toMap(cv: { width: number; height: number }, ui: Ui, m: MapUnits, px: number, py: number): [number, number] {
  const k = mapScale(ui, m);
  return [ui.view.cx + (px - cv.width / 2) / k, ui.view.cy - (py - cv.height / 2) / k];
}

/** Which view suits the moment: the surface while choosing a site or on a planet, the system inside one, else the galaxy. */
export function autoView(v: SessionView): Ui["mapView"] {
  const cls = v.state ? v.state.location.class : null;
  return v.state && (v.state.surface || cls === "surface") ? "surface" : cls === "system" ? "system" : "galaxy";
}

/** Follows the game, unless the player chose a view; a change of scene or a jump in time hands the view back to the game. */
export function pickView(v: SessionView, ui: Ui): Ui["mapView"] {
  const cls = v.state ? v.state.location.class : null;
  const jumps = v.status.jumps ?? 0;
  const jumped = jumps !== ui.lastJumps;
  if (cls !== ui.lastClass || jumped) {
    ui.lastClass = cls;
    ui.lastJumps = jumps;
    ui.mapManual = false;
    if (jumped) ui.view.follow = true;
  }
  if (!ui.mapManual) ui.mapView = autoView(v);
  return ui.mapView;
}

export function drawMap(cv: HTMLCanvasElement, v: SessionView, ui: Ui, m: MapUnits): MapDrawn {
  const ctx = capitals(cv.getContext("2d")!, !!m.game);
  pickView(v, ui);
  if (ui.mapView === "surface") return drawSurface(cv, ctx, v, m);
  if (ui.mapView === "system") return drawSystem(cv, ctx, v, ui, m);
  return drawGalaxy(cv, ctx, v, ui, m);
}

/** A planet's state in words, for the second screen (where no legend is drawn). */
const PSTATE_WORD: Record<string, string> = { landed: "landed on", scanned: "scanned", orbited: "orbited", unvisited: "not visited" };

const font = (m: MapUnits, px: number, weight = "") =>
  m.game ? `${m.game.px}px "${m.game.family}"` : `${weight ? weight + " " : ""}${Math.max(px * m.u, m.minText)}px system-ui`;

/** The game's font has capitals only: while it is in use, the canvas writes and measures text in capitals. */
function capitals(ctx: Ctx, on: boolean): Ctx {
  const c = ctx as Ctx & { plainFill?: Ctx["fillText"]; plainMeasure?: Ctx["measureText"] };
  c.plainFill ??= ctx.fillText;
  c.plainMeasure ??= ctx.measureText;
  const fill = c.plainFill,
    measure = c.plainMeasure;
  c.fillText = on ? (t, x, y, w) => fill.call(ctx, t.toUpperCase(), x, y, w) : fill;
  c.measureText = on ? (t) => measure.call(ctx, t.toUpperCase()) : measure;
  return ctx;
}

function drawGalaxy(cv: HTMLCanvasElement, ctx: Ctx, v: SessionView, ui: Ui, m: MapUnits): MapDrawn {
  const u = m.u,
    k = mapScale(ui, m),
    c = v.campaign,
    plan = c.plan;
  const at = (x: number, y: number) => toScreen(cv, ui, m, x, y);
  const g = shipLive(v);
  if (ui.view.follow && g) {
    ui.view.cx = g.x;
    ui.view.cy = g.y;
  }
  ctx.fillStyle = "#05070b";
  ctx.fillRect(0, 0, cv.width, cv.height);
  // grid every 25 units
  ctx.strokeStyle = "#141b24";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#3d4a5a";
  ctx.font = font(m, 11);
  ctx.textAlign = "left";
  for (let n = 0; n <= 250; n += 25) {
    const [x] = at(n, 0),
      [, y] = at(0, n);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, cv.height);
    ctx.stroke();
    ctx.fillText(String(n), x + 3, cv.height - 4);
    if (n <= 225) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cv.width, y);
      ctx.stroke();
      ctx.fillText(String(n), 3, y - 3);
    }
  }
  // Range: drawn under the stars in thin lines, so no star is hidden by them.
  const reach = ui.ringsOn ? planReach(v) : null;
  if (reach) {
    const [x, y] = at(reach.g.x, reach.g.y);
    ctx.lineWidth = 1.5 * u;
    if (reach.one > 0) {
      // one way: dashed
      ctx.strokeStyle = "#58a6ff88";
      ctx.setLineDash([6 * u, 5 * u]);
      ctx.beginPath();
      ctx.arc(x, y, reach.one * k, 0, 6.3);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (reach.ret) {
      // there and back home: an ellipse round ship and home
      const r = reach.ret,
        mx = (r.ship.x + r.home.x) / 2,
        my = (r.ship.y + r.home.y) / 2;
      const cc = Math.hypot(r.home.x - r.ship.x, r.home.y - r.ship.y) / 2,
        a = r.sum / 2,
        b = Math.sqrt(Math.max(0, a * a - cc * cc));
      const ang = cc ? Math.atan2(r.home.y - r.ship.y, r.home.x - r.ship.x) : 0,
        ca = Math.cos(ang),
        sa = Math.sin(ang);
      ctx.strokeStyle = "#56d36499";
      ctx.fillStyle = "#56d3640d";
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const t = (i / 96) * Math.PI * 2,
          ex = a * Math.cos(t),
          ey = b * Math.sin(t);
        const [px, py] = at(mx + ex * ca - ey * sa, my + ex * sa + ey * ca);
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.fill();
      ctx.stroke();
    }
  }
  for (const s of v.stars) {
    const [x, y] = at(s.x, s.y);
    if (x < -5 || y < -5 || x > cv.width + 5 || y > cv.height + 5) continue;
    // Beyond one-way reach a star is dimmed a little: still there, just not this trip.
    ctx.globalAlpha = reach && Math.hypot(s.x - reach.g.x, s.y - reach.g.y) > reach.one ? 0.5 : 1;
    ctx.fillStyle = STAR_COLOURS[s.starClass] || "#ccc";
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.5 * u, Math.min(4 * u, k * 0.45)), 0, 6.3);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "#56d364";
  ctx.lineWidth = 1.5 * u; // systems this playthrough has entered
  for (const s of c.visits) {
    const [x, y] = at(s.x, s.y);
    ctx.beginPath();
    ctx.arc(x, y, 6 * u, 0, 6.3);
    ctx.stroke();
  }
  // On a second screen, zoomed in far enough, known places carry their coordinates (systems
  // entered, and those an open lead points at), as long as the labels keep apart.
  if (m.minText && k * 6 >= m.minText) {
    ctx.font = font(m, 11, "600");
    ctx.textAlign = "left";
    const taken: [number, number, number, number][] = [];
    const known = [
      ...c.visits.map((s) => ({ x: s.x, y: s.y, lead: false })),
      ...c.leads.filter((l) => l.system && l.state === "new").map((l) => ({ x: l.system!.x, y: l.system!.y, lead: true })),
    ];
    const seen = new Set<string>();
    for (const p of known) {
      const key = p.x + "," + p.y;
      if (seen.has(key)) continue;
      seen.add(key);
      const [x, y] = at(p.x, p.y),
        text = p.x + "," + p.y,
        w = ctx.measureText(text).width,
        lx = x + 9 * u,
        ly = y + m.minText * 0.35;
      if (lx > cv.width || x < -w || y < 0 || y > cv.height) continue;
      const box: [number, number, number, number] = [lx - 2, ly - m.minText, lx + w + 2, ly + m.minText * 0.25];
      if (taken.some((t) => box[0] < t[2] && t[0] < box[2] && box[1] < t[3] && t[1] < box[3])) continue;
      taken.push(box);
      ctx.fillStyle = "#05070bb3";
      ctx.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
      ctx.fillStyle = p.lead ? "#f9a8d4" : "#a7f3b0";
      ctx.fillText(text, lx, ly);
    }
  }
  const sg = shipAt(v);
  // The route: ship, the stops in order, then home; dashed so it reads as a plan.
  if (plan && plan.stops.length) {
    const pts = [sg, ...plan.stops, plan.home].filter((p) => !!p);
    ctx.strokeStyle = "#e3b341aa";
    ctx.lineWidth = 1.5 * u;
    ctx.setLineDash([3 * u, 4 * u]);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = at(p.x, p.y);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = font(m, 11, "600");
    ctx.textAlign = "center";
    const big = Math.max(1, m.minText / (11 * u)); // the stop's number keeps its circle on a second screen
    plan.stops.forEach((s, i) => {
      const [x, y] = at(s.x, s.y);
      ctx.fillStyle = "#05070bcc";
      ctx.strokeStyle = "#e3b341";
      ctx.beginPath();
      ctx.arc(x + 11 * u * big, y - 11 * u * big, 7.5 * u * big, 0, 6.3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#e3b341";
      ctx.fillText(String(i + 1), x + 11 * u * big, y - 7 * u * big);
    });
    ctx.textAlign = "left";
  }
  // Home: a small house outline, so it never reads as a star.
  if (plan) {
    const [x, y] = at(plan.home.x, plan.home.y),
      s = 6 * u;
    ctx.strokeStyle = "#dfe4ec";
    ctx.lineWidth = 1.5 * u;
    ctx.beginPath();
    ctx.moveTo(x - s, y + 2 * s);
    ctx.lineTo(x - s, y + s * 0.9);
    ctx.lineTo(x, y + 0.1 * s);
    ctx.lineTo(x + s, y + s * 0.9);
    ctx.lineTo(x + s, y + 2 * s);
    ctx.closePath();
    ctx.stroke();
  }
  // Lead pins: one for each open lead, drawn as a map pin so it never reads as a star.
  const pins: PinHit[] = [];
  if (ui.pinsOn)
    for (const l of c.leads) {
      if (!l.system || (l.state !== "new" && l.id !== ui.selLead)) continue;
      const [x, y] = at(l.system.x, l.system.y);
      if (x < -20 * u || y < -40 * u || x > cv.width + 20 * u || y > cv.height + 20 * u) continue;
      const r = 6.5 * u,
        hy = y - 15 * u; // the head stands above the spot; the point is on it
      ctx.fillStyle = l.state === "new" ? PIN : "#8a93a6";
      ctx.strokeStyle = "#05070b";
      ctx.lineWidth = 1.5 * u;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - r * 0.75, hy + r * 0.55);
      ctx.arc(x, hy, r, Math.PI * 0.8, Math.PI * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#05070b";
      ctx.beginPath();
      ctx.arc(x, hy, r * 0.38, 0, 6.3);
      ctx.fill();
      if (l.id === ui.selLead) {
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2 * u;
        ctx.beginPath();
        ctx.arc(x, hy, r + 3.5 * u, 0, 6.3);
        ctx.stroke();
      }
      pins.push({ id: l.id, x, y: hy, px: x, py: y });
    }
  // The ship; where no game is running, where the log last saw it, in grey (distances are from there).
  if (sg) {
    const [x, y] = at(sg.x, sg.y);
    ctx.strokeStyle = g ? "#58a6ff" : "#8a93a6";
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.arc(x, y, 7 * u, 0, 6.3);
    ctx.moveTo(x - 12 * u, y);
    ctx.lineTo(x + 12 * u, y);
    ctx.moveTo(x, y - 12 * u);
    ctx.lineTo(x, y + 12 * u);
    ctx.stroke();
  }
  if (ui.picked) {
    const [x, y] = at(ui.picked.x, ui.picked.y),
      x2 = pickVerdict(v, ui);
    const col = x2 ? VERDICT_COLOUR[x2.kind] : "#e3b341";
    if (sg) {
      ctx.strokeStyle = col + "99";
      ctx.lineWidth = 1.5 * u;
      const [sx, sy] = at(sg.x, sg.y);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5 * u;
    ctx.strokeRect(x - 8 * u, y - 8 * u, 16 * u, 16 * u);
  }
  const R = planRule(v);
  return {
    title: "Galaxy map",
    range: reach
      ? "dashed: one way · " +
        (reach.ret ? "green: there and back home" : "home is out of reach") +
        (R.source === "assumed" && !m.minText ? " (class 1 rate assumed)" : "")
      : "",
    pins,
    at: null,
  };
}

/**
 * The system view's scale: everything fits, centred on the star, with room for labels. By the
 * straight-line distance, as each orbit ring is drawn: the larger of x and y alone would cut off
 * the ring of a planet off the axes.
 */
export function systemScale(star: { x: number; y: number }, points: { x: number; y: number }[], width: number, height: number): number {
  let reach = 600;
  for (const o of points) reach = Math.max(reach, Math.hypot(o.x - star.x, o.y - star.y));
  return Math.min(width, height) / 2 / (reach * 1.15);
}

// ---- System view: the star, its planets and the ship, from the game's own table for this system
function drawSystem(cv: HTMLCanvasElement, ctx: Ctx, v: SessionView, ui: Ui, m: MapUnits): MapDrawn {
  const u = m.u,
    loc = v.state && v.state.location;
  ctx.fillStyle = "#05070b";
  ctx.fillRect(0, 0, cv.width, cv.height);
  const title = "Star system" + (loc && loc.galaxy ? " " + loc.galaxy.x + ", " + loc.galaxy.y : "");
  const objs = loc ? loc.systemObjects : [],
    ship = loc && loc.inSystem;
  if (!loc || !objs.length) return { title, range: "shown while the ship is inside a star system", pins: [], at: null };
  const star = objs[0];
  const k = systemScale(star, ship ? [...objs, ship] : objs, cv.width, cv.height);
  const at = (x: number, y: number): [number, number] => [cv.width / 2 + (x - star.x) * k, cv.height / 2 + (y - star.y) * k];
  // Thin grey rings, as the game draws its own orbits: 1.5 map units (about 3 device pixels, 0.2 mm
  // on the Duo), 3.5 to 1 on the map's black.
  ctx.lineWidth = Math.max(2, 1.5 * u);
  ctx.strokeStyle = "#5c6675";
  for (const o of objs.slice(1)) {
    // a ring through each planet, to show its distance from the star
    const [cx, cy] = at(star.x, star.y);
    ctx.beginPath();
    ctx.arc(cx, cy, Math.hypot(o.x - star.x, o.y - star.y) * k, 0, 6.3);
    ctx.stroke();
  }
  {
    const [x, y] = at(star.x, star.y);
    ctx.fillStyle = "#ffd866";
    ctx.beginPath();
    ctx.arc(x, y, 9 * u, 0, 6.3);
    ctx.fill();
  }
  ctx.font = font(m, 13, "600");
  ctx.textAlign = "left";
  // Numbered outward from the star, by the travel log's own rule, so picture and list agree.
  const nums = numberSystemObjects(objs);
  const tsys = loc.galaxy ? travelSystem(v, loc.galaxy.x, loc.galaxy.y) : null;
  const planets = v.campaign.planets,
    states = new Map<number, string>();
  for (const o of objs.slice(1)) {
    const [x, y] = at(o.x, o.y);
    const key = loc.galaxy ? loc.galaxy.x + "," + loc.galaxy.y + ":p" + o.index : null;
    const tp =
      tsys &&
      (tsys.planets.find((p) => p.index === o.index) ||
        tsys.planets.find((p) => p.index == null && Math.hypot(p.x - o.x, p.y - o.y) < 250));
    let st: string | null = tp ? tp.state : null;
    if (!st) {
      // not in the travel log yet: from the planet log
      const entry =
        planets.find((p) => p.key === key) ||
        planets.find(
          (p) => loc.galaxy && p.system.x === loc.galaxy.x && p.system.y === loc.galaxy.y && Math.hypot(p.x - o.x, p.y - o.y) < 250,
        );
      st = !entry
        ? "unvisited"
        : entry.landings && entry.landings.length
          ? "landed"
          : Object.keys(entry.readouts).length
            ? "scanned"
            : "orbited";
    }
    ctx.fillStyle = PSTATE_COLOUR[st];
    states.set(o.index, st);
    ctx.beginPath();
    ctx.arc(x, y, 6 * u, 0, 6.3);
    ctx.fill();
    if (ui.sysPick === o.index) {
      ctx.strokeStyle = "#e3b341";
      ctx.lineWidth = 1.5 * u;
      ctx.strokeRect(x - 10 * u, y - 10 * u, 20 * u, 20 * u);
    }
    const n = nums.get(o.index);
    if (n) {
      ctx.fillStyle = "#c9d1dc";
      ctx.fillText(String(n), x + 9 * u, y + 5 * u);
    }
  }
  let info = "";
  if (ship) {
    const [x, y] = at(ship.x, ship.y),
      a = ((loc.headingDegrees || 0) * Math.PI) / 180,
      r = 11 * u;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.6, r * 0.8);
    ctx.lineTo(0, r * 0.4);
    ctx.lineTo(-r * 0.6, r * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    const target = objs.find((o) => o.index === ui.sysPick);
    if (target) {
      const [tx, ty] = at(target.x, target.y);
      ctx.strokeStyle = "#e3b34166";
      ctx.lineWidth = 1.5 * u;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      const dx = target.x - ship.x,
        dy = target.y - ship.y;
      const said = m.minText ? PSTATE_WORD[states.get(target.index) ?? ""] : "";
      info =
        "Planet " +
        (nums.get(target.index) || "?") +
        (said ? " (" + said + ")" : "") +
        ": distance " +
        Math.round(Math.hypot(dx, dy)) +
        ", bearing " +
        ((Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360) +
        "° · ";
    }
    info += loc.inOrbit ? "in orbit" : "heading " + Math.round(loc.headingDegrees || 0) + "°";
  }
  // At arm's length the line is the ship's own; the colours are the Systems panel's, which names them.
  const legend = m.minText ? "" : "planets numbered from the star · amber: landed on, blue: scanned, green: orbited, grey: not visited";
  return { title, range: [info, legend].filter(Boolean).join(" · "), pins: [], at };
}

// ---- Surface view: the planet's grid, where the ship set down and where the HUD says you are.
// Where the page companion keeps the game's own map (surfacemap.ts) the panels show that instead
// (mappanel.ts, drawSurfaceMarks below); the grid stays for the PC page and while it loads.
function drawSurface(cv: HTMLCanvasElement, ctx: Ctx, v: SessionView, m: MapUnits): MapDrawn {
  const u = m.u,
    state = v.state,
    pos = state && state.surface;
  const ref = state && (state.planet || state.lastPlanet);
  const entry = ref ? v.campaign.planets.find((p) => p.key === ref.key) || null : null;
  ctx.fillStyle = "#05070b";
  ctx.fillRect(0, 0, cv.width, cv.height);
  // Fit a 2:1 map into the panel with a margin for labels.
  const label = Math.max(11 * u, m.minText),
    mg = Math.max(28 * u, label * 2.6);
  ctx.font = font(m, 11);
  // On a second screen (big text) the grid takes all the room its labels leave, in any cell size;
  // on the PC page it keeps whole pixels a cell.
  const side = m.minText ? ctx.measureText("90N").width + 8 * u : mg,
    above = m.minText ? label * 0.8 : mg,
    below = m.minText ? label * 1.8 : mg;
  const fitK = Math.min((cv.width - 2 * side) / 128, (cv.height - above - below) / 64);
  const k = m.minText ? Math.max(1, fitK) : Math.max(1, Math.floor(fitK));
  const w = Math.round(128 * k),
    h = Math.round(64 * k),
    x0 = Math.round((cv.width - w) / 2),
    y0 = Math.round(above + (cv.height - above - below - h) / 2);
  ctx.fillStyle = "#0e141c";
  ctx.fillRect(x0, y0, w, h);
  // Grid every 30 degrees, labelled as the game labels them (every 60 where the labels would touch).
  ctx.strokeStyle = "#ffffff26";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#8593a3";
  ctx.font = font(m, 11);
  ctx.textAlign = "center";
  const sparse = w / 12 < label * 2.6;
  // Big text: label every 30, 60, 90 or 180 degrees, whichever first leaves the labels apart.
  const every = m.minText ? ([30, 60, 90, 180].find((d) => (w * d) / 360 >= ctx.measureText("120W").width * 1.3) ?? 180) : sparse ? 60 : 30;
  for (let lon = -180; lon <= 180; lon += 30) {
    const x = x0 + ((lon + 180) / 360) * w;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y0 + h);
    ctx.stroke();
    if (lon % every === 0) ctx.fillText(lon === 0 ? "0" : Math.abs(lon) + (lon < 0 ? "W" : "E"), x, y0 + h + label * 1.27);
  }
  ctx.textAlign = "right";
  for (let lat = 90; lat >= -90; lat -= 30) {
    const y = y0 + ((90 - lat) / 180) * h;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + w, y);
    ctx.stroke();
    if (h / 6 >= label * 1.1 || lat % 90 === 0)
      ctx.fillText(lat === 0 ? "0" : Math.abs(lat) + (lat > 0 ? "N" : "S"), x0 - 5 * u, y + label * 0.36);
  }
  ctx.textAlign = "left";
  const at = (cx: number, cy: number) => [x0 + (cx + 0.5) * k, y0 + (cy + 0.5) * k];
  if (entry)
    for (const l of entry.landings || []) {
      // where the ship has set down
      const [x, y] = at(l.x, l.y);
      ctx.strokeStyle = "#e3b341";
      ctx.lineWidth = 2 * u;
      ctx.strokeRect(x - 6 * u, y - 6 * u, 12 * u, 12 * u);
    }
  if (pos) {
    // where the HUD says you are
    const [x, y] = at(pos.cellX, pos.cellY);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.arc(x, y, 8 * u, 0, 6.3);
    ctx.moveTo(x - 14 * u, y);
    ctx.lineTo(x + 14 * u, y);
    ctx.moveTo(x, y - 14 * u);
    ctx.lineTo(x, y + 14 * u);
    ctx.stroke();
  }
  return { title: "Planet surface", range: surfaceInfo(v), pins: [], at: null };
}

/** The surface's line: where the HUD says you are, and how far the ship is. */
export function surfaceInfo(v: SessionView): string {
  const state = v.state,
    pos = state && state.surface;
  const ref = state && (state.planet || state.lastPlanet);
  const entry = ref ? v.campaign.planets.find((p) => p.key === ref.key) || null : null;
  const landed = state && state.location.class === "surface";
  const site = entry && entry.landings && entry.landings.length ? entry.landings[entry.landings.length - 1] : null;
  let info = pos ? pos.lat + pos.latHemisphere + " " + pos.lon + pos.lonHemisphere : "";
  if (pos && landed && site) {
    let dx = site.x - pos.cellX;
    if (dx > 64) dx -= 128;
    if (dx < -64) dx += 128; // the map wraps east-west
    const dy = site.y - pos.cellY,
      d = Math.hypot(dx, dy);
    info +=
      " · ship " +
      d.toFixed(1) +
      " cells away" +
      (d > 0.7 ? ", bearing " + ((Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360) + "°" : "");
  }
  return info;
}

/** Colours of the fixed sites by the kind the game gives them (1 to 4), of the deposits, the ship and the vehicle. */
export const SURFACE_MARKS = {
  site: ["", "#c084fc", "#38bdf8", "#facc15", "#f87171"],
  deposit: "#e3b341",
  ship: "#ffffff",
  vehicle: "#7dff9a",
  /** The scanner's ore by element slot (0-3 of the planet's four elements). */
  ore: ["#2dd4bf", "#f472b6", "#fb923c", "#cbd5e1"],
};

/**
 * The key line of the surface marks (drawSurfaceMarks): the scanner's ore, each element in its colour
 * (when `ore` is on), and the deposits, whose element the game picks only when one is mined (ROM
 * $6D3C: a random one of the planet's four); "" when neither is on the map.
 */
export function oreKeyHtml(s: SurfaceMapView, ore = true): string {
  const parts: string[] = [];
  if (ore && s.ore.length) {
    const names = s.elements.map((e, i) => '<span style="color:' + SURFACE_MARKS.ore[i] + '">■</span> ' + esc(ELEMENT_NAMES[e] ?? "?"));
    parts.push("Ore: " + names.join(" ") + " · brighter: a dig likelier to work");
  }
  if (s.deposits.length) parts.push('<span style="color:' + SURFACE_MARKS.deposit + '">■</span> Deposit: its element is found when mined');
  return parts.join(" · ");
}

/**
 * The things on the game's own surface map, over its picture (mappanel.ts, the shared art-map canvas):
 * the planet's fixed sites, the deposits the game holds, the ship and the vehicle. `place` turns world
 * pixels into canvas pixels; `unit` is the size of a mark in canvas pixels (1 to 2.5 layout units,
 * as mappanel.ts gives it).
 */
export function drawSurfaceMarks(ctx: Ctx, s: SurfaceMapView, place: (x: number, y: number) => [number, number], unit: number): void {
  const outline = (w: number) => {
    ctx.lineWidth = w;
    ctx.strokeStyle = "#05070b";
  };
  for (const o of s.ore) {
    // the scanner's ore: its 32-pixel cell in the element's colour, brighter where a dig is likelier to work
    const cell = o >> 6,
      side = s.world / 32;
    const [x0, y0] = place((cell % side) * 32, Math.floor(cell / side) * 32),
      [x1, y1] = place((cell % side) * 32 + 32, Math.floor(cell / side) * 32 + 32);
    ctx.globalAlpha = 0.3 + (0.6 * ((o >> 2) & 15)) / 15;
    ctx.fillStyle = SURFACE_MARKS.ore[o & 3];
    ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  }
  ctx.globalAlpha = 1;
  for (const d of s.deposits) {
    // the deposits: gold squares
    const [x, y] = place(d.x, d.y),
      r = unit * 0.8;
    ctx.fillStyle = SURFACE_MARKS.deposit;
    outline(Math.max(1, unit * 0.25));
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeRect(x - r, y - r, r * 2, r * 2);
  }
  for (const t of s.sites) {
    // the fixed sites: a diamond in the kind's colour
    const [x, y] = place(t.x, t.y),
      r = unit;
    ctx.fillStyle = SURFACE_MARKS.site[t.kind] || SURFACE_MARKS.site[2];
    outline(Math.max(1, unit * 0.3));
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (s.ship) {
    // the ship: a ringed dot
    const [x, y] = place(s.ship.x, s.ship.y),
      r = unit * 1.4;
    outline(Math.max(2, unit * 0.9));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.stroke();
    ctx.strokeStyle = SURFACE_MARKS.ship;
    ctx.lineWidth = Math.max(1, unit * 0.45);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.stroke();
    ctx.fillStyle = SURFACE_MARKS.ship;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.35, 0, 6.3);
    ctx.fill();
  }
  if (s.vehicle) {
    // the vehicle: an arrow along its heading
    const [x, y] = place(s.vehicle.x, s.vehicle.y),
      r = unit * 1.8;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((s.vehicle.heading * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.7, r * 0.8);
    ctx.lineTo(0, r * 0.4);
    ctx.lineTo(-r * 0.7, r * 0.8);
    ctx.closePath();
    ctx.fillStyle = SURFACE_MARKS.vehicle;
    outline(Math.max(1, unit * 0.35));
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
