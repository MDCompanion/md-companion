// The three Golden Axe games' second screen: who is near and what is left of them, the magic held, and the way
// through the stages. Each game reads its own memory into one view; the pages are plain pixels.
import type { PagePanel, PagePanels, PanelSize } from "../../companion-kit/src/pagepanels.ts";
import { el } from "./dom.ts";
import { drewAlready } from "./panelfit.ts";
import { Sheet } from "./sheet.ts";
import { closeWidth, GLYPH_H } from "./smallletters.ts";

export interface AxeSpot {
  /** Across the screen, and how deep into the ground, in the game's own dots. */
  x: number;
  z: number;
}
export interface AxeHero extends AxeSpot {
  number: number;
  name: string;
  lives: number;
  health: number;
  magic: number;
  /** The most the hero can hold, where the cartridge says. */
  most?: number;
  /** What a cast takes from each foe on screen, by the number held (the first is for none). */
  harm?: readonly number[];
  /** How many of those held that cast uses up, where it is not all of them. */
  spends?: readonly number[];
}
export interface AxeFoe extends AxeSpot {
  left: number;
  /** Its strength when unhurt, where known. */
  full?: number;
  /** Which fighter it is, for a game that keeps no full figure. */
  id?: string;
}
export interface AxeView {
  players: AxeHero[];
  foes: AxeFoe[];
  stage: number;
  stages: number;
  /** The stage as the game names it, where a number is not enough. */
  stageName?: string;
  continues?: number;
  /** What the game calls the figure in a player's health. */
  healthWord?: string;
}

const BACK = 0x0b1018;
const PLATE = 0x18222f;
const GROUND = 0x22301f;
const LINE = 0x4d6480;
const TEXT = 0xffffff;
const GOLD = 0xffd21e;
const HARM = 0xff9d3c;
const BLOOD = 0xff5a4a;
const PLAYER = [0x4aa8ff, 0x6df09a];
/** A foe this strong or stronger is drawn large. */
const LARGE = 48;

/** Device pixels a letter pixel for about Size 4 on the handheld's second screen, less where the page is small. */
const letters = (s: Sheet, unit: number): number =>
  Math.max(1, Math.min(Math.round(unit * 0.52), Math.floor(s.w / 280), Math.floor(s.h / 180)));
const fitting = (words: string, w: number, most: number): number =>
  Math.max(1, Math.min(most, Math.floor(w / Math.max(1, closeWidth(words)))));
const say = (s: Sheet, words: string, x: number, y: number, w: number, k: number, rgb = TEXT): void =>
  s.close(words, x, y, fitting(words, w, k), rgb);

/** How far a foe is from a player: depth counts double, since a blow only lands in line. */
const apart = (a: AxeSpot, b: AxeSpot): number => Math.abs(a.x - b.x) + 2 * Math.abs(a.z - b.z);
export const nearest = (v: AxeView): AxeFoe[] =>
  v.players.length ? [...v.foes].sort((a, b) => apart(a, v.players[0]) - apart(b, v.players[0])) : v.foes;

export function drawFight(s: Sheet, v: AxeView, unit: number): void {
  const k = letters(s, unit);
  const pad = k * 3;
  s.fill(0, 0, s.w, s.h, BACK);
  // The ground seen from above: the screen's width across, the line of attack down.
  const high = Math.floor(s.h * 0.3);
  s.fill(0, 0, s.w, high, GROUND);
  const foes = nearest(v).slice(0, 6);
  const middle = v.players[0]?.z ?? foes[0]?.z ?? 0;
  const side = GLYPH_H * k + pad;
  const mark = (at: AxeSpot, words: string, rgb: number): void => {
    const x = Math.round(Math.min(1, Math.max(0, at.x / 320)) * (s.w - side));
    const y = Math.round(Math.min(1, Math.max(0, (at.z - middle) / 128 + 0.5)) * (high - side));
    s.fill(x, y, side, side, rgb);
    s.closeCentred(words, { x, y, w: side, h: side }, y + ((side - GLYPH_H * k) >> 1), k, BACK);
  };
  for (const [i, f] of foes.entries()) mark(f, String(i + 1), (f.full ?? 0) >= LARGE ? GOLD : BLOOD);
  for (const p of v.players) mark(p, "P" + p.number, PLAYER[p.number - 1]);
  if (!foes.length) {
    s.closeCentred("No foes in sight.", { x: 0, y: 0, w: s.w, h: s.h }, high + pad * 3, k, TEXT);
    return;
  }
  const parts = Math.max(
    4,
    foes.reduce((n, f) => n + ((f.full ?? 0) >= LARGE ? 2 : 1), 0),
  );
  const part = Math.floor((s.h - high) / parts);
  let y = high;
  foes.forEach((f, i) => {
    const large = (f.full ?? 0) >= LARGE;
    const h = part * (large ? 2 : 1);
    s.fill(0, y + k, s.w, h - k, PLATE);
    if (large) s.frame({ x: 0, y: y + k, w: s.w, h: h - k }, k, GOLD);
    const big = Math.max(1, Math.min(large ? k * 2 : Math.round(k * 1.5), Math.floor((h - pad) / GLYPH_H)));
    const at = y + k + ((h - k - GLYPH_H * big) >> 1);
    s.close(String(i + 1), pad, at, big, large ? GOLD : BLOOD);
    const count = f.full ? `${f.left} of ${f.full}` : `${f.left} left`;
    const countAt = s.w - pad - closeWidth(count) * big;
    s.close(count, countAt, at, big, TEXT);
    const from = pad * 2 + closeWidth("8") * big + pad;
    const w = countAt - from - pad * 2;
    if (f.full && w > 0) {
      s.fill(from, at, w, GLYPH_H * big, 0x05080c);
      s.fill(from, at, (w * f.left) / f.full, GLYPH_H * big, large ? GOLD : BLOOD);
    }
    y += h;
  });
}

/** What the next cast does, and what one more would do. */
export function spellWords(p: AxeHero): string[] {
  if (!p.harm || !p.most) return [];
  const now = p.harm[p.magic] ?? 0;
  const lines = [now ? `Cast now: each foe loses ${now}` : "No magic to cast."];
  const spent = p.spends?.[p.magic];
  if (spent) lines.push(`That cast uses ${spent}.`);
  if (p.magic >= p.most) lines.push("Full: no stronger cast.");
  else {
    const next = p.harm.findIndex((h, n) => n > p.magic && h > now);
    if (next === p.magic + 1) lines.push(`With one more: loses ${p.harm[next]}`);
    else if (next > 0) lines.push(`Stronger at ${next}: loses ${p.harm[next]}`);
  }
  return lines;
}

export function drawMagic(s: Sheet, v: AxeView, unit: number, word: string): void {
  const k = letters(s, unit);
  const pad = k * 3;
  s.fill(0, 0, s.w, s.h, BACK);
  const wide = Math.floor(s.w / Math.max(1, v.players.length));
  const line = GLYPH_H * k + pad * 2;
  v.players.forEach((p, i) => {
    const x = i * wide;
    const w = wide - pad * 2;
    s.fill(x + k, k, wide - k * 2, s.h - k * 2, PLATE);
    say(s, v.players.length > 1 ? `P${p.number} ${p.name}` : p.name, x + pad, pad, w, k * 2, PLAYER[p.number - 1]);
    let y = pad * 3 + GLYPH_H * k * 2;
    const slots = p.most ?? Math.max(1, p.magic);
    const box = Math.max(1, Math.min(Math.floor(w / slots), Math.round(s.h * 0.16)));
    for (let n = 0; n < slots; n++) {
      const b = { x: x + pad + n * box, y, w: box - k * 2, h: Math.round(box * 1.2) };
      if (n < p.magic) s.fill(b.x, b.y, b.w, b.h, HARM);
      s.frame(b, k, n < p.magic ? GOLD : LINE);
    }
    y += Math.round(box * 1.2) + pad * 2;
    say(s, p.most ? `${word}: ${p.magic} of ${p.most}` : `${word}: ${p.magic}`, x + pad, y, w, k * 2, GOLD);
    y += GLYPH_H * k * 2 + pad * 3;
    for (const words of spellWords(p)) {
      say(s, words, x + pad, y, w, Math.round(k * 1.5), TEXT);
      y += line + pad;
    }
  });
}

export function drawJourney(s: Sheet, v: AxeView, unit: number): void {
  const k = letters(s, unit);
  const pad = k * 3;
  s.fill(0, 0, s.w, s.h, BACK);
  say(s, `Stage ${v.stageName ?? v.stage} of ${v.stages}`, pad, pad, s.w - pad * 2, k * 2, GOLD);
  const top = pad * 3 + GLYPH_H * k * 2;
  const step = Math.floor((s.w - pad * 2) / v.stages);
  const size = step - k * 2;
  s.fill(pad + (step >> 1), top + (size >> 1) - k, step * (v.stages - 1), k * 2, LINE);
  for (let n = 1; n <= v.stages; n++) {
    const b = { x: pad + (n - 1) * step + k, y: top, w: size, h: size };
    s.fill(b.x, b.y, b.w, b.h, n === v.stage ? GOLD : n < v.stage ? LINE : PLATE);
    s.frame(b, k, n === v.stage ? TEXT : LINE);
    const big = Math.max(1, Math.min(k * 2, Math.floor((size - pad) / GLYPH_H)));
    s.closeCentred(String(n), b, top + ((size - GLYPH_H * big) >> 1), big, n === v.stage ? BACK : TEXT);
  }
  let y = top + size + pad * 4;
  const row = (words: string, rgb: number): void => {
    say(s, words, pad, y, s.w - pad * 2, Math.round(k * 1.5), rgb);
    y += Math.round(GLYPH_H * k * 1.5) + pad * 2;
  };
  for (const p of v.players) row(`Player ${p.number}: lives ${p.lives}, ${v.healthWord ?? "health"} ${p.health}`, PLAYER[p.number - 1]);
  if (v.continues !== undefined) row(`Continues: ${v.continues}`, TEXT);
}

function picture(root: HTMLElement, view: unknown, size: PanelSize, draw: (s: Sheet, unit: number) => void): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
  if (w < 1 || h < 1) return;
  let canvas = root.querySelector<HTMLCanvasElement>("canvas.axe-page");
  if (!canvas) root.replaceChildren((canvas = el("canvas", "axe-page")));
  if (drewAlready(canvas, [view, dpr], size)) return;
  const sheet = new Sheet(w, h);
  draw(sheet, size.mm * dpr);
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w / dpr}px`;
  canvas.style.height = `${h / dpr}px`;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h), 0, 0);
}

/**
 * For a game that keeps no full figure: a foe seen arriving in an empty place is unhurt, so what it had then is its
 * full. A foe that was there already (the page opened, or a position loaded, in mid fight) gets none.
 */
export function rememberFull(read: (ram: Uint8Array) => AxeView | null): (ram: Uint8Array, frame?: number) => AxeView | null {
  let before: Map<string, number | undefined> | null = null;
  let last = 0;
  return (ram, frame = 0) => {
    const view = read(ram);
    if (frame < last || frame > last + 120) before = null;
    last = frame;
    if (!view) {
      before = null;
      return view;
    }
    const now = new Map<string, number | undefined>();
    for (const foe of view.foes) {
      const id = foe.id!;
      const full = before && (before.has(id) ? before.get(id) : foe.left);
      foe.full = full ? Math.max(full, foe.left) : undefined;
      now.set(id, foe.full);
    }
    before = now;
    return view;
  };
}

export function axePages(read: (ram: Uint8Array) => AxeView | null, word: string, arriving = false): PagePanels<AxeView | null> {
  const page = (id: string, title: string, draw: (s: Sheet, v: AxeView, unit: number) => void): PagePanel<AxeView | null> => ({
    id,
    title,
    draw(root, view, size) {
      if (!view) return root.replaceChildren(el("div", "axe-note", "Enter a stage."));
      picture(root, view, size, (s, unit) => draw(s, view, unit));
    },
  });
  return {
    oneScreenTabs: { top: true },
    ...(arriving ? { open: () => ({ observe: rememberFull(read) }) } : { views: () => read }),
    panels: [
      page("fight", "Fight", drawFight),
      page("magic", "Magic", (s, v, unit) => drawMagic(s, v, unit, word)),
      page("journey", "Journey", drawJourney),
    ],
    style: `.axe-page{display:block}.axe-note{font-size:calc(4.5 * var(--mm))}`,
  };
}
