// Drawing the Strike games' status and level map, shared by the page beside the game on the PC
// (page.ts, fed by the Node host) and the panels (pagepanels.ts, fed by the page host). Browser
// only in use, but it touches nothing beyond the canvas context it is given, so a test can draw
// into a stand-in.

import { sentenceCase } from "../../shared/sentencecase.ts";
import { drawArrow } from "../../shared/arrow.ts";
import { markKey } from "../panels.ts";
import type { LegendLine, LevelView, StatusView } from "../panels.ts";

/** Nothing, sea, coast, land (LevelView.squares). */
export const LEVEL_COLOURS = ["#0b0d12", "#1f4f7a", "#7a8a5a", "#b59a62"];

/** The status as label and value, in the order the panels show them. */
export function statusRows(s: StatusView): [string, string][] {
  return [
    ["Campaign", String(s.campaign)],
    ["Fuel", String(s.fuel)],
    ["Armour", String(s.armour)],
    ["Lives", String(s.lives)],
    ["Load", String(s.load)],
    ...ammoRows(s),
  ];
}

/** The rounds left and the score, where the view has them (the game's pause screen shows them on every page). */
export function ammoRows(s: StatusView): [string, string][] {
  const rows: [string, string][] = [];
  if (s.guns !== undefined) rows.push(["Guns", String(s.guns)]);
  if (s.hydras !== undefined) rows.push(["Hydras", String(s.hydras)]);
  if (s.hellfires !== undefined) rows.push(["Hellfires", String(s.hellfires)]);
  if (s.score !== undefined) rows.push(["Score", s.score.toLocaleString("en-GB")]);
  return rows;
}

/** A word or two of the game's capitals in plain case ("DESTROYED" as "Destroyed", "IN DANGER" as "In danger"); mixed case is kept. */
export function plainWords(text: string): string {
  return /[a-z]/.test(text) ? text : text.toLowerCase().replace(/^[a-z]/, (c) => c.toUpperCase());
}

/**
 * A briefing in sentence case. The ROM holds some in capitals, some in mixed case and some with
 * no capital to start a sentence: capitals go through sentenceCase, and every sentence's first
 * letter is made a capital. A list number at the start ("4. ", "1.") is taken off.
 */
export function briefText(brief: string): string {
  const body = brief.replace(/^\d+\.\s*/, "");
  const cased = /[a-z]/.test(body) ? body : sentenceCase(body);
  return cased.replace(/(^|[.!?]\s+)([a-z])/g, (_, a: string, c: string) => a + c.toUpperCase());
}

/** A mission's state for a list: the game's own word in plain case, or its count ("3 of 10"); "" where the view has none. */
export function missionState(line: LegendLine): string {
  if (line.count) return `${line.count[0]} of ${line.count[1]}`;
  return line.state ? plainWords(line.state) : missionDone(line) ? "Done" : "";
}

/** A mission is done: the game's own state says so, or (with no state read) no target is left and it is not one to protect. */
export function missionDone(line: LegendLine): boolean {
  return line.mission > 0 && (line.done ?? (line.total > 0 && line.left === 0 && !line.protect));
}

/** Which marks a map shows: the kinds the player hid with the key, or one line of the key alone (`only`, -1 for none), as the game's own map shows one list at a time. */
export interface MapLook {
  hidden: string[];
  only: number;
}

/** True when the marks of line `index` are shown. */
export function lineShown(legend: LegendLine[], index: number, look: MapLook | undefined): boolean {
  if (!look) return true;
  if (look.only >= 0) return index === look.only;
  return !look.hidden.includes(markKey(legend[index]));
}

/**
 * One row of the key for each kind of mark the player can show or hide: the missions' targets as
 * one, then each other line. `index` is a line of that kind (for its swatch).
 */
export function keyKinds(v: LevelView): { key: string; name: string; index: number; left: number; total: number }[] {
  const out: { key: string; name: string; index: number; left: number; total: number }[] = [];
  (v.legend ?? []).forEach((line, index) => {
    const key = markKey(line);
    const have = out.find((o) => o.key === key);
    if (have) {
      have.left += line.left;
      have.total += line.total;
    } else out.push({ key, name: line.type === "goal" ? "Missions" : line.name, index, left: line.left, total: line.total });
  });
  return out;
}

/** True when the view holds a whole level to draw. */
export function levelReady(v: LevelView): boolean {
  return v.on && v.width > 0 && v.squares.length === v.width * v.height;
}

/** A mark's shape and colour: by the line's type, and for enemies by their order in the key. */
export interface MarkLook {
  shape: "square" | "diamond" | "triangle" | "circle" | "cross" | "pad";
  colour: string;
  /** Size against a square of the map (1 = one square across). */
  size: number;
}

const ENEMY_COLOURS = ["#ff5a4d", "#ff9f1a", "#ff6fcf", "#c77dff", "#ffd0c8"];

/** How line `index` of the key is marked. */
export function markLook(legend: LegendLine[], index: number): MarkLook {
  const line = legend[index];
  switch (line?.type) {
    case "goal":
      return { shape: "diamond", colour: "#ff2d2d", size: 2.5 };
    case "enemy": {
      let nth = 0;
      for (let i = 0; i < index; i++) if (legend[i].type === "enemy") nth++;
      return { shape: "triangle", colour: ENEMY_COLOURS[nth % ENEMY_COLOURS.length], size: 1.9 };
    }
    case "fuel":
      return { shape: "circle", colour: "#ffd60a", size: 1.9 };
    case "ammo":
      return { shape: "circle", colour: "#4cc9f0", size: 1.9 };
    case "armour":
      return { shape: "cross", colour: "#7CFC5A", size: 2.1 };
    case "people":
      return { shape: "circle", colour: "#ffffff", size: 1.5 };
    case "landing":
      return { shape: "pad", colour: "#2f6bff", size: 2.6 };
    default:
      return { shape: "square", colour: "#454953", size: 0.9 };
  }
}

/** One mark, `across` canvas pixels wide, its middle at (x, y). A gone one is a faint outline. */
export function drawMark(ctx: CanvasRenderingContext2D, look: MarkLook, x: number, y: number, across: number, gone = false): void {
  const r = across / 2;
  const edge = Math.max(1, Math.round(across / 7));
  ctx.save();
  ctx.globalAlpha = gone ? 0.45 : 1;
  ctx.lineWidth = edge;
  ctx.strokeStyle = "#0b0d12";
  ctx.fillStyle = look.colour;
  ctx.beginPath();
  if (look.shape === "square" || look.shape === "pad") ctx.rect(x - r, y - r, across, across);
  else if (look.shape === "circle") ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (look.shape === "diamond") {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
  } else if (look.shape === "triangle") {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.lineTo(x - r, y + r);
    ctx.closePath();
  } else {
    const t = across / 3;
    ctx.rect(x - t / 2, y - r, t, across);
    ctx.rect(x - r, y - t / 2, across, t);
  }
  if (gone) {
    ctx.strokeStyle = look.shape === "square" ? "#15171c" : look.colour;
    ctx.stroke();
  } else {
    ctx.fill();
    ctx.stroke();
    if (look.shape === "pad") {
      ctx.fillStyle = "#ffffff";
      const t = Math.max(1, Math.round(across / 6));
      ctx.fillRect(x - r / 2 - t / 2, y - r / 2, t, r);
      ctx.fillRect(x + r / 2 - t / 2, y - r / 2, t, r);
      ctx.fillRect(x - r / 2, y - t / 2, r, t);
    }
  }
  ctx.restore();
}

/** The player's choice "Show all missions": off (the default) lists only the missions the game has revealed, as the original does. */
export const SHOW_ALL_MISSIONS = "Show all missions";

/** How many of the view's missions the game has not revealed yet (LegendLine.hidden). */
export function hiddenMissions(v: LevelView): number {
  return (v.legend ?? []).filter((l) => l.hidden).length;
}

/**
 * The key's lines in the order the panels list them: the missions, then the rest. With `hide`,
 * the missions the game has not revealed yet are left out (the panels always pass it; the PC page
 * not when the player chose "Show all missions").
 */
export function legendRows(v: LevelView, hide = false): { index: number; line: LegendLine; text: string; count: string }[] {
  const legend = v.legend ?? [];
  const rows = legend.map((line, index) => ({
    index,
    line,
    text: line.mission > 0 ? `${line.mission}. ${line.name}` : line.name,
    // Done by the game's own test where it is known, else when all its targets are gone (not one whose targets are to be kept); one whose targets the records do not name shows no count.
    count:
      line.total === 0 ? "" : missionDone(line) ? "done" : line.left === line.total ? String(line.total) : `${line.left}/${line.total}`,
  }));
  return [...rows.filter((r) => r.line.mission > 0 && !(hide && r.line.hidden)), ...rows.filter((r) => r.line.mission === 0)];
}

/**
 * Draws the level, `cell` canvas pixels a square, from the canvas's top left, with the marks
 * (buildings under everything, then enemies, pickups and people, then missions and the landing
 * zone) and an arrow for the helicopter (drawArrow). The canvas is sized by the caller. With `hide`, a mission the game has not revealed yet is not marked: its
 * buildings are drawn as buildings, its other targets not at all.
 */
export function drawLevel(ctx: CanvasRenderingContext2D, v: LevelView, cell: number, hide = false, look?: MapLook): void {
  const own = v.colours && v.colours.length === v.squares.length * 3 ? v.colours : null;
  for (let i = 0; i < v.squares.length; i++) {
    // The level's own colour where the view gives it (Jungle Strike), else sea, coast or land.
    ctx.fillStyle = own
      ? own.startsWith("000", i * 3)
        ? LEVEL_COLOURS[0]
        : `#${own.slice(i * 3, i * 3 + 3)}`
      : (LEVEL_COLOURS[v.squares.charCodeAt(i) - 48] ?? LEVEL_COLOURS[0]);
    ctx.fillRect((i % v.width) * cell, Math.floor(i / v.width) * cell, cell, cell);
  }
  // A mark is never smaller than 5 canvas pixels, however small the squares.
  drawMarks(
    ctx,
    v,
    (x, y) => [Math.round((x / 10) * cell), Math.round((y / 10) * cell)],
    (m) => Math.max(5, Math.round(m.size * cell)),
    hide,
    look,
  );
  if (v.at) drawArrow(ctx, (v.at.x / 10) * cell, (v.at.y / 10) * cell, v.at.angle, arrowLength(cell));
}

/**
 * The marks alone, for any map: `place` turns a mark's position (tenths of a square) into canvas
 * pixels and `across` gives a mark's size. Buildings under everything, then enemies, pickups and
 * people, then missions and the landing zone. With a `look`, only the lines it shows; a thing that
 * is gone is then drawn only for a mission or a building (fewer marks), and the marks of a line
 * shown alone get a white ring.
 */
export function drawMarks(
  ctx: CanvasRenderingContext2D,
  v: LevelView,
  place: (x: number, y: number) => [number, number],
  across: (look: MarkLook) => number,
  hide = false,
  look?: MapLook,
): void {
  const legend = v.legend ?? [];
  const looks = legend.map((_, i) => markLook(legend, i));
  const order = (type: string) => (type === "structure" ? 0 : type === "goal" || type === "landing" ? 2 : 1);
  for (let pass = 0; pass < 3; pass++) {
    for (const [mine, x, y, gone, alt] of v.marks ?? []) {
      // A line shown alone is shown even while its mission is not yet revealed: the player chose it.
      const alone = look !== undefined && look.only === mine;
      const line = hide && legend[mine]?.hidden && !alone ? (alt ?? -1) : mine;
      const mark = looks[line];
      if (!mark || order(legend[line].type) !== pass || !lineShown(legend, line, look)) continue;
      const type = legend[line].type;
      if (look && gone === 1 && !alone && type !== "goal" && type !== "structure") continue;
      const [px, py] = place(x, y);
      const size = across(mark);
      if (alone && gone !== 1) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, size * 0.95, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(2, Math.round(size / 5));
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();
      }
      drawMark(ctx, mark, px, py, size, gone === 1);
    }
  }
}

/** The helicopter's arrow is four squares long, and never shorter than 14 canvas pixels. */
export function arrowLength(cell: number): number {
  return Math.max(14, Math.round(cell * 4));
}
