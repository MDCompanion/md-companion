// Drawing BattleTech's mission map (and the words of the mech and missions panels), shared by the page beside the game on the PC (page.ts, fed by
// the Node host) and the panel (pagepanels.ts, fed by the page host). It touches nothing beyond the
// canvas context it is given, so a test can draw into a stand-in.

import type { MissionMapView } from "../panels.ts";
import type { MechView, Objective } from "../status.ts";

/** Nothing, open ground, other ground, building (MissionMapView.squares). */
export const MISSION_COLOURS = ["#0b0d12", "#3f6b34", "#8a7a52", "#9aa0a8"];

export const MISSION_LEGEND =
  "Orange targets (number: objective; bright: now), white buildings, tan gate and lone trees, red enemies, cyan pick-ups, yellow arrow you, grey X wrecks, dark X structures down";

/** Fill and edge of a standing structure's square (MissionMapView.structures). */
export const STRUCTURE_COLOURS = { building: "#eef1f6", target: "#ff9f1a", other: "#c9a66b" } as const;
/** A target of a later or earlier objective than the one now. */
export const TARGET_LATER = "#a86a2a";

/** True when the view holds a whole map to draw. */
export function missionReady(v: MissionMapView): boolean {
  return v.on && v.width > 0 && v.squares.length === v.width * v.height;
}

/** How many enemies the view marks, live and destroyed, for the line under the map. */
export function missionCount(v: MissionMapView): string {
  const live = (v.marks ?? []).filter((m) => m.kind === "enemy").length;
  const gone = (v.marks ?? []).filter((m) => m.kind === "wreck").length;
  return `${live} enem${live === 1 ? "y" : "ies"} placed${gone ? `, ${gone} destroyed` : ""}${structureCount(v)}`;
}

/** The structures' part of that line: "; 12 buildings and 2 targets standing, 3 down". */
export function structureCount(v: MissionMapView): string {
  const list = v.structures ?? [];
  const buildings = list.filter((s) => s.kind === "building").length;
  const targets = list.filter((s) => s.kind === "target").length;
  if (!buildings && !targets && !v.down) return "";
  const part = [
    `${buildings} building${buildings === 1 ? "" : "s"}`,
    ...(targets ? [`${targets} target${targets === 1 ? "" : "s"}`] : []),
  ].join(" and ");
  return `; ${part} standing${v.down ? `, ${v.down} down` : ""}`;
}

/**
 * Draws the map, `cell` canvas pixels a block, from the canvas's top left: the console's picture
 * (10 by 7 blocks) as a white box, the enemies (red diamonds; destroyed ones a grey cross) and the
 * player's mech as a yellow arrow pointing where it faces. Sized by the caller; `minMark` is the
 * smallest half-width of a mark in canvas pixels.
 */
export function drawMission(ctx: CanvasRenderingContext2D, v: MissionMapView, cell: number, minMark = 3.5): void {
  for (let i = 0; i < v.squares.length; i++) {
    ctx.fillStyle = MISSION_COLOURS[v.squares.charCodeAt(i) - 48] ?? MISSION_COLOURS[0];
    ctx.fillRect((i % v.width) * cell, Math.floor(i / v.width) * cell, cell, cell);
  }
  // A mark's half-width: never under `minMark` canvas pixels (the caller's few layout units),
  // however small the squares.
  const r = Math.max(minMark, cell * 1.1);
  const edge = Math.max(1, Math.round(r / 4));
  ctx.lineJoin = "round";
  for (const f of v.fallen ?? []) {
    const x = f.x * cell;
    const y = f.y * cell;
    const h = r * 0.45;
    ctx.beginPath();
    ctx.moveTo(x - h, y - h);
    ctx.lineTo(x + h, y + h);
    ctx.moveTo(x + h, y - h);
    ctx.lineTo(x - h, y + h);
    ctx.strokeStyle = "#3a3d44";
    ctx.lineWidth = edge * 1.5;
    ctx.stroke();
  }
  // Structures under the enemies: a square at each one standing (targets larger, other things a
  // small dot); a target bright while its objective is the one now, with that objective's number
  // when the square is large enough to read.
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const s of v.structures ?? []) {
    const half = s.kind === "target" ? r * 0.9 : s.kind === "building" ? r * 0.65 : r * 0.35;
    const x = s.x * cell;
    const y = s.y * cell;
    ctx.fillStyle = s.kind === "target" && s.objective && !s.now ? TARGET_LATER : STRUCTURE_COLOURS[s.kind];
    ctx.fillRect(x - half, y - half, half * 2, half * 2);
    ctx.strokeStyle = "#0b0d12";
    ctx.lineWidth = edge;
    ctx.strokeRect(x - half, y - half, half * 2, half * 2);
    if (s.objective && half >= 5) {
      ctx.fillStyle = "#0b0d12";
      ctx.font = `bold ${Math.round(half * 1.5)}px sans-serif`;
      ctx.fillText(String(s.objective), x, y + half * 0.08);
    }
  }
  for (const m of v.marks ?? []) {
    const x = m.x * cell;
    const y = m.y * cell;
    ctx.beginPath();
    if (m.kind === "pickup") {
      ctx.arc(x, y, r * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = "#3fe0ff";
      ctx.fill();
      ctx.strokeStyle = "#0b0d12";
      ctx.lineWidth = edge;
      ctx.stroke();
      continue;
    }
    if (m.kind === "wreck") {
      ctx.strokeStyle = "#0b0d12";
      ctx.lineWidth = edge * 3;
      ctx.moveTo(x - r * 0.7, y - r * 0.7);
      ctx.lineTo(x + r * 0.7, y + r * 0.7);
      ctx.moveTo(x + r * 0.7, y - r * 0.7);
      ctx.lineTo(x - r * 0.7, y + r * 0.7);
      ctx.stroke();
      ctx.strokeStyle = "#c8ccd4";
      ctx.lineWidth = edge * 1.5;
      ctx.stroke();
      continue;
    }
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fillStyle = "#ff3b30";
    ctx.fill();
    ctx.strokeStyle = "#0b0d12";
    ctx.lineWidth = edge;
    ctx.stroke();
  }
  if (!v.at) return;
  const line = Math.max(1, Math.round(cell / 4));
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = line;
  ctx.strokeRect((v.at.x - 5) * cell + line / 2, (v.at.y - 3.5) * cell + line / 2, cell * 10, cell * 7);
  // The mech: an arrow, its point the way it faces (0 up, clockwise in eighths).
  const cx = (v.at.x + 0.5) * cell;
  const cy = (v.at.y + 0.5) * cell;
  const a = ((v.facing ?? 0) * Math.PI) / 4;
  const s = r * 1.5;
  const pt = (dx: number, dy: number): [number, number] => [
    cx + dx * Math.cos(a) - dy * Math.sin(a),
    cy + dx * Math.sin(a) + dy * Math.cos(a),
  ];
  ctx.beginPath();
  ctx.moveTo(...pt(0, -s));
  ctx.lineTo(...pt(s * 0.75, s * 0.8));
  ctx.lineTo(...pt(0, s * 0.4));
  ctx.lineTo(...pt(-s * 0.75, s * 0.8));
  ctx.closePath();
  ctx.fillStyle = "#ffd400";
  ctx.fill();
  ctx.strokeStyle = "#0b0d12";
  ctx.lineWidth = edge;
  ctx.stroke();
}

/** The mission's title line: "Mission 2: Satalice". */
export function missionTitle(v: { on: boolean; mission: number; planet: string }): string {
  return v.on ? `Mission ${v.mission}: ${v.planet}` : "No mission";
}

/** How a figure that is bad when high looks: plain, warning, or danger. */
export function level(percent: number): "" | "warn" | "bad" {
  return percent >= 75 ? "bad" : percent >= 50 ? "warn" : "";
}

/** The mech's status as label and value rows, with a level for the two that can go badly. */
export function mechRows(v: MechView): { label: string; value: string; level?: "" | "warn" | "bad" }[] {
  if (!v.on) return [];
  return [
    { label: "Damage", value: `${v.damage}%`, level: level(v.damage) },
    { label: "Heat", value: `${v.heat}%`, level: level(v.heat) },
    ...v.weapons.map((w) => ({
      label: `${w.button} ${w.name}`,
      value: w.name === "Lost" ? "-" : String(w.rounds),
      level: w.name === "Lost" ? ("bad" as const) : ("" as const),
    })),
    { label: "Lives", value: String(v.lives), level: v.lives <= 1 ? ("warn" as const) : ("" as const) },
    { label: "Enemy mechs", value: String(v.mechs) },
    { label: "Other enemies", value: String(v.enemies) },
    { label: "Buildings", value: String(v.buildings) },
    { label: "Hit ratio", value: v.hitRatio < 0 ? "-" : `${v.hitRatio}%` },
  ];
}

export function objectiveMark(o: Objective): string {
  return o.done ? "✓" : o.now ? "▶" : "·";
}
