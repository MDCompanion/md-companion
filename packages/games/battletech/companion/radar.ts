// BattleTech's live radar for the Map panel: centred on the player's mech, with a clockwise
// phosphor sweep in the spirit of the game's pause-menu radar (black ground, dark green grid,
// bright green rotating sweep, blue mech icon, red enemy contacts, cyan pick-ups, green/orange
// target brackets, and a dashed red objective ring or rim arrow). Pure math + canvas drawing.

import type { MissionMapView } from "../panels.ts";

/** Radar reach in map blocks (24 blocks = 768 world pixels, ~2.4 console screens each way). */
export const RADAR_RANGE_BLOCKS = 24;
/** Milliseconds per full clockwise sweep (matches the pause radar's ~180° in 75 frames = 1.25 s). */
export const RADAR_SWEEP_MS = 2500;
export const RADAR_LEGEND = "Red enemies & turrets, cyan pick-ups, orange targets (dashed ring: now), blue arrow you";

export interface RadarPoint {
  /** Offset from radar centre in canvas pixels. */
  x: number;
  y: number;
  /** Clockwise angle from north in [0, 2π). */
  angle: number;
  /** Distance from the mech in blocks. */
  dist: number;
  inRange: boolean;
}

export interface RadarBlip extends RadarPoint {
  kind: "enemy" | "aircraft" | "pickup" | "target" | "building";
  objective?: number;
  now?: boolean;
}

export interface RadarScene {
  center: { x: number; y: number };
  enemies: RadarBlip[];
  pickups: RadarBlip[];
  targets: RadarBlip[];
  buildings: RadarBlip[];
  /** Nearest current-objective target outside radar range, if any (for the rim arrow). */
  offscreenNow: { angle: number; dist: number } | null;
}

/** Clockwise sweep angle from north in [0, 2π) at time `nowMs`. */
export function radarSweepAngle(nowMs: number): number {
  const frac = ((nowMs % RADAR_SWEEP_MS) + RADAR_SWEEP_MS) % RADAR_SWEEP_MS;
  return (frac / RADAR_SWEEP_MS) * Math.PI * 2;
}

/** The mech's centre in blocks for the radar, or null when off a mission. */
export function radarCenter(v: MissionMapView): { x: number; y: number } | null {
  if (!v.on) return null;
  if (v.mech) return v.mech;
  if (v.at) return { x: v.at.x + 0.5, y: v.at.y + 0.5 };
  return null;
}

/** Projects a world point (in blocks) onto a radar of `radiusPx` canvas pixels. */
export function radarPoint(
  wx: number,
  wy: number,
  center: { x: number; y: number },
  radiusPx: number,
  rangeBlocks = RADAR_RANGE_BLOCKS,
): RadarPoint {
  const dx = wx - center.x;
  const dy = wy - center.y;
  const dist = Math.hypot(dx, dy);
  const angle = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
  const scale = radiusPx / rangeBlocks;
  return { x: dx * scale, y: dy * scale, angle, dist, inRange: dist <= rangeBlocks };
}

/**
 * Phosphor brightness in [0.55, 1.0]: peaks right as the clockwise sweep crosses `blipAngle`
 * and decays over a third of a turn while staying clearly readable at all times.
 */
export function radarGlow(blipAngle: number, sweepAngle: number): number {
  const lag = (((sweepAngle - blipAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const tail = (Math.PI * 2) / 3;
  if (lag >= tail) return 0.55;
  return 0.55 + 0.45 * (1 - lag / tail);
}

/** All contacts and structures projected relative to the mech for a radar of `radiusPx`. */
export function radarScene(v: MissionMapView, radiusPx: number, rangeBlocks = RADAR_RANGE_BLOCKS): RadarScene | null {
  const center = radarCenter(v);
  if (!center) return null;
  const enemies: RadarBlip[] = [];
  const pickups: RadarBlip[] = [];
  const targets: RadarBlip[] = [];
  const buildings: RadarBlip[] = [];
  let offscreenNow: { angle: number; dist: number } | null = null;

  for (const m of v.marks ?? []) {
    if (m.kind === "wreck") continue;
    const p = radarPoint(m.x, m.y, center, radiusPx, rangeBlocks);
    if (!p.inRange) continue;
    if (m.kind === "pickup") pickups.push({ ...p, kind: "pickup" });
    else enemies.push({ ...p, kind: m.kind === "aircraft" ? "aircraft" : "enemy" });
  }

  for (const s of v.structures ?? []) {
    if (s.kind === "other") continue;
    const p = radarPoint(s.x, s.y, center, radiusPx, rangeBlocks);
    if (p.inRange) {
      if (s.kind === "target") targets.push({ ...p, kind: "target", objective: s.objective, now: s.now });
      else buildings.push({ ...p, kind: "building" });
    } else if (s.kind === "target" && s.now) {
      if (!offscreenNow || p.dist < offscreenNow.dist) offscreenNow = { angle: p.angle, dist: p.dist };
    }
  }

  return { center, enemies, pickups, targets, buildings, offscreenNow };
}

/** Status line above the live radar: contacts in range. */
export function radarCount(v: MissionMapView, rangeBlocks = RADAR_RANGE_BLOCKS): string {
  const s = radarScene(v, 100, rangeBlocks);
  if (!s) return "No mission";
  const parts = [`${s.enemies.length} enem${s.enemies.length === 1 ? "y" : "ies"} in range`];
  if (s.pickups.length) parts.push(`${s.pickups.length} pick-up${s.pickups.length === 1 ? "" : "s"}`);
  if (s.targets.length) parts.push(`${s.targets.length} target${s.targets.length === 1 ? "" : "s"}`);
  return parts.join(", ");
}

/**
 * Draws the live radar into a square canvas of `side` canvas pixels, with the clockwise sweep at
 * `sweepAngle` radians (0 = north). Touches only the given canvas context.
 */
export function drawRadar(ctx: CanvasRenderingContext2D, v: MissionMapView, side: number, sweepAngle: number, dpr = 1): void {
  const cx = side / 2;
  const cy = side / 2;
  const pad = Math.max(8 * dpr, side * 0.045);
  const radius = Math.max(16, side / 2 - pad);
  const scene = radarScene(v, radius);
  if (!scene) return;

  ctx.clearRect(0, 0, side, side);
  ctx.fillStyle = "#040805";
  ctx.fillRect(0, 0, side, side);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = "#051008";
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  const blockPx = radius / RADAR_RANGE_BLOCKS;
  const minCol = Math.max(0, Math.floor(scene.center.x - RADAR_RANGE_BLOCKS - 1));
  const maxCol = Math.min(v.width - 1, Math.ceil(scene.center.x + RADAR_RANGE_BLOCKS + 1));
  const minRow = Math.max(0, Math.floor(scene.center.y - RADAR_RANGE_BLOCKS - 1));
  const maxRow = Math.min(v.height - 1, Math.ceil(scene.center.y + RADAR_RANGE_BLOCKS + 1));
  ctx.fillStyle = "#0d3818";
  for (let r = minRow; r <= maxRow; r++) {
    const rowOff = r * v.width;
    const py = cy + (r - scene.center.y) * blockPx;
    for (let c = minCol; c <= maxCol; c++) {
      if (v.squares.charCodeAt(rowOff + c) === 51) {
        const px = cx + (c - scene.center.x) * blockPx;
        ctx.fillRect(px, py, Math.ceil(blockPx), Math.ceil(blockPx));
      }
    }
  }

  // Tactical square grid (every 4 blocks, aligned to world blocks so it scrolls as the mech walks).
  const gridStep = 4;
  ctx.strokeStyle = "rgba(18, 108, 36, 0.45)";
  ctx.lineWidth = Math.max(1, dpr * 0.75);
  ctx.beginPath();
  const gxStart = Math.floor((scene.center.x - RADAR_RANGE_BLOCKS) / gridStep) * gridStep;
  for (let gx = gxStart; gx <= scene.center.x + RADAR_RANGE_BLOCKS; gx += gridStep) {
    const x = cx + (gx - scene.center.x) * blockPx;
    ctx.moveTo(x, cy - radius);
    ctx.lineTo(x, cy + radius);
  }
  const gyStart = Math.floor((scene.center.y - RADAR_RANGE_BLOCKS) / gridStep) * gridStep;
  for (let gy = gyStart; gy <= scene.center.y + RADAR_RANGE_BLOCKS; gy += gridStep) {
    const y = cy + (gy - scene.center.y) * blockPx;
    ctx.moveTo(cx - radius, y);
    ctx.lineTo(cx + radius, y);
  }
  ctx.stroke();

  ctx.strokeStyle = "rgba(38, 168, 64, 0.4)";
  ctx.lineWidth = Math.max(1, dpr);
  for (const frac of [1 / 3, 2 / 3]) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(38, 168, 64, 0.25)";
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  const trailSteps = 12;
  const trailSpan = Math.PI / 3;
  const toCanvasRad = (a: number) => a - Math.PI / 2;
  for (let i = 0; i < trailSteps; i++) {
    const a1 = toCanvasRad(sweepAngle - (trailSpan * (i + 1)) / trailSteps);
    const a2 = toCanvasRad(sweepAngle - (trailSpan * i) / trailSteps);
    const alpha = 0.24 * (1 - i / trailSteps);
    ctx.fillStyle = `rgba(48, 255, 88, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, a1, a2);
    ctx.closePath();
    ctx.fill();
  }

  const sx = cx + Math.sin(sweepAngle) * radius;
  const sy = cy - Math.cos(sweepAngle) * radius;
  ctx.strokeStyle = "#48ff68";
  ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(sx, sy);
  ctx.stroke();

  const unit = Math.max(3.5 * dpr, radius * 0.032);

  for (const b of scene.buildings) {
    const g = radarGlow(b.angle, sweepAngle);
    const h = unit * 0.65;
    ctx.strokeStyle = `rgba(44, 196, 76, ${(0.45 * g).toFixed(2)})`;
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeRect(cx + b.x - h, cy + b.y - h, h * 2, h * 2);
  }

  const nowTargets = scene.targets.filter((t) => t.now);
  if (nowTargets.length > 0) {
    let mx = 0;
    let my = 0;
    for (const t of nowTargets) {
      mx += t.x;
      my += t.y;
    }
    mx /= nowTargets.length;
    my /= nowTargets.length;
    let spread = 0;
    for (const t of nowTargets) spread = Math.max(spread, Math.hypot(t.x - mx, t.y - my));
    const ringR = Math.max(unit * 2.4, spread + unit * 1.8);
    ctx.save();
    ctx.setLineDash([Math.max(3, 3 * dpr), Math.max(3, 3 * dpr)]);
    ctx.strokeStyle = "#ff3b30";
    ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
    ctx.beginPath();
    ctx.arc(cx + mx, cy + my, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const t of scene.targets) {
    const g = radarGlow(t.angle, sweepAngle);
    const x = cx + t.x;
    const y = cy + t.y;
    const h = unit * 0.95;
    const c = h * 0.45;
    ctx.strokeStyle = t.now ? `rgba(255, 168, 36, ${g.toFixed(2)})` : `rgba(80, 220, 100, ${(0.8 * g).toFixed(2)})`;
    ctx.lineWidth = Math.max(1.5, 1.4 * dpr);
    ctx.beginPath();
    ctx.moveTo(x - h, y - h + c);
    ctx.lineTo(x - h, y - h);
    ctx.lineTo(x - h + c, y - h);
    ctx.moveTo(x + h - c, y - h);
    ctx.lineTo(x + h, y - h);
    ctx.lineTo(x + h, y - h + c);
    ctx.moveTo(x + h, y + h - c);
    ctx.lineTo(x + h, y + h);
    ctx.lineTo(x + h - c, y + h);
    ctx.moveTo(x - h + c, y + h);
    ctx.lineTo(x - h, y + h);
    ctx.lineTo(x - h, y + h - c);
    ctx.stroke();
    ctx.fillStyle = t.now ? `rgba(255, 159, 26, ${(0.85 * g).toFixed(2)})` : `rgba(64, 210, 90, ${(0.55 * g).toFixed(2)})`;
    ctx.fillRect(x - h * 0.35, y - h * 0.35, h * 0.7, h * 0.7);
  }

  for (const p of scene.pickups) {
    const g = radarGlow(p.angle, sweepAngle);
    const x = cx + p.x;
    const y = cy + p.y;
    ctx.beginPath();
    ctx.arc(x, y, unit * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(63, 224, 255, ${g.toFixed(2)})`;
    ctx.fill();
    ctx.strokeStyle = "#041418";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.stroke();
  }

  for (const e of scene.enemies) {
    const g = radarGlow(e.angle, sweepAngle);
    const x = cx + e.x;
    const y = cy + e.y;
    const r = unit * (e.kind === "aircraft" ? 1.1 : 0.95);
    if (g > 0.75) {
      ctx.beginPath();
      ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 59, 48, ${((g - 0.75) * 1.4).toFixed(2)})`;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fillStyle = e.kind === "aircraft" ? `rgba(255, 110, 48, ${g.toFixed(2)})` : `rgba(255, 59, 48, ${g.toFixed(2)})`;
    ctx.fill();
    ctx.strokeStyle = "#180404";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.stroke();
  }

  // Player's mech at the centre: bright blue directional arrow (0 up, clockwise in eighths).
  const a = ((v.facing ?? 0) * Math.PI) / 4;
  const s = unit * 1.5;
  const pt = (dx: number, dy: number): [number, number] => [
    cx + dx * Math.cos(a) - dy * Math.sin(a),
    cy + dx * Math.sin(a) + dy * Math.cos(a),
  ];
  ctx.beginPath();
  ctx.moveTo(...pt(0, -s));
  ctx.lineTo(...pt(s * 0.72, s * 0.78));
  ctx.lineTo(...pt(0, s * 0.36));
  ctx.lineTo(...pt(-s * 0.72, s * 0.78));
  ctx.closePath();
  ctx.fillStyle = "#3b9eff";
  ctx.fill();
  ctx.strokeStyle = "#d8ecff";
  ctx.lineWidth = Math.max(1.2, 1.2 * dpr);
  ctx.stroke();

  ctx.restore();

  ctx.strokeStyle = "#26b848";
  ctx.lineWidth = Math.max(2, 2 * dpr);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "#48ff68";
  ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
  const tick = Math.max(4 * dpr, radius * 0.045);
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const ux = Math.sin(ang);
    const uy = -Math.cos(ang);
    ctx.beginPath();
    ctx.moveTo(cx + ux * (radius - tick * 0.5), cy + uy * (radius - tick * 0.5));
    ctx.lineTo(cx + ux * (radius + tick * 0.5), cy + uy * (radius + tick * 0.5));
    ctx.stroke();
  }

  if (scene.offscreenNow) {
    const oa = scene.offscreenNow.angle;
    const tipR = radius + tick * 0.4;
    const baseR = radius - tick * 1.1;
    const spread = 0.08;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(oa) * tipR, cy - Math.cos(oa) * tipR);
    ctx.lineTo(cx + Math.sin(oa - spread) * baseR, cy - Math.cos(oa - spread) * baseR);
    ctx.lineTo(cx + Math.sin(oa + spread) * baseR, cy - Math.cos(oa + spread) * baseR);
    ctx.closePath();
    ctx.fillStyle = "#ff453a";
    ctx.fill();
    ctx.strokeStyle = "#180404";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.stroke();
  }
}

export interface FullRadarMark {
  /** Canvas pixel coordinates inside the whole-map radar rectangle. */
  x: number;
  y: number;
  kind: "enemy" | "aircraft" | "pickup" | "target" | "building";
  objective?: number;
  now?: boolean;
}

export interface FullRadarScene {
  /** Player mech position in canvas pixels, or null when absent. */
  mech: { x: number; y: number } | null;
  enemies: FullRadarMark[];
  pickups: FullRadarMark[];
  targets: FullRadarMark[];
  buildings: FullRadarMark[];
}

/** Projects every live contact and standing structure across the whole mission map (no range cutoff). */
export function fullRadarScene(v: MissionMapView, widthPx: number, heightPx: number): FullRadarScene | null {
  if (!v.on || v.width <= 0 || v.height <= 0) return null;
  const sx = widthPx / v.width;
  const sy = heightPx / v.height;
  const center = radarCenter(v);
  const mech = center ? { x: center.x * sx, y: center.y * sy } : null;
  const enemies: FullRadarMark[] = [];
  const pickups: FullRadarMark[] = [];
  const targets: FullRadarMark[] = [];
  const buildings: FullRadarMark[] = [];

  for (const m of v.marks ?? []) {
    if (m.kind === "wreck") continue;
    const x = m.x * sx;
    const y = m.y * sy;
    if (m.kind === "pickup") pickups.push({ x, y, kind: "pickup" });
    else enemies.push({ x, y, kind: m.kind === "aircraft" ? "aircraft" : "enemy" });
  }

  for (const s of v.structures ?? []) {
    if (s.kind === "other") continue;
    const x = s.x * sx;
    const y = s.y * sy;
    if (s.kind === "target") targets.push({ x, y, kind: "target", objective: s.objective, now: s.now });
    else buildings.push({ x, y, kind: "building" });
  }

  return { mech, enemies, pickups, targets, buildings };
}

/** Status line above the whole-map steady radar: every live contact across the mission. */
export function fullRadarCount(v: MissionMapView): string {
  const s = fullRadarScene(v, 100, 64);
  if (!s) return "No mission";
  const parts = [`${s.enemies.length} enem${s.enemies.length === 1 ? "y" : "ies"}`];
  if (s.pickups.length) parts.push(`${s.pickups.length} pick-up${s.pickups.length === 1 ? "" : "s"}`);
  if (s.targets.length) parts.push(`${s.targets.length} target${s.targets.length === 1 ? "" : "s"}`);
  return parts.join(", ");
}

/**
 * Draws the whole mission map in steady radar style: no rotating sweep, every mark lit at full
 * brightness all the time, framed by a slim green tactical bezel.
 */
export function drawFullRadar(ctx: CanvasRenderingContext2D, v: MissionMapView, widthPx: number, heightPx: number, dpr = 1): void {
  const pad = Math.max(4 * dpr, Math.min(widthPx, heightPx) * 0.02);
  const innerW = Math.max(16, widthPx - pad * 2);
  const innerH = Math.max(16, heightPx - pad * 2);
  const scene = fullRadarScene(v, innerW, innerH);
  if (!scene) return;

  ctx.clearRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = "#040805";
  ctx.fillRect(0, 0, widthPx, heightPx);

  ctx.save();
  ctx.translate(pad, pad);

  ctx.fillStyle = "#051008";
  ctx.fillRect(0, 0, innerW, innerH);

  // Walls and faint ground, through a 100x64 pixel buffer when available: one drawImage call and no
  // seams.
  const cellW = innerW / v.width;
  const cellH = innerH / v.height;
  if (typeof document !== "undefined" && typeof ImageData !== "undefined") {
    const off = document.createElement("canvas");
    off.width = v.width;
    off.height = v.height;
    const octx = off.getContext("2d");
    if (octx) {
      const img = octx.createImageData(v.width, v.height);
      const d = img.data;
      for (let i = 0; i < v.squares.length; i++) {
        const ch = v.squares.charCodeAt(i);
        const k = i * 4;
        if (ch === 51) {
          d[k] = 14;
          d[k + 1] = 61;
          d[k + 2] = 26;
          d[k + 3] = 255;
        } else if (ch === 50) {
          d[k] = 8;
          d[k + 1] = 34;
          d[k + 2] = 16;
          d[k + 3] = 255;
        } else {
          d[k] = 5;
          d[k + 1] = 16;
          d[k + 2] = 8;
          d[k + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, innerW, innerH);
      ctx.imageSmoothingEnabled = true;
    }
  } else {
    for (const [code, colour] of [
      [50, "#082210"],
      [51, "#0e3d1a"],
    ] as const) {
      ctx.fillStyle = colour;
      for (let i = 0; i < v.squares.length; i++) {
        if (v.squares.charCodeAt(i) !== code) continue;
        ctx.fillRect((i % v.width) * cellW, Math.floor(i / v.width) * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }
  }

  ctx.strokeStyle = "rgba(18, 108, 36, 0.45)";
  ctx.lineWidth = Math.max(1, dpr * 0.75);
  ctx.beginPath();
  for (let gx = 8; gx < v.width; gx += 8) {
    const x = gx * cellW;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, innerH);
  }
  for (let gy = 8; gy < v.height; gy += 8) {
    const y = gy * cellH;
    ctx.moveTo(0, y);
    ctx.lineTo(innerW, y);
  }
  ctx.stroke();

  const unit = Math.max(3 * dpr, Math.min(cellW, cellH) * 0.95);

  ctx.strokeStyle = "rgba(44, 196, 76, 0.55)";
  ctx.lineWidth = Math.max(1, dpr);
  for (const b of scene.buildings) {
    const h = unit * 0.6;
    ctx.strokeRect(b.x - h, b.y - h, h * 2, h * 2);
  }

  const nowTargets = scene.targets.filter((t) => t.now);
  if (nowTargets.length > 0) {
    let mx = 0;
    let my = 0;
    for (const t of nowTargets) {
      mx += t.x;
      my += t.y;
    }
    mx /= nowTargets.length;
    my /= nowTargets.length;
    let spread = 0;
    for (const t of nowTargets) spread = Math.max(spread, Math.hypot(t.x - mx, t.y - my));
    const ringR = Math.max(unit * 2.4, spread + unit * 1.8);
    ctx.save();
    ctx.setLineDash([Math.max(3, 3 * dpr), Math.max(3, 3 * dpr)]);
    ctx.strokeStyle = "#ff3b30";
    ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
    ctx.beginPath();
    ctx.arc(mx, my, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const t of scene.targets) {
    const h = unit * 0.9;
    const c = h * 0.45;
    ctx.strokeStyle = t.now ? "#ffa824" : "#50dc64";
    ctx.lineWidth = Math.max(1.5, 1.3 * dpr);
    ctx.beginPath();
    ctx.moveTo(t.x - h, t.y - h + c);
    ctx.lineTo(t.x - h, t.y - h);
    ctx.lineTo(t.x - h + c, t.y - h);
    ctx.moveTo(t.x + h - c, t.y - h);
    ctx.lineTo(t.x + h, t.y - h);
    ctx.lineTo(t.x + h, t.y - h + c);
    ctx.moveTo(t.x + h, t.y + h - c);
    ctx.lineTo(t.x + h, t.y + h);
    ctx.lineTo(t.x + h - c, t.y + h);
    ctx.moveTo(t.x - h + c, t.y + h);
    ctx.lineTo(t.x - h, t.y + h);
    ctx.lineTo(t.x - h, t.y + h - c);
    ctx.stroke();
    ctx.fillStyle = t.now ? "#ff9f1a" : "rgba(64, 210, 90, 0.7)";
    ctx.fillRect(t.x - h * 0.35, t.y - h * 0.35, h * 0.7, h * 0.7);
  }

  for (const p of scene.pickups) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, unit * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = "#3fe0ff";
    ctx.fill();
    ctx.strokeStyle = "#041418";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.stroke();
  }

  for (const e of scene.enemies) {
    const r = unit * (e.kind === "aircraft" ? 1.1 : 0.95);
    ctx.beginPath();
    ctx.moveTo(e.x, e.y - r);
    ctx.lineTo(e.x + r, e.y);
    ctx.lineTo(e.x, e.y + r);
    ctx.lineTo(e.x - r, e.y);
    ctx.closePath();
    ctx.fillStyle = e.kind === "aircraft" ? "#ff6e30" : "#ff3b30";
    ctx.fill();
    ctx.strokeStyle = "#180404";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.stroke();
  }

  if (scene.mech) {
    const mx = scene.mech.x;
    const my = scene.mech.y;
    ctx.strokeStyle = "rgba(72, 255, 104, 0.55)";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath();
    ctx.arc(mx, my, unit * 2.2, 0, Math.PI * 2);
    ctx.stroke();

    const a = ((v.facing ?? 0) * Math.PI) / 4;
    const s = unit * 1.5;
    const pt = (dx: number, dy: number): [number, number] => [
      mx + dx * Math.cos(a) - dy * Math.sin(a),
      my + dx * Math.sin(a) + dy * Math.cos(a),
    ];
    ctx.beginPath();
    ctx.moveTo(...pt(0, -s));
    ctx.lineTo(...pt(s * 0.72, s * 0.78));
    ctx.lineTo(...pt(0, s * 0.36));
    ctx.lineTo(...pt(-s * 0.72, s * 0.78));
    ctx.closePath();
    ctx.fillStyle = "#3b9eff";
    ctx.fill();
    ctx.strokeStyle = "#d8ecff";
    ctx.lineWidth = Math.max(1.2, 1.2 * dpr);
    ctx.stroke();
  }

  ctx.strokeStyle = "#26b848";
  ctx.lineWidth = Math.max(2, 2 * dpr);
  ctx.strokeRect(0, 0, innerW, innerH);

  ctx.restore();
}
