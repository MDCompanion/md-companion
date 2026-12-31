// The Strike games' Weapons, Plan and Crew pages as plain pixels, in the pause screen's colours with
// plain letters, so every figure is clear. Pure: a test or a tool sees what the player sees. Each
// page gives the boxes a tap does something in.

import type { Box, Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import type { Tactics } from "./tactics.ts";

const SCREEN = 0x000000;
const BOX = 0x123a3a;
const HEAD = 0x226666;
const LINE = 0x3f8f8f;
const TEXT = 0xffffff;
const GOOD = 0x6cf03c;
const LOW = 0xeeee00;
const BAD = 0xff9a4a;
const BEST_BOX = 0x1e5a12;
const DANGER = 0x6a2410;

export type Tap =
  | { box: Box; foe: number }
  | { box: Box; zone: true }
  | { box: Box; mission: number }
  | { box: Box; map: number }
  | { box: Box; plan: boolean };
export interface Shown {
  /** The enemy the player tapped (0: the nearest). */
  foe: number;
  /** The table shows a danger zone's figures. */
  zone: boolean;
  /** The mission whose needs are written out (0: the first to do). */
  mission: number;
}
export interface Extra {
  plan: boolean;
  codes: { campaign: number; letters: string }[];
}

/** Letters about 28 device pixels high on the handheld's second screen (Size 4); figures and headings one Size up. */
const letters = (s: Sheet, unit: number): { k: number; big: number; pad: number; row: number; narrow: boolean } => {
  // The widest line of these pages is about 270 letter pixels; a side column leaves columns out and needs 205.
  const most = Math.max(1, Math.round(unit * 0.52));
  const narrow = Math.floor(s.w / 280) < most;
  const k = Math.max(1, Math.min(most, Math.floor(s.w / (narrow ? 205 : 280))));
  return { k, big: narrow ? k : k + 1, pad: Math.max(2, k * 2), row: GLYPH_H * k, narrow };
};
const middle = (b: Box, k: number) => b.y + Math.round((b.h - GLYPH_H * k) / 2);
function right(s: Sheet, words: string, x: number, y: number, k: number, rgb: number): void {
  s.close(words, x - closeWidth(words) * k, y, k, rgb);
}
/** Words over as many lines as they take, no more than `most`; gives the lines. */
export function wrapped(words: string, w: number, k: number, most = 9): string[] {
  const out: string[] = [];
  for (const word of words.split(" ")) {
    const last = out.at(-1);
    if (last !== undefined && closeWidth(`${last} ${word}`) * k <= w) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out.slice(0, most);
}
function button(s: Sheet, b: Box, words: string, k: number, on = false): void {
  s.fill(b.x, b.y, b.w, b.h, on ? DANGER : HEAD);
  s.frame(b, Math.max(2, k >> 1), LINE);
  s.closeCentred(words, b, middle(b, k), k, TEXT);
}
function say(s: Sheet, words: string, unit: number): void {
  const { k } = letters(s, unit);
  s.fill(0, 0, s.w, s.h, SCREEN);
  const lines = wrapped(words, s.w * 0.86, k);
  const step = GLYPH_H * k * 1.7;
  lines.forEach((line, i) => {
    s.closeCentred(line, { x: 0, y: 0, w: s.w, h: s.h }, Math.round(s.h / 2 + (i - lines.length / 2) * step), k, TEXT);
  });
}

/** What to shoot with what: the enemy near or tapped on top, then every kind that is left. */
export function drawWeapons(s: Sheet, t: Tactics, shown: Shown, armour: number, unit: number): Tap[] {
  if (!t.on || !t.weapons.length) {
    say(s, "In flight, compare shots per enemy for each weapon.", unit);
    return [];
  }
  const { k, big, pad, row, narrow } = letters(s, unit);
  const taps: Tap[] = [];
  s.fill(0, 0, s.w, s.h, SCREEN);
  const picked = t.foes.find((f) => f.kind === shown.foe);
  const near = t.near;
  const on = picked
    ? {
        title: picked.name,
        armour: picked.armour,
        hit: shown.zone && picked.hit >= 20 ? picked.hit * 2 : picked.hit,
        zone: shown.zone,
        shots: shown.zone ? picked.zone : picked.normal,
      }
    : near && { title: `Near: ${near.name}`, armour: near.armour, hit: near.hit, zone: near.zone, shots: near.shots };

  // The enemy in hand.
  const top = { x: 0, y: 0, w: s.w, h: Math.round(row * 7.6) };
  s.fill(top.x, top.y, top.w, top.h, on?.zone ? DANGER : BOX);
  if (on) {
    s.close(on.title, pad * 2, pad * 2, big, TEXT);
    right(s, `Armour ${on.armour}`, s.w - pad * 2, pad * 2, big, GOOD);
    const each = Math.floor((s.w - pad * 2) / t.weapons.length);
    const y = pad * 4 + GLYPH_H * big;
    t.weapons.forEach((weapon, i) => {
      const b = { x: pad + i * each, y, w: each - pad, h: Math.round(row * 3) };
      const best = i === on.shots.best;
      const short = !weapon.free && weapon.rounds < on.shots.needs[i];
      s.fill(b.x, b.y, b.w, b.h, best ? BEST_BOX : SCREEN);
      s.frame(b, best ? k : 2, best ? GOOD : LINE);
      s.close(weapon.name, b.x + pad * 2, b.y + pad, k, TEXT);
      const left = weapon.free ? "" : `${weapon.rounds} left`;
      s.close(left, b.x + pad * 2, b.y + b.h - pad - row, k, short ? BAD : TEXT);
      right(s, String(on.shots.needs[i]), b.x + b.w - pad * 2, middle(b, k * 2), k * 2, best ? GOOD : short ? BAD : TEXT);
    });
    const last = Math.ceil(armour / on.hit);
    const line = on.zone
      ? on.shots.best < 0
        ? "Danger zone! End the zone first."
        : `Danger zone! It takes ${on.hit} a hit. You last ${last}.`
      : `It takes ${on.hit} a hit. You last ${last} hits.`;
    s.close(line, pad * 2, top.h - row - pad * 1.5, k, last <= 3 ? BAD : LOW);
  } else {
    const lines = wrapped("No enemy near. The numbers are the shots each weapon needs. Green is the one to use.", s.w - pad * 6, k);
    lines.forEach((words, i) => {
      s.close(words, pad * 3, pad * 3 + i * row * 1.6, k, TEXT);
    });
  }
  if (picked) taps.push({ box: top, foe: 0 });

  // The table.
  const foot = { x: 0, y: s.h - Math.round(row * 2.1), w: s.w, h: Math.round(row * 2.1) };
  const heads = narrow ? t.weapons.map((w) => w.name) : ["Armour", ...t.weapons.map((w) => w.name), "Hit"];
  const first = narrow ? 0 : 1;
  const names = Math.max(...t.foes.map((f) => closeWidth(narrow ? f.name : `${f.name} x${f.left}`)), 20) * k + pad * 2;
  const wide = heads.map((h) => Math.max(closeWidth(h), closeWidth("000")) * k + pad * 1.5);
  const spare = Math.max(0, s.w - names - wide.reduce((a, b) => a + b, 0)) / heads.length;
  const ends: number[] = [];
  let x = names;
  for (const w of wide) ends.push((x += w + spare) - pad);
  const headY = top.h + pad;
  const headH = Math.round(row * 1.6);
  s.fill(0, headY, s.w, headH, HEAD);
  s.close(shown.zone ? "In a zone" : "Shots", pad * 2, middle({ x: 0, y: headY, w: 0, h: headH }, k), k, TEXT);
  heads.forEach((h, i) => {
    right(s, h, ends[i], middle({ x: 0, y: headY, w: 0, h: headH }, k), k, TEXT);
  });
  const from = headY + headH;
  const high = Math.min(Math.round(row * 2.2), Math.floor((foot.y - pad - from) / Math.max(1, t.foes.length)));
  t.foes.forEach((f, i) => {
    const b = { x: 0, y: from + i * high, w: s.w, h: high };
    const y = middle(b, k);
    const shots = shown.zone ? f.zone : f.normal;
    const here = f.kind === (picked?.kind ?? near?.kind);
    s.fill(b.x, b.y, b.w, b.h - 2, here ? HEAD : i % 2 ? SCREEN : BOX);
    s.close(f.name, pad * 2, y, k, TEXT);
    if (!narrow) s.close(`x${f.left}`, pad * 2 + (closeWidth(f.name) + 5) * k, y, k, LOW);
    if (!narrow) right(s, String(f.armour), ends[0], y, k, TEXT);
    shots.needs.forEach((n, j) => {
      const best = j === shots.best;
      const end = ends[j + first];
      const start = j + first > 0 ? ends[j + first - 1] : names;
      if (best) s.fill(start + pad * 1.5, b.y, end - start - pad, b.h - 2, BEST_BOX);
      right(s, String(n), end, y, k, best ? GOOD : TEXT);
    });
    const hit = shown.zone && f.hit >= 20 ? f.hit * 2 : f.hit;
    if (!narrow) right(s, String(hit), ends[ends.length - 1], y, k, hit >= 75 ? BAD : TEXT);
    taps.push({ box: b, foe: f.kind === shown.foe ? 0 : f.kind });
  });
  const half = { ...foot, x: s.w - Math.round(s.w * 0.42), w: Math.round(s.w * 0.42) };
  if (!narrow) s.close("Tap an enemy to keep it above.", pad, middle(foot, k), k, TEXT);
  button(s, half, shown.zone ? "Danger zone: on" : "Danger zone: off", k, shown.zone);
  taps.push({ box: half, zone: true });
  return taps;
}

/** The missions in the order to do them, what each counts, and what loses the campaign: after one tap. */
export function drawPlan(s: Sheet, t: Tactics, shown: Shown, extra: Extra, unit: number): Tap[] {
  const { k, big, pad, row, narrow } = letters(s, unit);
  if (!t.on || !t.goals.length) {
    say(s, "In flight, check mission order, requirements and how you can lose the campaign.", unit);
    return [];
  }
  if (!extra.plan) {
    say(s, "Which mission to do first and why, what each one needs, and what loses the campaign. It names missions still to come.", unit);
    const w = Math.min(s.w, closeWidth("Show the plan") * big + pad * 12);
    const b = { x: (s.w - w) >> 1, y: Math.round(s.h * 0.68), w, h: Math.round(row * 2.6) };
    button(s, b, "Show the plan", big);
    return [{ box: b, plan: true }];
  }
  const taps: Tap[] = [];
  s.fill(0, 0, s.w, s.h, SCREEN);
  const headH = Math.round(row * 1.6);
  // In a side column what loses the campaign goes under the missions.
  const side = narrow ? 0 : Math.round(s.w * 0.56);
  const left = narrow ? s.w : side - pad;
  const high = Math.round(row * 1.9);
  s.fill(0, 0, left, headH, HEAD);
  s.close("Missions", pad * 2, middle({ x: 0, y: 0, w: 0, h: headH }, k), k, TEXT);
  const lossY = narrow ? headH + t.goals.length * high + pad : 0;
  s.fill(side, lossY, s.w - side, headH, DANGER);
  s.close("Loses the campaign", side + pad * 2, middle({ x: 0, y: lossY, w: 0, h: headH }, k), k, TEXT);
  const chosen = t.goals.find((g) => g.mission === shown.mission) ?? t.goals.find((g) => g.first) ?? t.goals[0];
  t.goals.forEach((g, i) => {
    const b = { x: 0, y: headH + i * high, w: left, h: high };
    const y = middle(b, k);
    s.fill(b.x, b.y, b.w, b.h - 2, g === chosen ? HEAD : i % 2 ? SCREEN : BOX);
    s.close(`${g.mission}. ${g.name}`, pad * 2, y, k, g.done ? GOOD : TEXT);
    const state = g.done ? "Done" : g.first ? "First" : g.waits ? `After ${g.waits}` : "Open";
    right(s, state, b.w - pad * 2, y, k, g.done || g.first ? GOOD : g.waits ? BAD : LOW);
    taps.push({ box: b, mission: g.mission });
  });
  const rowsEnd = narrow ? Math.round(s.h - row * 14) : headH + 8 * high;
  const mend = t.seats && t.mend ? `Landed: ${t.mend} armour each` : "";
  const step = Math.min(
    Math.round(row * 1.5),
    Math.floor((rowsEnd - lossY - headH - pad) / Math.max(1, t.losses.length + (mend ? 1.2 : 0))),
  );
  t.losses.forEach((line, i) => {
    s.close(line, side + pad * 2, lossY + headH + pad + i * step, k, TEXT);
  });

  if (mend) s.close(mend, side + pad * 2, rowsEnd - row - pad, k, GOOD);

  // The mission in hand, and the people on board.
  const foot = { x: 0, y: s.h - Math.round(row * 2.1), w: s.w, h: Math.round(row * 2.1) };
  const box = { x: 0, y: rowsEnd + pad, w: s.w, h: foot.y - rowsEnd - pad * 2 };
  s.fill(box.x, box.y, box.w, box.h, BOX);
  let y = box.y + pad * 1.5;
  s.close(`${chosen.mission}. ${chosen.name}`, pad * 2, y, k, GOOD);
  y += Math.round(row * 1.5);
  const room = Math.max(1, Math.floor((box.y + box.h - y) / (row * 1.42)));
  const why = chosen.why ? wrapped(`${chosen.why}.`, s.w - pad * 4, k, 2) : [];
  const needs = wrapped(
    chosen.done ? "Done." : chosen.needs ? `${chosen.needs}.` : "The tables do not say. Read its briefing on Status and missions.",
    s.w - pad * 4,
    k,
    Math.max(1, room - why.length),
  );
  for (const [lines, rgb] of [
    [needs, TEXT],
    [why, LOW],
  ] as const)
    for (const line of lines) {
      s.close(line, pad * 2, y, k, rgb);
      y += Math.round(row * 1.42);
    }
  const people = t.seats ? `On board ${t.load} of ${t.seats}.` : "No seats for people here.";
  s.close(people, pad, middle(foot, k), k, t.seats && t.load >= t.seats ? BAD : TEXT);
  const hide = { ...foot, x: s.w - closeWidth("Hide") * k - pad * 6, w: closeWidth("Hide") * k + pad * 6 };
  button(s, hide, "Hide", k);
  taps.push({ box: hide, plan: false });
  if (chosen.at.length) {
    const w = closeWidth("On the map") * k + pad * 5;
    const map = { ...foot, x: hide.x - w - pad, w };
    button(s, map, "On the map", k);
    taps.push({ box: map, map: chosen.mission });
  }
  return taps;
}

/** The co-pilots and the vehicles side by side, and the campaign codes met so far. */
export function drawCrew(s: Sheet, t: Tactics, extra: Extra, unit: number): Tap[] {
  const { k, pad, row, narrow } = letters(s, unit);
  s.fill(0, 0, s.w, s.h, SCREEN);
  const cols = Math.max(1, Math.floor(s.w / (closeWidth("8: WWWWWWWWWWW") * k + pad * 3)));
  const rows = 3 + t.copilots.length + t.vehicles.length * 2 + Math.max(1, Math.ceil(extra.codes.length / cols));
  const high = Math.min(Math.round(row * 1.62), Math.floor((s.h - pad * 3) / rows));
  let y = 0;
  const line = (cells: string[], ends: number[], rgb: (i: number) => number, back: number) => {
    s.fill(0, y, s.w, high - 2, back);
    const at = middle({ x: 0, y, w: 0, h: high }, k);
    s.close(cells[0], pad * 2, at, k, rgb(0));
    cells.slice(1).forEach((c, i) => {
      right(s, c, ends[i], at, k, rgb(i + 1));
    });
    y += high;
  };
  const across = (parts: number[]) => parts.map((p) => Math.round(s.w * p) - pad * 2);
  // Desert Strike's co-pilots all reload alike: no column for it.
  const rates = t.copilots.some((c) => c.rate !== undefined);
  const crew = across(narrow ? (rates ? [0.62, 0.8, 1] : [0.75, 1]) : rates ? [0.5, 0.67, 0.83, 1] : [0.55, 0.75, 1]);
  const heads = narrow ? ["Co-pilots", "Reach", "Winch", "Load"] : ["Co-pilots", "Fires from", "Winch", "Reloads"];
  line([...heads.slice(0, rates ? 4 : 3), ...(narrow ? [] : [""])], crew, () => TEXT, HEAD);
  const most = (key: "reach" | "winch" | "rate") => Math.max(...t.copilots.map((c) => c[key] ?? 0));
  const [reach, winch, rate] = [most("reach"), most("winch"), most("rate")];
  t.copilots.forEach((c, i) => {
    const best = [false, c.reach === reach, c.winch === winch, ...(rates ? [c.rate === rate] : [])];
    const state = c.missing ? "Missing" : t.on && c.chosen ? "With you" : "";
    const cells = [c.name, String(c.reach), String(c.winch), ...(rates ? [`x${c.rate}`] : [])];
    line(
      narrow ? cells : [...cells, state],
      crew,
      (n) => (n === cells.length || (n === 0 && c.missing) ? (c.missing ? BAD : GOOD) : best[n] ? GOOD : TEXT),
      t.on && c.chosen ? 0x1a4a4a : i % 2 ? SCREEN : BOX,
    );
  });
  y += pad;
  const garage = across([0.55, 0.75, 1]);
  line([t.vehicles.length > 1 ? "Vehicles" : "You fly", "Armour", "Seats", "Fuel"], garage, () => TEXT, HEAD);
  t.vehicles.forEach((v, i) => {
    const back = v.now ? 0x1a4a4a : i % 2 ? SCREEN : BOX;
    line(
      [v.name, String(v.armour), String(v.seats), narrow ? (v.burns ? "Yes" : "No") : v.burns ? "Burns it" : "Needs none"],
      garage,
      (n) => (n === 0 && v.now ? GOOD : TEXT),
      back,
    );
    y -= 2;
    line([v.weapons], [], () => LOW, back);
  });
  y += pad;
  line(["Codes you have reached"], [], () => TEXT, HEAD);
  if (!extra.codes.length) line(["A code stays here once you win it or type it."], [], () => TEXT, SCREEN);
  for (let i = 0; i < extra.codes.length; i += cols) {
    extra.codes.slice(i, i + cols).forEach((c, n) => {
      const x = pad * 2 + n * Math.floor(s.w / cols);
      s.close(`${c.campaign}:`, x, y + pad, k, GOOD);
      s.close(c.letters, x + 11 * k, y + pad, k, TEXT);
    });
    y += high;
  }
  return [];
}
