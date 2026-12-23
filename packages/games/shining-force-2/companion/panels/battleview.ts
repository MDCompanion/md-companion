// The battle panel's pure parts: what part of the field to show, when each unit moves, and the
// words of a forecast. Nothing here draws.

import type { BattleRecord, LiveBattle, LiveUnit } from "../../panels.ts";
import type { Forecast } from "../../forecast.ts";
import { TERRAIN_NAMES } from "../../forecast.ts";
import { battleName } from "../../romdata.ts";
import { SQUARE_PX, type ViewTransform } from "./mapview.ts";

export const isEnemy = (c: number) => (c & 0x80) !== 0;

/** Colours for the ground (TERRAIN_NAMES' order) until the field's own picture is there. */
const TERRAIN_COLOURS = ["#40566b", "#6f7d45", "#8a7a55", "#5d7a45", "#35563a", "#6e5f45", "#9a8657", "#4a6178", "#2f5572"];
export const terrainColour = (t: number): string => (t < 0 ? "#05060a" : (TERRAIN_COLOURS[t] ?? "#555555"));

export const living = (b: LiveBattle): LiveUnit[] => b.units.filter((u) => u.hp > 0);

/** How many turns until each unit moves: 0 moving now, 1 next ...; units that have moved this round are not in it. */
export function turnsUntil(b: LiveBattle): Map<number, number> {
  const out = new Map<number, number>();
  if (!b.orderKnown) return out;
  let n = b.turn === null ? 1 : 0;
  for (const o of b.order) if (!o.done && !o.fallen && !out.has(o.combatant)) out.set(o.combatant, n++);
  return out;
}

/** A rectangle of squares: its corner, and how many across and down. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The part of the field worth showing: every living unit, the cursor and where the moving unit
 * can go, with a square to spare. `was` (what is shown now) stays while everything is inside it
 * and it is not much too big, so the picture does not jump about at every step.
 */
export function actionBox(b: LiveBattle, was: Box | null = null): Box {
  const { width, height } = b.area;
  const points = living(b).map((u) => ({ x: u.x, y: u.y }));
  if (b.cursor) points.push({ x: Math.round(b.cursor.x), y: Math.round(b.cursor.y) });
  b.reach?.forEach((r, i) => {
    if (r) points.push({ x: i % width, y: Math.floor(i / width) });
  });
  const inside = points.filter((p) => p.x >= 0 && p.y >= 0 && p.x < width && p.y < height);
  if (!inside.length) return { x: 0, y: 0, w: width, h: height };
  const x0 = Math.max(0, Math.min(...inside.map((p) => p.x)) - 1);
  const y0 = Math.max(0, Math.min(...inside.map((p) => p.y)) - 1);
  const x1 = Math.min(width, Math.max(...inside.map((p) => p.x)) + 2);
  const y1 = Math.min(height, Math.max(...inside.map((p) => p.y)) + 2);
  const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const holds = was && was.x <= x0 && was.y <= y0 && was.x + was.w >= x1 && was.y + was.h >= y1;
  return holds && was.w * was.h <= box.w * box.h * 1.6 ? was : box;
}

/** The view that shows a box of squares whole in vw x vh, its middle at the middle; the rest of the field fills what is left over. */
export function boxView(box: Box, area: { width: number; height: number }, vw: number, vh: number, most: number): ViewTransform {
  const z = Math.max(0.05, Math.min(most, vw / (box.w * SQUARE_PX), vh / (box.h * SQUARE_PX)));
  const place = (start: number, n: number, all: number, room: number) => {
    const size = all * SQUARE_PX * z;
    const at = room / 2 - (start + n / 2) * SQUARE_PX * z;
    // Never past the field's edge, unless the whole field is smaller than the view.
    return size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, at));
  };
  return { z, tx: place(box.x, box.w, area.width, vw), ty: place(box.y, box.h, area.height, vh) };
}

export const unitOn = (b: LiveBattle, x: number, y: number): LiveUnit | null => living(b).find((u) => u.x === x && u.y === y) ?? null;

export const span = ([lo, hi]: [number, number]): string => (lo === hi ? `${lo}` : `${lo}-${hi}`);

/** What is left after a hit, in words, and the least it leaves (for the bar). */
export function outcome(hit: [number, number], hp: number): { words: string; left: number; falls: "sure" | "maybe" | "no" } {
  const left: [number, number] = [Math.max(0, hp - hit[1]), Math.max(0, hp - hit[0])];
  const falls = left[1] === 0 ? "sure" : left[0] === 0 ? "maybe" : "no";
  return { words: falls === "sure" ? "Falls" : span(left), left: left[0], falls };
}

/** The chances of a forecast, as small figures: a critical hit, a second attack, a miss. */
export function chances(f: Forecast): [name: string, value: string][] {
  const out: [string, string][] = [];
  if (f.critical) out.push(["CRITICAL", `1/${f.critical.one}`]);
  if (f.double) out.push(["TWICE", `1/${f.double}`]);
  if (f.dodge) out.push(["MISS", `1/${f.dodge}`]);
  return out;
}

/** The ground a unit stands on and what it does for it. */
export function groundWords(b: LiveBattle, x: number, y: number): string {
  const i = y * b.area.width + x;
  const t = b.terrain[i] ?? -1;
  if (t < 0) return "";
  const land = b.land?.[i] ?? -1;
  const name = TERRAIN_NAMES[t] ?? "Ground";
  return land > 0 ? `${name}: -${land}% damage` : land === 0 ? `${name}: no cover` : name;
}

export function foesLeft(b: LiveBattle): number {
  return living(b).filter((u) => u.side === "enemy").length;
}

const RESULT: Record<string, string> = {
  won: "Won",
  lost: "Lost",
  retreated: "Left",
  unknown: "Ended",
  "in progress": "Not finished",
  interrupted: "Not finished",
};

/** A past battle in two short lines. */
export function pastBattle(b: BattleRecord): { name: string; result: string; won: boolean; more: string } {
  const allies = new Set(b.fell.filter((f) => f.side === "ally").map((f) => f.combatant)).size;
  const foes = b.fell.filter((f) => f.side === "enemy").length;
  const more = [
    b.rounds ? `${b.rounds} round${b.rounds === 1 ? "" : "s"}` : "",
    foes ? `${foes} foe${foes === 1 ? "" : "s"} beaten` : "",
    allies ? `${allies} of yours fell` : "",
    b.levelUps.length ? `${b.levelUps.length} level${b.levelUps.length === 1 ? "" : "s"} gained` : "",
    b.moneyDelta > 0 ? `${b.moneyDelta} gold` : "",
  ].filter(Boolean);
  return { name: battleName(b.battleIndex), result: RESULT[b.result] ?? "Ended", won: b.result === "won", more: more.join(", ") };
}
