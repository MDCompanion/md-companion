// What the pictures on the panels are made of: the sky behind them, a round globe with its air, and
// the view from the bridge. Everything but the sky's dots is the game's own art. Browser only.

import type { Globe } from "../../art.ts";
import { STARPORT_SHAPE } from "../../art.ts";
import type { Point } from "../../core/session/planner.ts";
import { INK, moment, place, planetsOf } from "./facts.ts";
import type { Scene } from "./engine.ts";
import type { Pen } from "./galaxy.ts";
import { PIXEL_WIDTH, picture, shapeOf } from "./pictures.ts";

type Ctx = CanvasRenderingContext2D;

/** The same numbers every time, so that a sky stays still from one drawing to the next. */
function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A sky like the game's: grey dots, here and there a bright or a coloured one. */
export function sky(ctx: Ctx, w: number, h: number, u: number, seed = 7): void {
  const next = dice(seed),
    p = Math.max(1, Math.round(3 * u)),
    count = Math.round((w * h) / (5200 * u * u));
  for (let i = 0; i < count; i++) {
    const x = Math.floor((next() * w) / p) * p,
      y = Math.floor((next() * h) / p) * p,
      kind = next();
    ctx.fillStyle = kind > 0.97 ? "#4466cc" : kind > 0.94 ? "#cc4444" : kind > 0.78 ? "#bbbbbb" : "#5a5a5a";
    ctx.fillRect(x, y, p, p);
    if (kind <= 0.94) continue;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(x - p, y, p * 3, p);
    ctx.fillRect(x, y - p, p, p * 3);
    ctx.globalAlpha = 1;
  }
}

/** A globe `high` pixels tall with its middle at a place, as round as the game shows it; false while the art is not read. */
export function globe(ctx: Ctx, s: Scene, [shape, colour]: Globe, x: number, y: number, high: number, air = 0): boolean {
  const name = `globe${shape}`,
    palette = `globe${colour}`,
    source = picture(s.art, name, palette),
    box = shapeOf(s.art, name, palette);
  if (!source || !box) return false;
  if (air && shape !== STARPORT_SHAPE) {
    const far = (high / 2) * (1 + air),
      glow = ctx.createRadialGradient(x, y, high * 0.46, x, y, far);
    glow.addColorStop(0, `${box.tint}99`);
    glow.addColorStop(0.35, `${box.tint}33`);
    glow.addColorStop(1, `${box.tint}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(x - far, y - far, far * 2, far * 2);
  }
  const k = high / box.height,
    wide = box.width * k * PIXEL_WIDTH;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    source,
    box.x,
    box.y,
    box.width,
    box.height,
    Math.round(x - wide / 2),
    Math.round(y - high / 2),
    Math.round(wide),
    Math.round(high),
  );
  return true;
}

/** A ship from above, ours or another race's, turned `degrees` from up, clockwise. `set` is null for our own. */
export function shipFromAbove(ctx: Ctx, s: Scene, set: number | null, x: number, y: number, k: number, degrees: number): void {
  let name: string, flipX: number, flipY: number;
  if (set == null) {
    // Five pictures from right to up, turned into sixteen headings by mirroring.
    const step = ((Math.round((degrees - 90) / 22.5) % 16) + 16) % 16,
      up = step === 0 ? 0 : 16 - step;
    const [frame, fx, fy] = up <= 4 ? [up, 1, 1] : up <= 8 ? [8 - up, -1, 1] : up <= 12 ? [up - 8, -1, -1] : [16 - up, 1, -1];
    [name, flipX, flipY] = [`ship${frame}`, fx, fy];
  } else {
    const step = ((Math.round(degrees / 45) % 8) + 8) % 8;
    const [frame, fx, fy] = step <= 2 ? [step, 1, 1] : step <= 4 ? [4 - step, 1, -1] : step <= 6 ? [step - 4, -1, -1] : [1, -1, 1];
    [name, flipX, flipY] = [`alien${set}-${frame}`, fx, fy];
  }
  const source = picture(s.art, name, set == null ? "starport" : "alien");
  if (!source) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2 * k;
    ctx.strokeRect(x - 6 * k, y - 6 * k, 12 * k, 12 * k);
    return;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(flipX * k, flipY * k);
  ctx.drawImage(source, -16, -16);
  ctx.restore();
}

/** How far fuel goes from one place and back to another: every turning point whose two legs together are `sum` long. */
export function thereAndBack(ctx: Ctx, from: Point, home: Point, sum: number, u: number): void {
  const dx = home.x - from.x,
    dy = home.y - from.y,
    apart = Math.hypot(dx, dy);
  if (sum <= apart) return;
  ctx.beginPath();
  ctx.ellipse((from.x + home.x) / 2, (from.y + home.y) / 2, sum / 2, Math.sqrt(sum * sum - apart * apart) / 2, Math.atan2(dy, dx), 0, 6.3);
  ctx.lineWidth = 3 * u;
  ctx.strokeStyle = INK.ok;
  ctx.stroke();
}

/** What is outside, in the long window over the bridge's stations. */
export function drawWindow({ ctx, u, write }: Pen, s: Scene, w: number, h: number): void {
  const { v } = s,
    l = v.state?.location,
    m = moment(v),
    at = l?.galaxy ?? v.state?.lastGalaxy ?? null,
    k = Math.max(1, Math.round(4 * u));
  sky(ctx, w, h, u, at ? at.x * 251 + at.y : 3);
  const heading = l?.headingDegrees ?? 90;
  const planets = at ? planetsOf(v, s.art, at) : [];
  if (m === "meeting") {
    const c = v.state!.combat!,
      left = c.enemies.filter((e) => !e.destroyed);
    shipFromAbove(ctx, s, null, w * 0.3, h / 2, k, 90);
    for (const i of left.keys()) shipFromAbove(ctx, s, c.look, w * 0.68 + (i % 4) * 34 * k, h / 2 + (i > 3 ? 20 * k : 0), k, 270);
    return;
  }
  if (m === "orbit" || m === "surface") {
    const ref = v.state!.planet ?? v.state!.lastPlanet,
      here = ref && planets.find((p) => (ref.index ? p.index === ref.index : Math.hypot(p.x - ref.x, p.y - ref.y) < 250));
    const high = h * 5.2;
    if (here?.globe) globe(ctx, s, here.globe, w / 2, h * 0.28 + high / 2, high, 0.12);
    if (m === "orbit") shipFromAbove(ctx, s, null, w * 0.5, h * 0.3, Math.max(1, k - 1), 90);
    return;
  }
  if (m === "flight" && planets.length) {
    // The system as a line: the star at the left edge, its planets outward.
    const star = v.stars.find((t) => place(t) === place(at!))?.starClass ?? 12;
    globe(ctx, s, [0, star], h * 0.15, h / 2, h * 1.5, 0.25);
    const step = (w - h * 1.3) / planets.length;
    for (const [i, p] of planets.entries()) {
      const x = h * 1.3 + step * (i + 0.4);
      if (p.globe) globe(ctx, s, p.globe, x, h / 2, h * (p.station ? 0.5 : 0.62), 0.3);
      if (p.number && !p.station) write(String(p.number), x + h * 0.42, h * 0.78, "#fff", "center");
    }
    return;
  }
  if (m === "starport") {
    globe(ctx, s, [STARPORT_SHAPE, 6], w * 0.5, h / 2, h * 1.5);
    return;
  }
  shipFromAbove(ctx, s, null, w / 2, h / 2, k, m === "space" ? heading : 90);
}
