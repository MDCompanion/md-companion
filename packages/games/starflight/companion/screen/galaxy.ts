// The galaxy map's picture: every star in its colour, the systems you have been in, the leads, how
// far the fuel goes, the route, home, and the ship. Browser only.

import type { Point } from "../../core/session/planner.ts";
import { planReach, shipAt, shipLive } from "../html.ts";
import { ui } from "../panelstate.ts";
import type { Scene } from "./engine.ts";
import { INK, STAR_CLASS, VERDICT_INK, place, tripTo } from "./facts.ts";
import { shipFromAbove, thereAndBack } from "./scenery.ts";
import { st } from "./state.ts";

/** The zoom that shows all the fuel reaches, within these: a fair stretch of sky when it reaches little or very far. */
const OPENING: [number, number] = [7, 13];
/** The chart's size in the game's coordinates. */
const GALAXY = { x: 250, y: 220 };
const GRID = "#1c2450";
const GRID_INK = "#6f7fb8";
/** The smallest and largest zoom, in map pixels of the Duo's bottom screen to a map unit. */
export const ZOOMS: [number, number] = [3.4, 48];
export const clampZoom = (z: number): number => Math.max(ZOOMS[0], Math.min(ZOOMS[1], z));

export interface Pen {
  ctx: CanvasRenderingContext2D;
  /** Device pixels to one pixel of the Duo's bottom screen: 1 there. */
  u: number;
  /** Writes in the panel's own small letters; `box` darkens what is behind. */
  write(text: string, x: number, y: number, colour: string, align?: CanvasTextAlign, box?: boolean): { width: number; height: number };
}

/** Sizes a canvas to its box and gives it a pen in the panel's letters. */
export function penFor(canvas: HTMLCanvasElement, s: Scene): Pen | null {
  const r = canvas.getBoundingClientRect(),
    w = Math.round(r.width * s.dpr),
    h = Math.round(r.height * s.dpr);
  const ctx = w && h ? canvas.getContext("2d") : null;
  if (!ctx) return null;
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  const css = getComputedStyle(canvas),
    px = Math.round(Number.parseFloat(css.fontSize) * s.dpr),
    capitals = css.textTransform === "uppercase";
  ctx.font = `${px}px ${css.fontFamily}`;
  ctx.textBaseline = "middle";
  const u = (s.size.mm * s.dpr) / 8.13;
  return {
    ctx,
    u,
    write(text, x, y, colour, align = "left", box = false) {
      const t = capitals ? text.toUpperCase() : text,
        width = ctx.measureText(t).width;
      if (box) {
        ctx.fillStyle = "rgba(0,0,0,.78)";
        ctx.fillRect(
          x - (align === "center" ? width / 2 : align === "right" ? width : 0) - 4 * u,
          y - px / 2 - 2 * u,
          width + 8 * u,
          px + 3 * u,
        );
      }
      ctx.fillStyle = colour;
      ctx.textAlign = align;
      ctx.fillText(t, Math.round(x), Math.round(y));
      return { width, height: px };
    },
  };
}

/** A star as the game draws one: a block with four short arms. */
export function star(ctx: CanvasRenderingContext2D, x: number, y: number, p: number, colour: string): void {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, p * 5);
  glow.addColorStop(0, `${colour}77`);
  glow.addColorStop(1, `${colour}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(x - p * 5, y - p * 5, p * 10, p * 10);
  ctx.fillStyle = colour;
  const b = (dx: number, dy: number, w: number, h: number) =>
    ctx.fillRect(Math.round(x + (dx - 0.5) * p), Math.round(y + (dy - 0.5) * p), Math.ceil(w * p), Math.ceil(h * p));
  b(-1, -1, 3, 3);
  ctx.globalAlpha *= 0.55;
  b(-2, 0, 5, 1);
  b(0, -2, 1, 5);
  ctx.globalAlpha /= 0.55;
}

/** A lead's mark: a pin whose point is on the place. */
function pin(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, on: boolean): void {
  const r = 9 * u;
  ctx.fillStyle = INK.lead;
  ctx.strokeStyle = on ? "#fff" : "#000";
  ctx.lineWidth = (on ? 4 : 3) * u;
  ctx.beginPath();
  ctx.moveTo(x, y - 6 * u);
  ctx.lineTo(x - r, y - 20 * u);
  ctx.arc(x, y - 24 * u, r, Math.PI * 0.85, Math.PI * 0.15);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.fillStyle = "#000";
  ctx.fillRect(x - 2 * u, y - 29 * u, 4 * u, 7 * u);
  ctx.fillRect(x - 2 * u, y - 20 * u, 4 * u, 3 * u);
}

let headed = 0;
let wasAt: Point | null = null;

export interface GalaxyPlace {
  at(p: Point): [number, number];
  back(x: number, y: number): Point;
  k: number;
}
export function galaxyPlace(canvas: HTMLCanvasElement, u: number): GalaxyPlace {
  const c = st.camera,
    k = c.zoom * u;
  return {
    k,
    at: (p) => [canvas.width / 2 + (p.x - c.x) * k, canvas.height / 2 - (p.y - c.y) * k],
    back: (x, y) => ({ x: c.x + (x - canvas.width / 2) / k, y: c.y - (y - canvas.height / 2) / k }),
  };
}

/** Moves the camera: to the ship while it follows, or so that the ship and the place picked are both in sight. */
function aim(canvas: HTMLCanvasElement, ship: Point | null, reach: number | null, u: number): void {
  const c = st.camera,
    to = ui.picked;
  if (st.show && to) {
    st.show = false;
    c.follow = false;
    const from = ship ?? to;
    c.x = (from.x + to.x) / 2;
    c.y = (from.y + to.y) / 2;
    const room = (pixels: number, span: number) => (pixels / u - 150) / Math.max(span, 1);
    c.zoom = clampZoom(Math.min(16, room(canvas.width, Math.abs(from.x - to.x)), room(canvas.height, Math.abs(from.y - to.y))));
  } else if (c.follow && ship) [c.x, c.y] = [ship.x, ship.y];
  if (!c.zoom) c.zoom = Math.max(OPENING[0], Math.min(OPENING[1], Math.min(canvas.width, canvas.height) / u / 2 / ((reach ?? 30) + 2)));
}

export function drawGalaxy(canvas: HTMLCanvasElement, s: Scene): void {
  const pen = penFor(canvas, s);
  if (!pen) return;
  const { ctx, u } = pen,
    { v } = s,
    c = v.campaign,
    live = shipLive(v),
    ship = shipAt(v);
  const reach = planReach(v);
  aim(canvas, ship, reach?.one ?? null, u);
  const { at, k } = galaxyPlace(canvas, u);
  const seen = (x: number, y: number, by = 0) => x > -by && y > -by && x < canvas.width + by && y < canvas.height + by;
  // Every name keeps clear of the ship, Home and the other names: it goes right of its place, else
  // left of it, else it is left out (the lists beside the map name every place too).
  const taken: [number, number, number, number][] = [];
  const free = (box: [number, number, number, number]) =>
    !taken.some((t) => box[0] < t[2] && t[0] < box[2] && box[1] < t[3] && t[1] < box[3]);
  const keep = (x0: number, y0: number, x1: number, y1: number) => void taken.push([x0, y0, x1, y1]);
  const label = (text: string, x: number, y: number, colour: string, centre = false, gap = 24 * u): boolean => {
    const w = text.length * 24 * u;
    const tries = centre ? [x - w / 2] : [x + gap, x - gap - w];
    for (const left of tries) {
      const box: [number, number, number, number] = [left, y - 16 * u, left + w, y + 16 * u];
      if (!seen(left, y) || !seen(left + w, y) || !free(box)) continue;
      taken.push(box);
      pen.write(text, centre ? x : left, y, colour, centre ? "center" : "left", true);
      return true;
    }
    return false;
  };
  if (ship) {
    const [x, y] = at(ship);
    keep(x - 40 * u, y - 40 * u, x + 40 * u, y + 40 * u);
  }
  if (c.plan) {
    const [x, y] = at(c.plan.home);
    keep(x - 24 * u, y - 24 * u, x + 24 * u, y + 24 * u);
    keep(x - 52 * u, y + 24 * u, x + 52 * u, y + 56 * u);
  }
  // A lead's pin stands above its star.
  for (const l of c.leads) {
    if (!l.system || l.state !== "new") continue;
    const [x, y] = at(l.system);
    keep(x - 14 * u, y - 44 * u, x + 14 * u, y + 6 * u);
  }

  // The chart's own grid, its numbers along the foot and the left side.
  const [west, north] = at({ x: 0, y: GALAXY.y }),
    [east, south] = at({ x: GALAXY.x, y: 0 });
  const step = k / u >= 9 ? 10 : k / u >= 4.5 ? 20 : 50,
    line = Math.max(1, Math.round(u));
  ctx.fillStyle = GRID;
  for (let x = 0; x <= GALAXY.x; x += step) ctx.fillRect(Math.round(at({ x, y: 0 })[0]), north, line, south - north);
  for (let y = 0; y <= GALAXY.y; y += step) ctx.fillRect(west, Math.round(at({ x: 0, y })[1]), east - west, line);
  // How far the fuel goes: filled, there and back home; dashed, one way.
  if (reach && reach.one > 0) {
    const [x, y] = at(reach.g);
    if (reach.ret) {
      const [ax, ay] = at(reach.ret.ship),
        [bx, by] = at(reach.ret.home);
      thereAndBack(ctx, { x: ax, y: ay }, { x: bx, y: by }, reach.ret.sum * k, u);
      ctx.fillStyle = "rgba(80,220,130,.13)";
      ctx.fill();
      const high = (ay + by) / 2 - (reach.ret.sum * k) / 2;
      if (high > 24 * u) label("Round trip", (ax + bx) / 2, high, INK.ok, true);
    }
    ctx.strokeStyle = INK.lead;
    ctx.lineWidth = 2 * u;
    ctx.setLineDash([12 * u, 10 * u]);
    ctx.beginPath();
    ctx.arc(x, y, reach.one * k, 0, 6.3);
    ctx.stroke();
    ctx.setLineDash([]);
    if (y - reach.one * k > 24 * u) label("One way", x, y - reach.one * k, INK.lead, true);
  }

  const been = new Set(c.visits.map(place));
  for (const t of v.stars) {
    const [x, y] = at(t);
    if (!seen(x, y, 20 * u)) continue;
    ctx.globalAlpha = reach && Math.hypot(t.x - reach.g.x, t.y - reach.g.y) > reach.one ? 0.6 : 1;
    star(ctx, x, y, Math.max(3, Math.min(7, Math.round(k / u / 2.6))) * u, STAR_CLASS[t.starClass]?.[1] ?? "#cccccc");
    ctx.globalAlpha = 1;
    if (!been.has(place(t))) continue;
    ctx.strokeStyle = INK.ok;
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.arc(x, y, 18 * u, 0, 6.3);
    ctx.stroke();
  }

  const plan = c.plan;
  if (plan?.stops.length && ship) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3 * u;
    ctx.setLineDash([5 * u, 8 * u]);
    ctx.beginPath();
    for (const [i, p] of [ship, ...plan.stops, plan.home].entries()) ctx[i ? "lineTo" : "moveTo"](...at(p));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (ui.picked) {
    const [x, y] = at(ui.picked),
      trip = tripTo(v, ui.picked);
    ctx.strokeStyle = trip ? VERDICT_INK[trip.kind] : INK.place;
    ctx.lineWidth = 4 * u;
    if (ship) {
      ctx.beginPath();
      ctx.moveTo(...at(ship));
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    // Four corners round the place picked.
    const r = 28 * u,
      arm = 12 * u;
    ctx.strokeStyle = "#fff";
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x + sx * r, y + sy * (r - arm));
      ctx.lineTo(x + sx * r, y + sy * r);
      ctx.lineTo(x + sx * (r - arm), y + sy * r);
      ctx.stroke();
    }
    label(place(ui.picked), x, y, "#fff", false, 40 * u);
  }
  for (const l of c.leads) {
    if (!l.system || l.state !== "new") continue;
    const [x, y] = at(l.system);
    if (seen(x, y, 40 * u)) pin(ctx, x, y, u, l.id === ui.picked?.lead);
  }
  plan?.stops.forEach((p, i) => {
    const [x, y] = at(p);
    // Only the stop's number: the Route page has the places.
    label(String(i + 1), x, y, "#fff");
  });
  if (plan) {
    const [x, y] = at(plan.home);
    ctx.strokeStyle = INK.home;
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.arc(x, y, 20 * u, 0, 6.3);
    ctx.stroke();
    if (!ui.picked || place(ui.picked) !== place(plan.home)) pen.write("Home", x, y + 40 * u, INK.home, "center", true);
  }
  if (ship) {
    const [x, y] = at(ship);
    if (live) {
      if (wasAt && (wasAt.x !== live.x || wasAt.y !== live.y)) headed = (Math.atan2(live.x - wasAt.x, live.y - wasAt.y) * 180) / Math.PI;
      wasAt = live;
    }
    ctx.globalAlpha = live ? 1 : 0.5;
    shipFromAbove(ctx, s, null, x, y, Math.max(1, Math.round(2 * u)), v.state?.location.headingDegrees ?? headed);
    ctx.globalAlpha = 1;
  }
  if (k / u >= 9) {
    for (const l of c.leads) {
      if (!l.system || l.state !== "new") continue;
      const [x, y] = at(l.system);
      label(place(l.system), x, y, INK.lead);
    }
    for (const p of c.visits) {
      const [x, y] = at(p);
      label(place(p), x, y, INK.ok);
    }
  }
  const open = (x: number, y: number) => free([x - 45 * u, y - 16 * u, x + 45 * u, y + 16 * u]);
  for (let x = 0; x <= GALAXY.x; x += step) {
    const px = at({ x, y: 0 })[0];
    if (px > 90 * u && px < canvas.width - 40 * u && open(px, canvas.height - 20 * u))
      pen.write(String(x), px, canvas.height - 20 * u, GRID_INK, "center", true);
  }
  for (let y = 0; y <= GALAXY.y; y += step) {
    const py = at({ x: 0, y })[1];
    if (py > 30 * u && py < canvas.height - 60 * u && open(50 * u, py)) pen.write(String(y), 12 * u, py, GRID_INK, "left", true);
  }
}
