// Comix Zone's panels: Page (the comic page drawn in as the game draws it, where the hero is and
// the ways on, with his health and items beside it), Moves (the buttons as the game has dealt
// them, the moves and what each costs) and Health (what takes or gives health). Everything shown
// is read from work RAM and the ROM or was seen on the running game; nothing is written to the
// game. Browser only.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { type ArtMapPicture, decodeArtMap } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { Page } from "../pages.ts";
import { type Card, COSTS, moves, share } from "./card.ts";
import { type MoreHint, observer, type SwitchHints, type UseItem, type Views } from "./observer.ts";
import { drawPage, framesToDraw, MARGIN, markSpot, regionOf } from "./pagepicture.ts";
import { artKey } from "./pagetracker.ts";

// A sheet of comic paper in our own drawing: black ink, yellow caption boxes for the headings in
// slanted capitals, white boxes for what can be pressed. The game's own letters are not used: it
// draws them into strips of sprite tiles, each letter as wide as it needs, so there is no tile
// per letter in video memory for the shared theme to read. Body text is 5 of the page's units
// (40 device pixels on a 1280 by 960 second screen), headings a quarter more.
//
// The Page panel is laid out by numbers (pageLayout), not by the flow of its words: the sheet and
// the three slots are placed first and are always whole, whatever the screen; words come after,
// one line each, and only as many lines as there is room for.
const css = `
.cz { box-sizing:border-box; background:#eee6d0; color:#100e14; font-size:calc(5 * var(--mm)); line-height:1.3; }
.cz.plain { height:100%; overflow-y:auto; overscroll-behavior:contain; touch-action:pan-y; display:grid; align-content:start; gap:.25em; padding:calc(1.5 * var(--mm)) calc(2 * var(--mm)); }
.cz h3 { justify-self:start; margin:.15em 0 .1em; padding:.05em .45em; background:#ffd800; border:.12em solid #100e14; box-shadow:.14em .14em 0 #100e14; font-size:1.25em; font-weight:800; font-style:italic; line-height:1.3; text-transform:uppercase; letter-spacing:.02em; }
.cz .row, .cz .slot, .cz .keys { font-weight:600; }
.cz .row { display:flex; align-items:baseline; justify-content:space-between; gap:0 .8em; }
.cz .row span:first-child { flex:1 1 auto; }
.cz .row b { flex:none; text-align:right; font-variant-numeric:tabular-nums; }
.cz .keys { display:grid; grid-template-columns:repeat(3,1fr); gap:.3em; }
.cz .keys div { display:flex; align-items:baseline; gap:.4em; min-width:0; }
.cz kbd { flex:none; min-width:1.5em; padding:0 .25em; background:#fff; border:.1em solid currentColor; border-radius:.3em; font:inherit; font-weight:700; text-align:center; }
.cz .cost { color:#a81a12; }
.cz .gain { color:#14713a; }
.cz .note { opacity:.8; }
.cz .bar { height:.7em; background:#fff; border:.12em solid currentColor; }
.cz .bar i { display:block; height:100%; background:#22a04a; }
.cz .bar i.low { background:#d6281e; }
.czpage { position:relative; overflow:hidden; background:#1a1826; }
.czpage > * { position:absolute; box-sizing:border-box; margin:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.czpage canvas { display:block; width:100%; height:100%; }
.czpage .me, .czpage .it { position:absolute; box-sizing:border-box; transform:translate(-50%,-50%); }
.czpage .me { width:2.4%; aspect-ratio:1; border-radius:50%; background:#ec3428; border:.14em solid #fff; outline:.12em solid #100e14; }
.czpage .it { width:1.5%; aspect-ratio:1; background:#00bed6; border:.1em solid #100e14; transform:translate(-50%,-50%) rotate(45deg); }
.czpage .paper { background:#eee6d0; }
.czpage .head { display:flex; align-items:center; box-shadow:none; }
.czpage .ln { padding:0 .2em; font-weight:600; }
.czpage .ln.note { font-weight:400; }
.czpage .hp { display:flex; align-items:center; gap:.5em; padding:0 .2em; font-weight:700; }
.czpage .hp .bar { flex:1 1 auto; height:55%; }
.czpage .slot { display:flex; align-items:center; gap:.4em; padding:0 .4em; background:#fff; color:inherit; border:.12em solid #100e14; font:inherit; font-weight:600; text-align:left; cursor:pointer; }
.czpage .slot span { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.czpage .slot.two { flex-direction:column; align-items:flex-start; justify-content:center; gap:0; line-height:1.15; }
.czpage .slot.two kbd { min-width:0; padding:0; border:0; background:none; font-size:.7em; opacity:.75; }
.czpage .slot:disabled { background:#eee6d0; border-style:dashed; cursor:default; }
.czpage .slot:disabled span { opacity:.6; }
.czpage .slot:focus-visible, .czpage .sw:focus-visible, .czpage .hint:focus-visible { outline:.18em solid #ffd800; outline-offset:-.3em; }
.czpage .sw, .czpage .hint { background:#fff; color:inherit; border:.12em solid #100e14; font:inherit; font-weight:600; text-align:left; cursor:pointer; padding:0 .5em; }
.czpage .sw { display:flex; align-items:center; justify-content:space-between; gap:.5em; }
.czpage .sw b { flex:none; padding:0 .4em; border:.1em solid #100e14; background:#eee6d0; }
.czpage .sw.on b { background:#ffd800; }
.czpage .hint { background:#ffd800; white-space:normal; overflow-y:auto; line-height:1.25; padding:.3em .5em; }
.czpage .hint.shut { display:flex; align-items:center; justify-content:center; font-weight:800; font-style:italic; text-transform:uppercase; }
.czpage .hint p { margin:0; }
.czpage .hint p + p { margin-top:.3em; font-weight:700; }
`;

/** The panel's box, emptied to draw in; null when `shown` (the part of the views it shows) is already drawn at this size. */
function box(root: HTMLElement, shown: unknown, size: PanelSize): HTMLElement | null {
  let host = root.querySelector<HTMLElement>(".cz.plain");
  if (!host) {
    host = el("div", "cz plain");
    root.replaceChildren(host);
  }
  // Whatever the screen, the last line can be reached: the panel scrolls inside its own height.
  host.style.maxHeight = `${size.height}px`;
  if (drewAlready(host, shown, size)) return null;
  host.replaceChildren();
  return host;
}

function row(left: string, right: string, rightClass = ""): HTMLElement {
  const line = el("div", "row");
  line.append(el("span", "", left), el("b", rightClass, right));
  return line;
}

function keys(lines: readonly { button: string; does: string }[]): HTMLElement {
  const grid = el("div", "keys");
  for (const l of lines) {
    const cell = el("div");
    cell.append(el("kbd", "", l.button), el("span", "", l.does));
    grid.append(cell);
  }
  return grid;
}

const costText = (cost: number): string => (cost ? `-${share(cost)}` : "free");

/** "Episode 2, page 1" for page 2 of 0 to 5. */
export const pageName = (index: number): string => `Episode ${Math.floor(index / 2) + 1}, page ${(index % 2) + 1}`;

/** What the ways on from a panel are, in a few words: a line beside the sheet holds about twenty letters. */
export function waysOn(page: Page, here: number): string {
  const exits = page.panels[here]?.exits ?? [];
  if (exits.length === 0) return "No way on yet";
  if (exits.some((exit) => exit.to === null)) return `Page ends: ${exits[0].way}`;
  const ways = exits.map((exit) => exit.way);
  return exits.length > 1 ? `Split: ${ways.join(" or ")}` : `Way on: ${ways[0]}`;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where everything on the Page panel goes, in the panel's own pixels. */
export interface PageLayout {
  /** The slots beside the sheet, or in a row under it. */
  mode: "beside" | "stacked";
  sheet: Box;
  slots: [Box, Box, Box];
  /** The letter size of ordinary words, and of the heading. */
  font: number;
  health: Box | null;
  /** The hints' switch, where there is room for something to tap. */
  toggle: Box | null;
  /** The Hint button, which opens into the hint's words: only when a hint is to be shown. */
  hint: Box | null;
  heading: Box | null;
  /** Room for words, a line each, top to bottom: as many as fit, four at most; none beside a hint. */
  lines: Box[];
}

/** The sheet's own size: every page is 832 by 960 with the paper's margin round it. */
const SHEET = { width: 832 + MARGIN * 2, height: 960 + MARGIN * 2 };
const MAX_LINES = 4;

/**
 * The Page panel for a screen of this size. The sheet and the three slots come first and are
 * always whole; then the health bar, the hints' switch, the heading and lines of words, each only
 * if it fits. With `hint` (the switch is on and this frame has a hint) the Hint button takes the
 * room of the lines. Of the two arrangements, the one that gives the bigger sheet is taken.
 */
export function pageLayout(size: PanelSize, hint = false): PageLayout {
  const u = size.mm;
  const pad = u;
  const gap = u;
  const font = 5 * u;
  const line = 6.5 * u;
  const innerW = Math.max(0, size.width - pad * 2);
  const innerH = Math.max(0, size.height - pad * 2);
  const aspect = SHEET.width / SHEET.height;
  // What comes after the sheet and the slots, in the order it is given room.
  const tap = 12 * u;
  const extras = (rest: number) => {
    const health = rest >= 6 * u + gap;
    if (health) rest -= 6 * u + gap;
    const toggle = rest >= tap + gap;
    if (toggle) rest -= tap + gap;
    if (hint && toggle && rest >= tap) {
      // The hint: the heading too if a good box is left beside it, and all the rest for the words.
      const heading = rest >= 8.5 * u + gap + tap * 2;
      if (heading) rest -= 8.5 * u + gap;
      return { health, toggle, heading, lines: 0, hint: rest };
    }
    // The first line of words says the way on: it comes before the heading.
    const first = rest >= line;
    if (first) rest -= line;
    const heading = first && rest >= 8.5 * u + gap;
    if (heading) rest -= 8.5 * u + gap;
    return { health, toggle, heading, lines: (first ? 1 : 0) + Math.max(0, Math.min(MAX_LINES - 1, Math.floor(rest / line))), hint: 0 };
  };
  const column = (x: number, y: number, w: number, slots: [Box, Box, Box] | null, slotH: number, extra: ReturnType<typeof extras>) => {
    // The slots come first, so that nothing that comes and goes below can move them.
    let heading: Box | null = null;
    const stacked: [Box, Box, Box] = slots ?? [
      { x, y, w, h: slotH },
      { x, y: y + slotH + gap, w, h: slotH },
      { x, y: y + (slotH + gap) * 2, w, h: slotH },
    ];
    if (slots === null) y += slotH * 3 + gap * 3;
    const health = extra.health ? { x, y, w, h: 6 * u } : null;
    if (health) y += 6 * u + gap;
    if (extra.heading) {
      heading = { x, y, w, h: 8.5 * u };
      y += 8.5 * u + gap;
    }
    const toggle = extra.toggle ? { x, y, w, h: tap } : null;
    if (toggle) y += tap + gap;
    const lines: Box[] = [];
    for (let i = 0; i < extra.lines; i++) lines.push({ x, y: y + i * line, w, h: line });
    return { slots: stacked, health, toggle, hint: extra.hint ? { x, y, w, h: extra.hint } : null, heading, lines };
  };

  const beside = (): PageLayout | null => {
    const sheetH = innerH;
    const sheetW = Math.floor(sheetH * aspect);
    const x = pad + sheetW + gap * 2;
    const w = size.width - pad - x;
    if (w < 22 * u) return null;
    const slotH = Math.min(12 * u, (innerH - gap * 2) / 3);
    const extra = extras(innerH - slotH * 3 - gap * 2 - gap);
    return { mode: "beside", sheet: { x: pad, y: pad, w: sheetW, h: sheetH }, font, ...column(x, pad, w, null, slotH, extra) };
  };
  const stacked = (): PageLayout => {
    const slotH = Math.min(12 * u, innerH * 0.3);
    let sheetW = innerW;
    let sheetH = sheetW / aspect;
    const most = innerH - slotH - gap;
    if (sheetH > most) {
      sheetH = most;
      sheetW = sheetH * aspect;
    }
    sheetW = Math.floor(sheetW);
    sheetH = Math.floor(sheetH);
    const y = pad + sheetH + gap;
    const w = (innerW - gap * 2) / 3;
    const slots: [Box, Box, Box] = [0, 1, 2].map((i) => ({ x: pad + i * (w + gap), y, w, h: slotH })) as [Box, Box, Box];
    const extra = extras(innerH - sheetH - gap - slotH - gap);
    return {
      mode: "stacked",
      sheet: { x: pad + Math.floor((innerW - sheetW) / 2), y: pad, w: sheetW, h: sheetH },
      font,
      ...column(pad, y + slotH + gap, innerW, slots, slotH, extra),
    };
  };
  const a = beside();
  const b = stacked();
  return a && a.sheet.w * a.sheet.h >= b.sheet.w * b.sheet.h ? a : b;
}

/** A shorter name for a slot too narrow for the whole one. */
const SHORT: Record<string, string> = { "Super-hero fist": "Fist", "Mystery item": "Mystery", "Iced tea": "Tea" };
/** A letter's width as a share of its size, taken on the wide side so that a word said to fit does. */
const LETTER = 0.62;
/** No letters smaller than this many of the page's units (30 device pixels on the Duo's lower screen). */
const SMALLEST = 3.7;

/** The letter size at which a line of words fits its width: the usual size, or smaller down to the smallest. */
export function fitFont(text: string, width: number, font: number, unit: number, letter = LETTER): number {
  return Math.max(Math.min(font, SMALLEST * unit), Math.min(font, width / Math.max(1, text.length * letter)));
}

/**
 * The letter size at which paragraphs of words, wrapped, fit a box: the usual size if they fit,
 * else smaller down to the smallest (the box then scrolls). Lines are reckoned at 1.25 of the size.
 */
export function wrapFont(paragraphs: readonly string[], width: number, height: number, font: number, unit: number): number {
  const least = Math.min(font, SMALLEST * unit);
  for (let size = font; size > least; size -= Math.max(0.5, font / 20)) {
    const perLine = Math.max(1, Math.floor(width / (LETTER * size)));
    const rows = paragraphs.reduce((sum, text) => sum + Math.ceil(text.length / perLine), 0);
    if (rows * size * 1.25 <= height) return size;
  }
  return least;
}

/** The words of a slot and their letter size for the width it has: the whole name, a shorter one, then smaller letters. */
export function slotWords(name: string, width: number, font: number): { text: string; font: number } {
  const fits = (text: string, size: number) => text.length * LETTER * size <= width;
  if (fits(name, font)) return { text: name, font };
  const short = SHORT[name] ?? name;
  if (fits(short, font)) return { text: short, font };
  // A cut word says less than a small one: in a narrow column the letters go under the smallest size of
  // the lines, down to twelve pixels.
  return { text: short, font: Math.max(Math.min(font, 12), Math.min(font, width / (short.length * LETTER))) };
}

// The pictures of the panels, as read from the game's storage, by name.
const pictures = new Map<string, { stamp: number; picture: ArtMapPicture }>();
const asked = new Map<string, number>();
// The page's tools as last given, for a tap that comes later.
let tools: PanelTools | undefined;
// What each sheet shows now: the page, which frames, and each frame's part and picture.
const drawn = new WeakMap<object, { page: number; frames: string; parts: string[] }>();

/** The pictures this page of the views needs, asking storage for any that are new. */
function artFor(views: Views): Map<number, ArtMapPicture> {
  const art = new Map<number, ArtMapPicture>();
  for (const [panel, stamp] of Object.entries(views.page.art)) {
    const key = artKey(views.page.index, Number(panel));
    const have = pictures.get(key);
    if (have) art.set(Number(panel), have.picture);
    const page = tools;
    if (have?.stamp === stamp || asked.get(key) === stamp || !page?.store) continue;
    asked.set(key, stamp);
    void page.store
      .get(key)
      .then((bytes) => {
        const picture = bytes && decodeArtMap(bytes);
        if (!picture) return;
        pictures.set(key, { stamp, picture });
        page.redraw();
      })
      .catch(() => {})
      .finally(() => {
        if (asked.get(key) === stamp) asked.delete(key);
      });
  }
  return art;
}

function place(part: HTMLElement, at: Box | null): void {
  part.hidden = !at;
  if (!at) return;
  part.style.left = `${Math.round(at.x)}px`;
  part.style.top = `${Math.round(at.y)}px`;
  part.style.width = `${Math.floor(at.w)}px`;
  part.style.height = `${Math.floor(at.h)}px`;
}

/** Draws the sheet: all of it for a new page, and after that only the frames whose part or picture changed. */
function drawSheet(canvas: HTMLCanvasElement, views: Views, layout: Page, art: Map<number, ArtMapPicture>): void {
  const { page } = views;
  const context = canvas.getContext("2d");
  if (!context) return;
  const seen = new Set(page.trail);
  const parts = layout.panels.map((panel) => {
    const part = panel.index === page.here ? "here" : seen.has(panel.index) ? "seen" : "ahead";
    return `${part}:${pictures.get(artKey(page.index, panel.index))?.stamp ?? 0}`;
  });
  const frames = framesToDraw(layout, page.here)
    .map((panel) => panel.index)
    .join();
  const before = drawn.get(canvas);
  // Items on the floor and the hero are marks laid over the sheet, so a thrown knife redraws nothing.
  const scene = { page: layout, here: page.here, seen: page.trail, hero: null, floor: [], art };
  const put = (picture: ReturnType<typeof drawPage>) =>
    context.putImageData(
      new ImageData(picture.rgba as Uint8ClampedArray<ArrayBuffer>, picture.width, picture.height),
      picture.x,
      picture.y,
    );
  if (!before || before.page !== page.index || before.frames !== frames) {
    const whole = drawPage(scene);
    canvas.width = whole.width;
    canvas.height = whole.height;
    put(whole);
  } else {
    for (const panel of layout.panels) {
      if (before.parts[panel.index] === parts[panel.index]) continue;
      const region = regionOf(layout, panel.index);
      if (region) put(drawPage(scene, region));
    }
  }
  drawn.set(canvas, { page: page.index, frames, parts });
}

const pagePanel: PagePanel<Views> = {
  id: "page",
  title: "Page",
  draw(root, views, size, given) {
    tools = given;
    const { page, card, layout } = views;
    if (page.index < 0 || !layout) {
      const host = box(root, ["page", "off"], size);
      host?.append(el("h3", "", "Page"), el("div", "note", "Start a game to see the comic page."));
      return;
    }
    let host = root.querySelector<HTMLElement>(".czpage");
    if (!host) {
      host = el("div", "cz czpage");
      const sheet = el("div", "sheet");
      sheet.append(el("canvas"), el("i", "it"), el("i", "it"), el("i", "it"), el("i", "me"));
      host.append(sheet);
      for (let slot = 0; slot < 3; slot++) {
        const button = el("button", "slot");
        button.type = "button";
        button.append(el("kbd"), el("span"));
        button.addEventListener("click", () => tools?.act({ use: slot } satisfies UseItem));
        host.append(button);
      }
      const health = el("div", "hp paper");
      const bar = el("div", "bar");
      bar.append(el("i"));
      health.append(bar, el("b"));
      const toggle = el("button", "sw");
      toggle.type = "button";
      toggle.append(el("span", "", "Hints"), el("b"));
      toggle.addEventListener("click", () => tools?.act({ hints: !toggle.classList.contains("on") } satisfies SwitchHints));
      const hint = el("button", "hint");
      hint.type = "button";
      hint.append(el("p"), el("p"));
      hint.addEventListener("click", () => tools?.act({ hint: "more" } satisfies MoreHint));
      host.append(health, el("h3", "head"), toggle, hint);
      for (let i = 0; i < MAX_LINES; i++) host.append(el("div", "ln paper"));
      root.replaceChildren(host);
    }
    const sheet = host.querySelector<HTMLElement>(".sheet");
    const canvas = host.querySelector("canvas");
    const me = host.querySelector<HTMLElement>(".me");
    const health = host.querySelector<HTMLElement>(".hp");
    const heading = host.querySelector<HTMLElement>(".head");
    const toggle = host.querySelector<HTMLElement>(".sw");
    const hint = host.querySelector<HTMLElement>(".hint");
    if (!sheet || !canvas || !me || !health || !heading || !toggle || !hint) return;
    const slots = [...host.querySelectorAll<HTMLButtonElement>(".slot")];
    const lines = [...host.querySelectorAll<HTMLElement>(".ln")];
    const marks = [...host.querySelectorAll<HTMLElement>(".it")];

    const hints = views.hints;
    const at = pageLayout(size, hints.on && hints.offered);
    host.style.width = `${size.width}px`;
    host.style.height = `${size.height}px`;
    host.style.fontSize = `${at.font}px`;
    place(sheet, at.sheet);
    drawSheet(canvas, views, layout, artFor(views));

    // The hero and the items on the floor, as marks over the sheet.
    const across = (x: number) => `${((x + MARGIN) / SHEET.width) * 100}%`;
    const down = (y: number) => `${((y + MARGIN) / SHEET.height) * 100}%`;
    me.hidden = !page.hero;
    if (page.hero) {
      me.style.left = across(page.hero.x);
      me.style.top = down(page.hero.y - 24);
    }
    marks.forEach((mark, i) => {
      const item = page.floor[i];
      mark.hidden = !item;
      if (!item) return;
      const frame = layout.panels[page.here];
      const spot = frame ? markSpot(frame, item) : { x: item.x, y: item.y - 6 };
      mark.style.left = across(spot.x);
      mark.style.top = down(spot.y);
    });

    // The three slots: always there, always whole.
    const six = card.pad === "six";
    slots.forEach((button, slot) => {
      const item = card.items[slot];
      const where = at.slots[slot];
      place(button, where);
      const two = at.mode === "stacked";
      button.classList.toggle("two", two);
      const empty = !item || item.name === "Empty";
      // A tap can only press X, Y or Z, which the three-button pad does not have.
      button.disabled = empty || !six;
      const key = button.querySelector("kbd");
      const name = button.querySelector("span");
      if (!key || !name) return;
      const keyText = item?.use ?? "";
      const room = where.w - at.font * (two ? 1 : 1.3 + 0.9 * Math.max(1.5, keyText.length * LETTER + 0.5));
      const words = slotWords(empty ? "Empty" : (item?.name ?? "Empty"), room, at.font);
      key.textContent = keyText;
      name.textContent = words.text;
      name.style.fontSize = `${words.font}px`;
    });

    place(health, at.health);
    const percent = Math.round((card.health / card.full) * 100);
    const fill = health.querySelector<HTMLElement>("i");
    const figure = health.querySelector("b");
    if (fill && figure) {
      fill.className = percent <= 20 ? "low" : "";
      fill.style.width = `${percent}%`;
      figure.textContent = `${percent}%`;
    }
    place(heading, at.heading);
    // Slanted bold capitals are wide: reckoned at 0.72 of their size, with the box's own edges.
    const title = pageName(page.index);
    heading.style.fontSize = `${fitFont(title, (at.heading?.w ?? 0) - at.font * 1.2, at.font * 1.25, size.mm, 0.72)}px`;
    heading.textContent = title;

    // The hints' switch, and the Hint button where this frame has a hint: shut, then the nudge, then the answer too.
    place(toggle, at.toggle);
    toggle.classList.toggle("on", hints.on);
    const state = toggle.querySelector("b");
    if (state) state.textContent = hints.on ? "On" : "Off";
    place(hint, at.hint);
    if (at.hint) {
      const [nudge, answer] = [...hint.querySelectorAll<HTMLElement>("p")];
      hint.classList.toggle("shut", hints.opened === 0);
      const said = hints.opened === 0 ? ["Hint"] : [hints.nudge, ...(hints.answer ? [hints.answer] : [])];
      nudge.textContent = said[0];
      answer.textContent = said[1] ?? "";
      answer.hidden = said.length < 2;
      hint.style.fontSize = `${hints.opened === 0 ? at.font : wrapFont(said, at.hint.w - at.font * 1.3, at.hint.h - at.font * 1.2, at.font, size.mm)}px`;
    }

    // Words, the most useful first; a line that has no room is left out.
    const hidden = page.hidden;
    const words = [
      waysOn(layout, page.here),
      ...(hidden ? ["A hidden item here"] : []),
      `Continues: ${card.continues}`,
      six ? "Items: stand still" : `Items: ${card.items[0]?.use ?? ""}`,
    ];
    lines.forEach((line, i) => {
      const text = words[i];
      place(line, text === undefined ? null : (at.lines[i] ?? null));
      line.textContent = text ?? "";
      line.style.fontSize = `${fitFont(text ?? "", (at.lines[i]?.w ?? 0) - at.font * 0.4, at.font, size.mm)}px`;
      line.style.lineHeight = `${Math.floor(at.lines[i]?.h ?? 0)}px`;
      line.classList.toggle("note", i > 0);
    });
  },
};

/** One part of a plain panel (Moves, Health): its elements and its height are both made from these. */
export type PlainPart =
  | { head: string }
  | { keys: { button: string; does: string }[] }
  | { row: [left: string, right: string, style?: string] }
  | { note: string }
  | { bar: number };

/**
 * The height in pixels a plain panel needs with letters of `font` units: reckoned from the styles
 * above and the letters' width, a little on the tall side.
 */
export function plainHeight(parts: readonly PlainPart[], font: number, size: PanelSize): number {
  const width = size.width / size.mm - 4;
  const lines = (letters: number, room = width, letter = LETTER) => Math.max(1, Math.ceil((letters * letter * font) / room));
  let em = 0.25 * Math.max(0, parts.length - 1);
  for (const part of parts) {
    if ("head" in part) em += 1.25 * (1.3 * lines(part.head.length, width - 2, 0.72 * 1.25) + 0.59);
    else if ("keys" in part) {
      const room = (width - 0.6 * font) / 3;
      const rows = Math.ceil(part.keys.length / 3);
      for (let r = 0; r < rows; r++)
        em += 1.3 * Math.max(...part.keys.slice(r * 3, r * 3 + 3).map((key) => lines(key.button.length + key.does.length + 3, room)));
      em += 0.3 * Math.max(0, rows - 1);
    } else if ("row" in part) em += 1.3 * lines(part.row[0].length + part.row[1].length + 2);
    else if ("note" in part) em += 1.3 * lines(part.note.length);
    else em += 0.94;
  }
  return (em * font + 3) * size.mm;
}

/** The letters' size, in the page's units, at which the parts fit the panel: 5 where there is room, never under the smallest. */
export function plainFont(parts: readonly PlainPart[], size: PanelSize): number {
  for (let tenths = 50; tenths > SMALLEST * 10; tenths--) if (plainHeight(parts, tenths / 10, size) <= size.height) return tenths / 10;
  return SMALLEST;
}

/**
 * Fills a plain panel. Its letters give way until the last line is in sight, so that a controller,
 * which cannot scroll, reads all of it; under the smallest size the panel scrolls instead.
 */
function plainPanel(host: HTMLElement, parts: readonly PlainPart[], size: PanelSize): void {
  for (const part of parts) {
    if ("head" in part) host.append(el("h3", "", part.head));
    else if ("keys" in part) host.append(keys(part.keys));
    else if ("row" in part) host.append(row(part.row[0], part.row[1], part.row[2] ?? ""));
    else if ("note" in part) host.append(el("div", "note", part.note));
    else {
      const bar = el("div", "bar");
      const fill = el("i", part.bar <= 20 ? "low" : "");
      fill.style.width = `${part.bar}%`;
      bar.append(fill);
      host.append(bar);
    }
  }
  let font = plainFont(parts, size);
  host.style.fontSize = `${font * size.mm}px`;
  // Where the page can measure, the real letters decide.
  while (host.scrollHeight > host.clientHeight + 1 && font > SMALLEST) {
    font = Math.max(SMALLEST, font - 0.1);
    host.style.fontSize = `${font * size.mm}px`;
  }
}

export function movesParts(view: Card): PlainPart[] {
  return [
    { head: view.pad === "six" ? "Six-button pad" : "Three-button pad" },
    { keys: [...view.buttons] },
    view.pad === "six"
      ? { keys: view.items.map((item) => ({ button: item.use, does: item.name })) }
      : { note: `Items (${view.items.map((item) => item.name).join(", ")}): ${view.items[0].use}.` },
    { head: "Moves and their cost in health" },
    ...moves(view.attack, view.pad).map((move): PlainPart => {
      const text = move.onSolid ? "free*" : move.when ? `${costText(move.cost)} ${move.when}` : costText(move.cost);
      return { row: [`${move.does}: ${move.press}`, text, move.cost ? "cost" : ""] };
    }),
    { note: "* Costs health on solid things: drums, the cage." },
  ];
}

export function healthParts(view: Card): PlainPart[] {
  if (!view.playing) return [{ head: "Health" }, { note: "Start a game." }];
  const percent = Math.round((view.health / view.full) * 100);
  return [
    { row: ["Health", `${percent}%`] },
    { bar: percent },
    { row: ["Continues", String(view.continues)] },
    { head: "What takes health" },
    ...COSTS.map(
      (line): PlainPart => ({
        row: [line.what, line.cost < 0 ? `+${share(line.cost)}` : `-${share(line.cost)}`, line.cost < 0 ? "gain" : "cost"],
      }),
    ),
    { note: "Measured on the first page, without Tweaks." },
  ];
}

const movesPanel: PagePanel<Views> = {
  id: "moves",
  title: "Moves",
  draw(root, { card: view }, size) {
    // Health changes many times a second in a fight; this panel shows none of it.
    const host = box(root, ["moves", view.pad, view.buttons, view.items], size);
    if (host) plainPanel(host, movesParts(view), size);
  },
};

const healthPanel: PagePanel<Views> = {
  id: "health",
  title: "Health",
  draw(root, { card: view }, size) {
    const host = box(root, ["health", view], size);
    if (host) plainPanel(host, healthParts(view), size);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  observe: async ({ rom, store, now }) => observer(rom, store, now()),
  style: css,
  panels: [pagePanel, movesPanel, healthPanel],
};
