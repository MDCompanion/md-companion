// The second screen's pages: Status with the guardian's strength, the Map, the Moves and the Difficulty. All but the
// map are drawn as plain pixels in the look of the game's own status bar, from its own rim, hearts and segments, so a
// test or a tool sees what the player sees.
import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import { keyLabel, newKeyMap, newPadMap, padButtonLabel } from "../../player/controls.ts";
import { type Hands, handsNow } from "../../player/hands.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext, foldRows } from "../shared/artmappanel.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { type Box, Sheet } from "../shared/sheet.ts";
import { closeWidth, GLYPH_H } from "../shared/smallletters.ts";
import { CRYSTAL, type Find, GUARDIANS, type Guardian, HARM, type Hero, hitsLeft, READY, RELEASES, SPARE_BUTTONS } from "./facts.ts";
import { type Bar, BAR_TILE, barOf, observer, type Shown, type View } from "./panels.ts";

const BACK = 0x0a0c26;
const PLATE = 0x1a1e4a;
const GOLD = 0xffc24a;
const TEXT = 0xffffff;
const SOFT = 0xb9d4ff;
const GOOD = 0x6df09a;
const BAD = 0xff6a5a;
const EMPTY = 0x343a70;

/** Device pixels a letter pixel for about Size 4 on the handheld's second screen, less where the page is small. */
const letters = (s: Sheet, unit: number): number =>
  Math.max(1, Math.min(Math.round(unit * 0.52), Math.floor(s.w / 300), Math.floor(s.h / 205)));
const fitting = (words: string, w: number, most: number): number =>
  Math.max(1, Math.min(most, Math.floor(w / Math.max(1, closeWidth(words)))));
/** Words on as many lines as they need. */
function wrap(words: string, w: number, k: number): string[] {
  const out: string[] = [];
  for (const word of words.split(" ")) {
    const line = out.length ? `${out[out.length - 1]} ${word}` : word;
    if (out.length && closeWidth(line) * k <= w) out[out.length - 1] = line;
    else out.push(word);
  }
  return out;
}

/** One of the bar's 8 x 8 pieces, by its number in the game's video memory, `k` device pixels a dot. */
function piece(s: Sheet, bar: Bar, number: number, x: number, y: number, k: number, mirrored = false): void {
  const from = (number - BAR_TILE) * 32;
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 8; col++) {
      const two = bar.tiles[from + row * 4 + (col >> 1)];
      const c = (col & 1 ? two & 15 : two >> 4) * 3;
      s.fill(x + (mirrored ? 7 - col : col) * k, y + row * k, k, k, (bar.rgb[c] << 16) | (bar.rgb[c + 1] << 8) | bar.rgb[c + 2]);
    }
}
const RIM = [0x5c, 0x5d, 0x5e, 0x5f];
/** The rim along the page's top, or a gold line until the game has shown its own. */
function rim(s: Sheet, bar: Bar | null, y: number, k: number): void {
  if (!bar) s.fill(0, y + k * 3, s.w, k * 2, GOLD);
  else for (let x = 0, i = 0; x < s.w; x += 8 * k, i++) piece(s, bar, RIM[i & 3], x, y, k);
}
const [HEART, NO_HEART] = [0x52, 0x53];
const [LIT, HALF, DARK] = [0x4f, 0x50, 0x51];
/** The eight hearts and the sixteen segments of the charge, as the game counts them. */
function hearts(s: Sheet, bar: Bar | null, health: number, x: number, y: number, k: number): void {
  const halves = health <= 0 ? 0 : ((health - 1) >> 2) + 1;
  for (let i = 0; i < 16; i++) {
    if (bar) piece(s, bar, i < halves ? HEART : NO_HEART, x + i * 8 * k, y, k, (i & 1) === 1);
    else s.fill(x + i * 8 * k, y + k, 7 * k, 6 * k, i < halves ? BAD : EMPTY);
  }
}
function charge(s: Sheet, bar: Bar | null, filled: number, x: number, y: number, k: number): void {
  const halves = filled >= 63 ? 32 : filled >> 1;
  for (let i = 0; i < 16; i++) {
    const lit = halves - i * 2;
    if (bar) piece(s, bar, lit >= 2 ? LIT : lit === 1 ? HALF : DARK, x + i * 8 * k, y, k);
    else s.fill(x + i * 8 * k, y + k, 7 * k, 6 * k, lit > 0 ? GOLD : EMPTY);
  }
}

const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
/** Crystals that bring the next life at the score as it stands. */
export const crystalsToLife = (h: Hero): number => Math.max(0, Math.ceil((h.nextLife - h.score) / CRYSTAL));

/** Draws the page and gives its button, or null where it has none. */
export function drawStatus(s: Sheet, v: View, unit: number): Box | null {
  const k = letters(s, unit);
  const pad = k * 3;
  const line = GLYPH_H * k + k * 3;
  const bar = barOf(v.bar);
  s.fill(0, 0, s.w, s.h, BACK);
  const h = v.hero;
  if (!h) {
    const all = { x: 0, y: 0, w: s.w, h: s.h };
    s.closeCentred("Start a game.", all, (s.h - GLYPH_H * k) >> 1, k, TEXT);
    return null;
  }
  const rimK = Math.max(1, k >> 1);
  rim(s, bar, 0, rimK);
  let y = rimK * 8 + pad;
  const fight = v.guardians.length > 0;
  // In a fight the bars stand beside their words, so that the guardian gets the room; else they fill the page.
  const hk = Math.max(1, fight ? Math.floor((s.w * 0.54) / 128) : Math.floor((s.w - pad * 2) / 128));
  const hits = hitsLeft(h.health, h.difficulty);
  const ready = h.charge >= READY;
  const down = h.health <= 0 ? "Life lost" : hits <= 1 ? "The next hit ends it" : `Down after ${hits} hits`;
  const say = (words: string, rgb: number): void => {
    const x = fight ? pad * 2 + 128 * hk + pad : pad;
    const n = fitting(words, s.w - x - pad, Math.round(k * 1.25));
    s.close(words, x, fight ? y + ((8 * hk - GLYPH_H * n) >> 1) : y + 8 * hk + k, n, rgb);
    y += fight ? 8 * hk + pad : 8 * hk + GLYPH_H * n + pad + k;
  };
  hearts(s, bar, h.health, pad, y, hk);
  say(down, hits <= 1 ? BAD : TEXT);
  charge(s, bar, h.charge, pad, y, hk);
  say(ready ? "Rocket ready" : "Rocket", ready ? GOOD : TEXT);
  if (!fight) y += pad;
  // Four figures side by side, each under its name.
  const figures: [string, string][] = [
    ["Spare lives", String(h.lives)],
    ["Continues", String(h.credits)],
    ["Score", String(h.score)],
    ["Next life at", String(h.nextLife)],
  ];
  const shares = [0.24, 0.23, 0.24, 0.29];
  const large = fight ? k * 2 : k * 3;
  let x = pad;
  const high = line + GLYPH_H * large + pad * 2;
  figures.forEach(([name, n], i) => {
    const w = Math.floor((s.w - pad) * shares[i]);
    s.fill(x, y, w - pad, high, PLATE);
    const box = { x, y, w: w - pad, h: high };
    s.closeCentred(name, box, y + pad, fitting(name, w - pad * 2, k), SOFT);
    const nk = fitting(n, w - pad * 3, large);
    s.closeCentred(n, box, y + pad + line + ((GLYPH_H * (large - nk)) >> 1), nk, TEXT);
    x += w;
  });
  y += high + pad;
  const need = crystalsToLife(h);
  const words = `${many(need, "crystal")} of ${CRYSTAL} points would bring the next life`;
  s.close(words, pad, y, fitting(words, s.w - pad * 2, k), TEXT);
  y += line + pad;
  const rest = { x: 0, y, w: s.w, h: s.h - y };
  if (fight) return drawGuardians(s, v.guardians, v.shown.how, rest, k);
  if (rest.h < line * 2) return null;
  s.fill(pad, rest.y, s.w - pad * 2, rest.h - pad, PLATE);
  const calm = wrap("A guardian's strength shows here, and how many blows it still needs.", s.w - pad * 6, k);
  calm.forEach((w, i) => {
    s.closeCentred(w, rest, rest.y + ((rest.h - pad - line * calm.length) >> 1) + i * line, k, SOFT);
  });
  return null;
}

/** A real guardian; the rest are enemies that stand a few blows. */
const great = (g: Guardian): boolean => g.kind in GUARDIANS || g.full >= 64;
const nameOf = (g: Guardian): string => GUARDIANS[g.kind]?.name ?? (great(g) ? "Guardian" : "Strong enemy");
/** What it still needs, in the blows a player strikes. */
export const blowsLeft = (left: number): string =>
  `${many(Math.ceil(left / HARM.rocket), "rocket burst")} or ${many(Math.ceil(left / HARM.sword), "sword blow")}`;

function drawGuardians(s: Sheet, all: readonly Guardian[], how: boolean, b: Box, k: number): Box | null {
  const pad = k * 3;
  const line = GLYPH_H * k + k * 3;
  const known = GUARDIANS[all[0].kind];
  const foot = known ? line + pad * 2 : 0;
  const button = known ? { x: pad, y: b.y + b.h - foot, w: closeWidth("How to beat it") * k + pad * 4, h: foot - pad } : null;
  // The answer goes over the lower half, so that the strength stays in sight.
  const said = known && how ? wrap(known.how, b.w - pad * 4, k) : [];
  const room = b.h - foot - (said.length ? said.length * line + pad : 0);
  const shown = all.slice(0, said.length && all.length > 1 ? 1 : 3);
  const each = Math.floor(room / shown.length);
  shown.forEach((g, i) => {
    const y = b.y + i * each;
    s.fill(pad, y, b.w - pad * 2, each - pad, PLATE);
    const n = shown.length > 1 || each < line * 5 ? Math.round(k * 1.25) : Math.round(k * 2.25);
    const count = `${g.left} of ${g.full}`;
    const cw = closeWidth(count) * n;
    const name = nameOf(g);
    const nk = fitting(name, b.w - cw - pad * 6, k);
    s.close(name, pad * 2, y + pad + (((n - nk) * GLYPH_H) >> 1), nk, GOLD);
    s.close(count, b.w - pad * 2 - cw, y + pad, n, TEXT);
    const top = y + pad * 2 + GLYPH_H * n;
    const lines = shown.length > 2 ? 0 : shown.length > 1 ? 1 : 2;
    const thick = Math.max(k * 3, Math.min(k * 32, each - pad * 2 - (top - y) - lines * line));
    s.fill(pad * 2, top, b.w - pad * 4, thick, EMPTY);
    s.fill(pad * 2, top, ((b.w - pad * 4) * g.left) / g.full, thick, BAD);
    if (lines < 1) return;
    const still = `Still ${blowsLeft(g.left)}`;
    s.close(still, pad * 2, top + thick + k * 3, fitting(still, b.w - pad * 4, k), TEXT);
    if (lines < 2) return;
    const now = g.open ? "Can be hurt now" : "Cannot be hurt now";
    s.close(now, pad * 2, top + thick + k * 3 + line, k, g.open ? GOOD : SOFT);
    const last = g.blow ? `The last blow took ${g.blow}` : "";
    s.close(last, b.w - pad * 2 - closeWidth(last) * k, top + thick + k * 3 + line, k, TEXT);
  });
  if (!button) return null;
  said.forEach((w, i) => {
    s.close(w, pad * 2, b.y + room + pad + i * line, k, TEXT);
  });
  s.fill(button.x, button.y, button.w, button.h, how ? PLATE : EMPTY);
  s.frame(button, Math.max(2, k >> 1), GOLD);
  s.closeCentred(how ? "Hide this" : "How to beat it", button, button.y + ((button.h - GLYPH_H * k) >> 1), k, TEXT);
  return button;
}

/** What the player finds the buttons under: on the keys, the controller or the screen, whichever is in use. */
export type Words = Record<"A" | "B" | "C" | "X", string> & { hands: Hands };
export function buttonWords(hands: Hands): Words {
  if (hands === "touch") return { A: "Sword", B: "Jump", C: "the third button", X: "Rocket", hands };
  const map = hands === "keys" ? newKeyMap(false, SPARE_BUTTONS.keys) : newPadMap(SPARE_BUTTONS.pad);
  try {
    map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
  } catch {
    // No storage: the app's own places.
  }
  const label = hands === "keys" ? keyLabel : padButtonLabel;
  const word = (button: string) => label(map.get(button).find((code) => code) ?? "") || "no button";
  return { A: word("A"), B: word("B"), C: word("C"), X: word("X"), hands };
}

export interface Move {
  name: string;
  press: string;
  does: string;
  /** What it takes from a guardian, or "" for a move that is not a blow. */
  harm: string;
}
export function moves(sword: string, jump: string, spare: string, hands: Hands): Move[] {
  return [
    { name: "Sword", press: `Tap ${sword}`, does: "A wave flies on from the blade", harm: String(HARM.sword) },
    {
      name: "Rocket burst",
      press: `Hold ${sword}, hold a direction, let go`,
      does: "Once the bar is full. Eight ways",
      harm: String(HARM.rocket),
    },
    { name: "Spin", press: `Hold ${sword}, let go with no direction`, does: "Clears small enemies round you", harm: String(HARM.spin) },
    ...(hands === "pad"
      ? [
          {
            name: "Burst by stick",
            press: "Push the right stick, let it go",
            does: "Charges, then flies where you pointed",
            harm: String(HARM.rocket),
          },
        ]
      : []),
    { name: "Charge and jump", press: `Hold ${spare}, jump with ${jump}`, does: `${spare} is the sword button once more`, harm: "" },
    { name: "Too long", press: "Half a minute with a full bar", does: "The pack blows up and stuns you", harm: "" },
  ];
}
export function drawMoves(s: Sheet, list: readonly Move[], bar: Bar | null, unit: number): void {
  const k = letters(s, unit);
  const pad = k * 3;
  s.fill(0, 0, s.w, s.h, BACK);
  const rimK = Math.max(1, k >> 1);
  rim(s, bar, 0, rimK);
  const head = rimK * 8 + pad + GLYPH_H * k + pad;
  const wide = closeWidth("Harm") * k + pad * 2;
  s.close("Move and buttons", pad * 2, rimK * 8 + pad, k, SOFT);
  s.close("Harm", s.w - wide, rimK * 8 + pad, k, SOFT);
  const high = Math.floor((s.h - head) / list.length);
  list.forEach((m, i) => {
    const y = head + i * high;
    s.fill(pad, y, s.w - pad * 2, high - k * 2, PLATE);
    const inside = s.w - pad * 3 - wide;
    const gap = Math.max(k, Math.floor((high - k * 2 - GLYPH_H * k * 2) / 3));
    s.close(m.name, pad * 2, y + gap, k, GOLD);
    const at = pad * 2 + (closeWidth(m.name) + 6) * k;
    s.close(m.press, at, y + gap, fitting(m.press, (m.harm ? inside : s.w - pad * 3) - at, k), TEXT);
    s.close(m.does, pad * 2, y + gap * 2 + GLYPH_H * k, fitting(m.does, inside, k), SOFT);
    if (!m.harm) return;
    const n = Math.round(k * 1.75);
    s.close(
      m.harm,
      s.w - wide + ((closeWidth("Harm") * k - closeWidth(m.harm) * n) >> 1),
      y + ((high - k * 2 - GLYPH_H * n) >> 1),
      n,
      TEXT,
    );
  });
}

/** The four steps beside each other: what the game changes from one to the next (the same in every release). */
export const STEPS = {
  lives: [3, 2, 1, 1],
  continues: [5, 3, 1, 0],
  harm: ["As usual", "As usual", "Half more", "One hit"],
  guardians: ["75%", "100%", "125%", "125%"],
};
export function drawDifficulty(s: Sheet, release: number, now: number, bar: Bar | null, unit: number): void {
  const k = letters(s, unit);
  const pad = k * 3;
  const line = GLYPH_H * k + k * 3;
  s.fill(0, 0, s.w, s.h, BACK);
  const rimK = Math.max(1, k >> 1);
  rim(s, bar, 0, rimK);
  const r = RELEASES[release];
  if (!r) return;
  const rows: [string, readonly (string | number)[]][] = [
    ["Lives", STEPS.lives],
    ["Continues", STEPS.continues],
    ["Hits on you", STEPS.harm],
    ["Guardians", STEPS.guardians],
    ["The end", STEPS.lives.map((_, i) => (i === 0 && r.short ? "Cut short" : "Whole"))],
  ];
  const first = Math.max(...rows.map(([name]) => closeWidth(name))) * k + pad * 3;
  const wide = Math.floor((s.w - first - pad) / 4);
  const top = rimK * 8 + pad;
  const notes = notesOf(release).flatMap((w) => wrap(w, s.w - pad * 4, k));
  const foot = notes.length * line + pad;
  const head = line * 2 + pad;
  const high = Math.floor((s.h - top - head - foot) / rows.length);
  r.steps.forEach((step, i) => {
    const b = { x: first + i * wide, y: top, w: wide - k, h: head + high * rows.length - k };
    s.fill(b.x, b.y, b.w, b.h, i === now ? 0x4a3a00 : PLATE);
    const lines = wrap(step, wide - pad, k);
    lines.forEach((w, l) => {
      s.closeCentred(w, b, top + pad + l * line + (lines.length === 1 ? line >> 1 : 0), fitting(w, wide - k * 2, k), GOLD);
    });
    rows.forEach(([, values], n) => {
      const word = String(values[i]);
      const f = fitting(word, wide - pad * 2, /^\d+$/.test(word) ? Math.round(k * 1.75) : k);
      s.closeCentred(word, b, top + head + n * high + ((high - GLYPH_H * f) >> 1), f, i === now ? TEXT : SOFT);
    });
    if (i === now) s.frame(b, Math.max(2, k >> 1), GOLD);
  });
  rows.forEach(([name], n) => {
    s.close(name, pad, top + head + n * high + ((high - GLYPH_H * k) >> 1), k, TEXT);
  });
  notes.forEach((w, i) => {
    s.close(w, pad, s.h - foot + pad + i * line, k, TEXT);
  });
}
/** What sets this release apart, and what it shares with the others. */
export function notesOf(release: number): string[] {
  const r = RELEASES[release];
  if (!r) return [];
  const offer =
    r.offered === 4 ? "Its menu offers all four." : `Its menu offers ${r.steps[0]} and ${r.steps[1]}. The other two need a code.`;
  const names =
    r.name === "US" ? "Its Easy is the European and Japanese Hard." : "The US release calls these Children, Easy, Normal and Hard.";
  return [`This is the ${r.name} release. ${offer}`, names, ...(r.short ? [`${r.steps[0]} stops before the last fight.`] : [])];
}

// ---- on the page --------------------------------------------------------------------------------------------------------

const taps = new WeakMap<HTMLElement, (x: number, y: number) => void>();
/** A page that is one picture of plain pixels. `draw` gives what a tap at a place on it does. */
function picture(
  root: HTMLElement,
  view: unknown,
  size: PanelSize,
  draw: (s: Sheet, unit: number) => Box | null,
  press?: () => void,
): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
  if (w < 1 || h < 1) return;
  let canvas = root.querySelector<HTMLCanvasElement>("canvas.rka-page");
  if (!canvas) {
    const made = (canvas = el("canvas", "rka-page"));
    made.addEventListener("click", (e) => {
      const at = made.getBoundingClientRect();
      const now = globalThis.devicePixelRatio || 1;
      taps.get(made)?.((e.clientX - at.left) * now, (e.clientY - at.top) * now);
    });
    root.replaceChildren(made);
  }
  if (drewAlready(canvas, [view, dpr], size)) return;
  const sheet = new Sheet(w, h);
  const b = draw(sheet, size.mm * dpr);
  taps.set(canvas, (x, y) => {
    if (b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) press?.();
  });
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w / dpr}px`;
  canvas.style.height = `${h / dpr}px`;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h), 0, 0);
}
const strange = (root: HTMLElement): void => {
  root.replaceChildren(el("div", "rka-empty", "Panels unavailable for this version."));
};

const status: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, v, size, tools) {
    if (v.release < 0) return strange(root);
    picture(
      root,
      [v.hero, v.guardians, v.shown.how, v.bar !== ""],
      size,
      (s, unit) => drawStatus(s, v, unit),
      () => tools?.act({ how: !v.shown.how } satisfies Partial<Shown>),
    );
  },
};
const movesPage: PagePanel<View> = {
  id: "moves",
  title: "Moves",
  draw(root, v, size) {
    if (v.release < 0) return strange(root);
    const words = buttonWords(handsNow());
    const list = moves(words[v.hero?.sword ?? "A"], words[v.hero?.jump ?? "B"], words.X, words.hands);
    picture(root, [list, v.bar !== ""], size, (s, unit) => {
      drawMoves(s, list, barOf(v.bar), unit);
      return null;
    });
  },
};
const difficulty: PagePanel<View> = {
  id: "difficulty",
  title: "Difficulty",
  draw(root, v, size) {
    if (v.release < 0) return strange(root);
    const now = v.hero?.difficulty ?? -1;
    picture(root, [now, v.bar !== ""], size, (s, unit) => {
      drawDifficulty(s, v.release, now, barOf(v.bar), unit);
      return null;
    });
  },
};

// ---- the map ------------------------------------------------------------------------------------------------------------

export const FINDS: Readonly<Record<Find, { letter: string; colour: string; text: string }>> = {
  way: { letter: "W", colour: "#5dff8a", text: "Way on" },
  life: { letter: "L", colour: "#ff8a7a", text: "Extra life" },
  banana: { letter: "B", colour: "#ffe25b", text: "Bananas, 4 hearts" },
  apple: { letter: "A", colour: "#ffb35b", text: "Apple, 1 heart" },
  crystal: { letter: "", colour: "#ff4a5a", text: "Crystal, 500 points" },
};
const ORDER: readonly Find[] = ["crystal", "apple", "banana", "way", "life"];
/** The page's key: what is still here, the best first. */
export const keyOf = (v: Pick<View, "things">): { find: Find; words: string }[] =>
  [...ORDER]
    .reverse()
    .map((find) => ({ find, n: v.things.filter((t) => t.find === find).length }))
    .filter(({ n }) => n > 0)
    .map(({ find, n }) => ({ find, words: n > 1 ? `${FINDS[find].text} x ${n}` : FINDS[find].text }));

function mark(o: ArtOverlayContext, x: number, y: number, colour: string, letter: string, px: number): void {
  const { ctx } = o;
  const p = o.mark(x, y, px * 0.75);
  if (!p) return;
  ctx.beginPath();
  if (letter) ctx.arc(p.x, p.y, px * 0.72, 0, 2 * Math.PI);
  else {
    const r = px * 0.45;
    ctx.moveTo(p.x, p.y - r);
    ctx.lineTo(p.x + r, p.y);
    ctx.lineTo(p.x, p.y + r);
    ctx.lineTo(p.x - r, p.y);
    ctx.closePath();
  }
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 2 * o.dpr;
  ctx.strokeStyle = "#000000";
  ctx.stroke();
  if (!letter) return;
  ctx.font = `bold ${Math.round(px)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#000000";
  ctx.fillText(letter, p.x, p.y);
}
/** The console's picture as a white frame, the finds when asked for, and Sparkster as a ring on top. */
export function overlay(o: ArtOverlayContext, v: View, letter: number): void {
  if (!v.at) return;
  const a = o.toCanvas(v.at.screenX, v.at.screenY);
  const b = o.toCanvas(v.at.screenX + 320, v.at.screenY + 224);
  o.ctx.strokeStyle = "#ffffff";
  o.ctx.lineWidth = 1.5 * o.dpr;
  o.ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  if (v.shown.finds)
    for (const find of ORDER)
      for (const t of v.things) if (t.find === find) mark(o, t.x, t.y - 8, FINDS[find].colour, FINDS[find].letter, letter * o.dpr);
  const p = o.mark(v.at.x, v.at.y - 24, 18 * o.dpr);
  if (!p) return;
  for (const [ink, wide] of [
    ["#000000", 8],
    ["#5fd0ff", 4],
  ] as const) {
    o.ctx.beginPath();
    o.ctx.arc(p.x, p.y, 14 * o.dpr, 0, 2 * Math.PI);
    o.ctx.strokeStyle = ink;
    o.ctx.lineWidth = wide * o.dpr;
    o.ctx.stroke();
  }
}

/** Stage dots across the page when a part opens round Sparkster: a little under three screens. */
const ACROSS = 900;
const LETTER = 4.4;
/** How the part opens: laid in rows or whole where that is large enough, else round him. */
export function opening(mapW: number, mapH: number, size: PanelSize): { folds: boolean; whole: boolean; mode: "fit" | number } {
  const near = size.width / ACROSS;
  // Measured with two lines of the key under it, so that a tap on the finds never lays the page out anew.
  const high = Math.max(1, size.height - 28 * size.mm);
  const folds = foldRows(mapW, mapH, size.width, high, "fit") !== null;
  const whole = near < Math.min(size.width / mapW, high / mapH);
  return { folds, whole, mode: folds || whole ? "fit" : near };
}

function mapState() {
  const canvas = el("canvas");
  return {
    canvas,
    controller: new ArtMapCanvas(canvas, "fit"),
    mode: "",
    key: "",
    loading: "",
    whole: false,
    picture: null as HTMLCanvasElement | null,
  };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof mapState>>();

function fillWords(words: HTMLElement, v: View, s: ReturnType<typeof mapState>, all: boolean, tools?: PanelTools): void {
  const key = v.shown.finds ? keyOf(v) : [];
  const title = v.place ? `Stage ${v.place.stage}, part ${v.place.part}` : "";
  const said = JSON.stringify([title, v.shown.finds, s.whole, all, key]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  const row = el("div", "rka-taps");
  row.append(el("span", "rka-title", title));
  const tap = (text: string, pressed: boolean, press: () => void): void => {
    const b = el("button", "rka-tap", text);
    b.type = "button";
    b.setAttribute("aria-pressed", String(pressed));
    b.onclick = press;
    row.append(b);
  };
  tap(v.shown.finds ? "Hide finds and ways" : "Show finds and ways", v.shown.finds, () =>
    tools?.act({ finds: !v.shown.finds } satisfies Partial<Shown>),
  );
  if (!all)
    tap(s.whole ? "Near me" : "Whole map", false, () => {
      s.whole = !s.whole;
      s.controller.zoomTo(s.whole ? "all" : "default");
      tools?.redraw();
    });
  words.replaceChildren(row);
  if (!v.shown.finds) return;
  const box = el("div", "rka-key");
  for (const { find, words: text } of key) {
    const letter = el("b", find === "crystal" ? "rka-gem" : "", FINDS[find].letter);
    letter.style.background = FINDS[find].colour;
    const one = el("span");
    one.append(letter, text);
    box.append(one);
  }
  if (!key.length) box.append(el("span", "", "Nothing lies here."));
  words.append(box);
}

const map: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    if (v.release < 0) return strange(root);
    const { place, at, art: key } = v;
    if (!place || !at || !key) {
      const why = !v.hero ? "Start a game." : place ? "Drawing this part" : "This part has no map: the game keeps no land for it.";
      root.replaceChildren(el("div", "rka-empty", why));
      return;
    }
    const s = maps.get(root) ?? mapState();
    maps.set(root, s);
    if (s.key !== key) {
      const bytes = recallArtPicture(key);
      if (bytes) {
        s.picture = artMapCanvas(bytes);
        s.key = key;
      } else if (tools?.store && v.stored && s.loading !== key) {
        s.loading = key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== key || !data || decodeArtMap(data)?.key !== key) return;
            s.picture = artMapCanvas(data);
            s.key = key;
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!s.picture || s.key !== key) {
      root.replaceChildren(el("div", "rka-empty", "Loading this part"));
      return;
    }
    let words = root.querySelector<HTMLElement>(".rka-words") ?? el("div", "rka-words");
    const { folds, whole, mode } = opening(place.width, place.height, size);
    if (s.mode !== `${key}/${mode}` || !root.contains(s.canvas)) {
      // A canvas of its own for each view: two views on one would both answer a drag.
      s.canvas = el("canvas");
      s.canvas.style.display = "block";
      s.controller = new ArtMapCanvas(s.canvas, mode);
      s.mode = `${key}/${mode}`;
      s.whole = false;
      const box = el("div", "rka-map");
      words = el("div", "rka-words");
      box.append(s.canvas, words);
      root.replaceChildren(box);
    }
    fillWords(words, v, s, folds || whole, tools);
    s.controller.update({
      areaKey: key,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - words.offsetHeight),
      target: { x: at.x, y: at.y - 24 },
      holdMs: 4000,
      fold: true,
      overlay: (o) => overlay(o, v, LETTER * size.mm),
    });
  },
};

const style = `
.rka-page{display:block}
.rka-map{display:flex;flex-direction:column;height:100%;background:#0a0c26}
.rka-empty{padding:calc(4*var(--mm));font-size:calc(5.2*var(--mm));color:#fff}
.rka-words{color:#fff;font-size:calc(5.2*var(--mm));line-height:1.2;padding:calc(1*var(--mm)) calc(1.5*var(--mm))}
.rka-taps{display:flex;align-items:center;gap:calc(2*var(--mm));white-space:nowrap}
.rka-title{color:#ffc24a;margin-right:auto}
.rka-tap{min-height:max(40px,calc(11*var(--mm)));padding:0 calc(3*var(--mm));font:inherit;color:#fff;background:#343a70;border:2px solid #ffc24a;border-radius:4px;cursor:pointer}
.rka-tap[aria-pressed=true]{background:#1a1e4a;color:#6df09a;border-color:#6df09a}
.rka-key{display:flex;flex-wrap:wrap;gap:calc(1*var(--mm)) calc(4*var(--mm));margin-top:calc(1.5*var(--mm))}
.rka-key span{display:flex;align-items:center;gap:calc(1.2*var(--mm))}
.rka-key b{display:inline-grid;place-items:center;width:1.35em;height:1.35em;border-radius:50%;color:#000}
.rka-key b.rka-gem{width:.8em;height:.8em;border-radius:0;transform:rotate(45deg);margin:0 .28em}
`;

export const pagePanels: PagePanels<View> = {
  first: "map",
  oneScreenTabs: { clear: { top: 32 } },
  style,
  observe: async (c) => observer(c.store, c.rom),
  panels: [status, map, movesPage, difficulty],
  // A guardian brings its strength forward; the land brings the map; a flight has no land.
  follow: (v) => (v.guardians.some(great) ? "status" : v.place ? "map" : v.hero ? "status" : null),
};
