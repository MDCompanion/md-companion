// The Map panel on a planet's surface: the ground round the vehicle in the game's own tiles, with
// how far the fuel goes there and back to the ship, the ruins and things to pick up in their own
// pictures, the ore; beside it the way back, the cargo and what this planet's elements sell for.

import { ArtMapCanvas } from "../../../shared/artmappanel.ts";
import { surfacePlanet } from "../../surfacemap.ts";
import type { SurfaceMapView } from "../../surfacemap.ts";
import { SURFACE_MARKS } from "../map.ts";
import type { Mount } from "../panelstate.ts";
import { oreOnMap } from "../paneltext.ts";
import { surfacePicture } from "../surfacepicture.ts";
import { bar, button, type Scene } from "./engine.ts";
import { INK, ORE_INK, SQUARE_DEGREES, VEHICLE_BURN, compass, element, money, sitesToSee, surfacePlace, wayBack } from "./facts.ts";
import { pic, picture, wholeScale } from "./pictures.ts";
import { thereAndBack } from "./scenery.ts";
import { st } from "./state.ts";
import { onTap } from "./taps.ts";

/** How much nearer than the whole planet the map starts: a tank takes the vehicle about a seventh of the way round. */
const NEAR = 2.6;

const arrow = (bearing: number): string => `<i class="needle" style="transform:rotate(${bearing}deg)"></i>`;

/** The map and the column beside it. */
export function surfaceParts(s: Scene): [left: string, right: string] {
  const { v } = s,
    m = v.surfaceMap!,
    back = wayBack(v),
    car = v.state?.vehicle;
  const ink = back ? (back.state === "ok" ? "ok" : back.state === "soon" ? "lead" : "bad") : "";
  const ship = !back
    ? ""
    : back.squares < 1
      ? `<div class="row">${pic(s, "ship4", "starport", wholeScale(s, 8, 32))}<b class="h ok">At the ship</b></div>`
      : `<div class="row">${arrow(back.bearing)}<b class="f">${Math.round(back.squares * SQUARE_DEGREES)}</b><span class="grow">degrees ${compass(back.bearing)} to the ship</span></div>` +
        `<b class="h ${ink}">${back.state === "now" ? "Turn back now" : `${Math.min(999, Math.round(back.needs))}% gets you back`}</b>` +
        `<div class="fuelbar">${bar(back.left, 0, 0, ink === "ok" ? "" : ink === "lead" ? "fair" : "bad")}<i style="left:${Math.min(100, back.needs).toFixed(1)}%"></i></div>`;
  const full = !!car && car.room > 0 && car.cargo >= car.room;
  const cargo = car
    ? `<div class="card"><div class="row"><b class="grow">Cargo</b><b class="${full ? "bad" : ""}">${full ? "Full" : `${car.cargo.toFixed(1)} of ${car.room}`}</b></div>${bar((car.cargo / (car.room || 1)) * 100, 0, 0, full ? "bad" : "plain")}</div>`
    : "";
  const see = sitesToSee(m)
    .slice(0, 3)
    .map(
      (x) =>
        `<div class="card row">${pic(s, `site${x.kind}`, "site", wholeScale(s, 7, 16))}<b class="grow lead">${x.name}</b><b>${x.away}</b>${arrow(x.bearing)}</div>`,
    );
  const ore = m.elements
    .map((e, slot) => ({ e, slot, ...element(v, e) }))
    .filter((x, i, all) => all.findIndex((y) => y.e === x.e) === i)
    .sort((a, b) => (b.price ?? 0) - (a.price ?? 0))
    .map(
      (x) =>
        `<button type="button" class="card ore${st.oreOff.has(x.e) ? " faint" : ""}" data-do="ore" data-e="${x.e}" aria-pressed="${!st.oreOff.has(x.e)}" style="border-left-color:${ORE_INK[x.slot]}"><b class="cut">${x.name}</b><span class="lead">${x.price == null ? "" : money(x.price)}</span></button>`,
    );
  return [
    `<canvas class="art okcut" data-view="surface"></canvas>${m.vehicle ? `<b class="spot place">${surfacePlace(m.world, m.vehicle)}</b>` : ""}`,
    `<div class="scroll gap" data-key="surface">${ship ? `<div class="card">${ship}</div>` : ""}${cargo}` +
      (see.length ? `<div class="label">Worth a visit</div>${see.join("")}` : "") +
      (ore.length && oreOnMap() ? `<div class="label">Ore, MU each</div><div class="ores">${ore.join("")}</div>` : "") +
      `</div><div class="row acts">${button(st.whole ? "Near" : "All", "whole")}</div><!--views-->`,
  ];
}

const arts = new WeakMap<HTMLCanvasElement, ArtMapCanvas>();

export function drawSurface(canvas: HTMLCanvasElement, s: Scene, m: Mount): void {
  const view = s.v.surfaceMap!,
    box = canvas.parentElement!;
  if (!arts.has(canvas)) {
    arts.set(canvas, new ArtMapCanvas(canvas, { cover: NEAR }));
    st.whole = false;
  }
  m.art = arts.get(canvas);
  const source = surfacePicture(view, m.tools);
  if (!source || !box.clientWidth || !box.clientHeight) return;
  const perPixel = view.world / source.width;
  const shown: SurfaceMapView = { ...view, ore: oreOnMap() ? view.ore.filter((o) => !st.oreOff.has(view.elements[o & 3])) : [] };
  m.art!.update({
    areaKey: surfacePlanet(view.key),
    picture: source,
    viewW: box.clientWidth,
    viewH: box.clientHeight,
    target: view.vehicle ? { x: view.vehicle.x / perPixel, y: view.vehicle.y / perPixel } : null,
    holdMs: 6000,
    wrapX: true,
    overlay: (o) => {
      const u = (s.size.mm * o.dpr) / 8.13,
        w = o.toCanvas(o.mapW, 0).x - o.toCanvas(0, 0).x,
        copies = w > 0 ? Math.ceil(o.ctx.canvas.width / w) + 1 : 0;
      for (let k = -copies; k <= copies; k++) {
        const left = o.toCanvas(0, 0).x + k * w;
        if (left > o.ctx.canvas.width || left + w < 0) continue;
        const at = (x: number, y: number): [number, number] => {
          const p = o.toCanvas(x / perPixel, y / perPixel);
          return [Math.round(p.x + k * w), Math.round(p.y)];
        };
        marks(o.ctx, s, shown, at, w / view.world, u);
      }
    },
  });
}

/** Everything over the ground; `k` is canvas pixels to a pixel of the planet. */
function marks(
  ctx: CanvasRenderingContext2D,
  s: Scene,
  m: SurfaceMapView,
  at: (x: number, y: number) => [number, number],
  k: number,
  u: number,
): void {
  const side = m.world / 32;
  for (const o of m.ore) {
    // The scanner's ore: its square in the element's colour, stronger where a dig is likelier to work.
    const cell = o >> 6,
      [x, y] = at((cell % side) * 32, Math.floor(cell / side) * 32),
      size = Math.max(2, Math.ceil(32 * k));
    ctx.globalAlpha = 0.35 + (0.6 * ((o >> 2) & 15)) / 15;
    ctx.fillStyle = ORE_INK[o & 3];
    ctx.fillRect(x, y, size, size);
  }
  ctx.globalAlpha = 1;
  if (m.ship && m.vehicle) {
    const fuel = s.v.state?.vehicle?.fuel ?? 0,
      half = m.world / 2,
      near = (to: number, from: number) => from + ((((to - from + half) % m.world) + m.world) % m.world) - half;
    const [vx, vy] = at(m.vehicle.x, m.vehicle.y),
      [hx, hy] = at(near(m.ship.x, m.vehicle.x), near(m.ship.y, m.vehicle.y));
    thereAndBack(ctx, { x: vx, y: vy }, { x: hx, y: hy }, (fuel / (m.burn ?? VEHICLE_BURN)) * 32 * k, u);
    const css = getComputedStyle(ctx.canvas);
    ctx.font = `${Math.round(Number.parseFloat(css.fontSize) * (ctx.canvas.width / (ctx.canvas.clientWidth || 1)))}px ${css.fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const text = css.textTransform === "uppercase" ? "ROUND TRIP" : "Round trip",
      high = (vy + hy) / 2 - ((fuel / (m.burn ?? VEHICLE_BURN)) * 32 * k) / 2,
      wide = ctx.measureText(text).width + 12 * u;
    ctx.fillStyle = "rgba(0,0,0,.75)";
    ctx.fillRect((vx + hx) / 2 - wide / 2, high - 16 * u, wide, 32 * u);
    ctx.fillStyle = INK.ok;
    ctx.fillText(text, Math.round((vx + hx) / 2), Math.round(high));
  }
  for (const d of m.deposits) {
    const [x, y] = at(d.x, d.y),
      r = 8 * u;
    ctx.fillStyle = "#05070b";
    ctx.fillRect(x - r - 3 * u, y - r - 3 * u, r * 2 + 6 * u, r * 2 + 6 * u);
    ctx.fillStyle = SURFACE_MARKS.deposit;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const small = Math.max(1, Math.round(u)),
    large = Math.max(1, Math.round(3 * u));
  ctx.imageSmoothingEnabled = false;
  for (const t of [...m.sites].sort((a, b) => +a.says - +b.says)) {
    const source = picture(s.art, `site${t.kind}`, "site"),
      [x, y] = at(t.x, t.y),
      size = 16 * (t.says ? large : small);
    if (!source) continue;
    if (t.says) ring(ctx, x, y, size * 0.72, INK.lead, u);
    ctx.drawImage(source, x - size / 2, y - size / 2, size, size);
  }
  if (m.ship) {
    const [x, y] = at(m.ship.x, m.ship.y),
      source = picture(s.art, "ship4", "starport"),
      size = 32 * Math.max(1, Math.round(2 * u));
    ring(ctx, x, y, size * 0.5, INK.home, u);
    if (source) ctx.drawImage(source, x - size / 2, y - size / 2, size, size);
  }
  if (m.vehicle) {
    const [x, y] = at(m.vehicle.x, m.vehicle.y),
      r = 22 * u;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((m.vehicle.heading * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.72, r * 0.8);
    ctx.lineTo(0, r * 0.42);
    ctx.lineTo(-r * 0.72, r * 0.8);
    ctx.closePath();
    ctx.lineWidth = 7 * u;
    ctx.strokeStyle = "#05070b";
    ctx.stroke();
    ctx.fillStyle = SURFACE_MARKS.vehicle;
    ctx.fill();
    ctx.restore();
  }
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, ink: string, u: number): void {
  ctx.fillStyle = "rgba(0,0,0,.6)";
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3 * u;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 6.3);
  ctx.fill();
  ctx.stroke();
}

onTap({
  ore: (d) => {
    const e = Number(d.e);
    if (!st.oreOff.delete(e)) st.oreOff.add(e);
  },
  whole: (_d, m) => {
    st.whole = !st.whole;
    m.art?.zoomTo(st.whole ? "all" : "default");
  },
});
