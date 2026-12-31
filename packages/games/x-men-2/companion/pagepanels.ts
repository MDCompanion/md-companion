// Status, Map, Heroes and Moves. Status also fills the bar beside the picture. The Map shows the whole part
// of the stage; Heroes sets the X-Men beside each other and comes up by itself when one is to be chosen;
// Moves says which buttons do what. All take the game's own look when the Game theme is chosen (panelstyle.ts).
// Laid out for the second screen: body text 5 layout units (`--mm`), headings 5.5; the status is one
// column of rows, which fits the narrow bar beside the picture too.

import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../../player/controls.ts";
import { type Hands, handsNow } from "../../../player/hands.ts";
import { keyLabel, padButtonLabel } from "../../../player/keymap.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { comparePanel, type CompareTable } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { fold, type Fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { healthWord, moves, powerWord, STRONG_BARS } from "../heroes.ts";
import { observer, type PanelView, type Shown } from "../map.ts";
import { GOALS, type Guardian, type Mark, type MarkKind } from "../parts.ts";
import { CHARACTERS, HEALTH_BARS, METER_FULL, type XMenView } from "../status.ts";
import { look } from "./panelstyle.ts";

const STYLE = `
  .xm-map { display: flex; flex-direction: column; height: 100%; }
  .xm-map-caption { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); height: calc(var(--mm) * 7); font-size: calc(var(--mm) * 5); white-space: nowrap; }
  .xm-map-caption b { flex: 1; overflow: hidden; text-overflow: ellipsis; }
  .xm-map-stats { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); height: calc(var(--mm) * 7); font-size: calc(var(--mm) * 5); white-space: nowrap; }
  .xm-map-stats .bar { flex: 1; }
  .xm-words { flex: none; font-size: calc(var(--mm) * 5); line-height: 1.15; }
  .xm-taps { display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.2); }
  .xm-tap { flex: 1; min-height: max(40px, calc(12 * var(--mm))); font: inherit; font-size: calc(var(--mm) * 5.2); color: #f0c040; background: #1c1a10; border: 2px solid #f0c040; border-radius: 4px; cursor: pointer; white-space: nowrap; }
  .xm-tap[aria-pressed=true] { color: #5dff8a; border-color: #5dff8a; }
  .xm-key { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.4) calc(var(--mm) * 3); padding-top: calc(var(--mm) * 1); }
  .xm-key span { white-space: nowrap; }
  .xm-key b { display: inline-block; min-width: 1.35em; margin-right: .35em; text-align: center; border-radius: 1em; color: #000; }
  .xm-goal { padding-top: calc(var(--mm) * 0.8); }
  .xm-foe { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); padding-top: calc(var(--mm) * 1); }
  .xm-foe > div:first-child { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--mm) * 2); white-space: nowrap; }
  .xm-foe .xm-left { display: block; height: calc(var(--mm) * 4); background: #3a2a2a; }
  .xm-foe .xm-left i { display: block; height: 100%; background: #e04848; }
  .xm .xm-foe { font-size: calc(var(--mm) * 6); }
  .xm-moves { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); height: 100%; overflow: auto; font-size: calc(var(--mm) * 5); line-height: 1.12; }
  .xm-moves h3 { margin: 0; font-size: calc(var(--mm) * 5.5); display: flex; justify-content: space-between; }
  .xm-move > div { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
  .xm-move .xm-press { color: #8adcff; }
  .xm { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; overflow: hidden; line-height: calc(var(--mm) * 6.4); font-size: calc(var(--mm) * 5); }
  .xm h3 { margin: 0; font-size: calc(var(--mm) * 5.5); line-height: calc(var(--mm) * 7); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .xm .who { color: #f0c040; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  :is(.xm, .xm-map-stats) .bar { display: flex; gap: calc(var(--mm) * 0.6); height: calc(var(--mm) * 4); }
  :is(.xm, .xm-map-stats) .bar i { flex: 1; border-radius: calc(var(--mm) * 0.5); background: #3a2a2a; }
  :is(.xm, .xm-map-stats) .bar i.on { background: #e04848; }
  :is(.xm, .xm-map-stats) .bar.meter i.on { background: #4aa8f0; }
  .xm .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); align-content: start; font-variant-numeric: tabular-nums; }
  .xm .rows span { color: #9aa3b5; white-space: nowrap; }
  .xm .rows b { font-weight: 600; color: #e6e9ef; white-space: nowrap; }
  .xm .rows b.bad { color: #e08a8a; }
  .xm .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
`;

/** The rows the panel shows: label, value, and "bad" when it is the last of something. */
export function statusRows(v: XMenView): [string, string, string?][] {
  const rows: [string, string, string?][] = [
    ["Health", healthWord(v), v.health <= 1 ? "bad" : undefined],
    ["Lives", `${v.lives}`, v.lives <= 1 ? "bad" : undefined],
  ];
  if (v.meter >= 0) rows.push(["Power", powerWord(v.meter)]);
  return rows;
}

function bar(cls: string, lit: number, of: number): HTMLElement {
  const b = el("div", `bar ${cls}`);
  for (let n = 0; n < of; n++) b.append(el("i", n < lit ? "on" : ""));
  return b;
}

/** A guardian: its name, the strength left in points of harm, and a bar. */
function foeLine(g: Guardian): HTMLElement {
  const box = el("div", "xm-foe");
  const line = el("div");
  line.append(el("span", "", g.name), el("span", "", `${g.left} of ${g.all}`));
  const left = el("span", "xm-left");
  const fill = el("i");
  fill.style.width = `${(100 * g.left) / g.all}%`;
  left.append(fill);
  box.append(line, left);
  return box;
}

const statusPanel: PagePanel<PanelView> = {
  id: "status",
  title: "Status",
  draw(root, { status: view, guardians: foes }, size) {
    let box = root.querySelector<HTMLElement>(".xm");
    if (!box) {
      box = el("div", "xm");
      root.replaceChildren(box);
    }
    if (drewAlready(box, [view, foes], size)) return;
    if (!view.on) {
      box.replaceChildren(el("h3", "", "Not in a stage"), el("div", "note", "Enter one to see health and lives."));
      return;
    }
    const rows = el("div", "rows");
    for (const [label, value, cls] of statusRows(view)) rows.append(el("span", "", label), el("b", cls ?? "", value));
    const parts = [el("h3", "", view.stage), el("div", "who", view.character), bar("health", view.health, HEALTH_BARS)];
    // The power meter as the game's own second bar fills: in eighths of its $20.
    if (view.meter >= 0) parts.push(bar("meter", Math.round((view.meter * 8) / METER_FULL), 8));
    box.replaceChildren(...parts, rows, ...foes.map(foeLine));
  },
};

/** The marks' colours and what the key says of them. */
const MARKS: Record<MarkKind, [colour: string, words: string]> = {
  way: ["#5dff8a", "Way on"],
  panel: ["#ffe25b", "Panel"],
  door: ["#8adcff", "Its door"],
  switch: ["#ffe25b", "Switch"],
  lift: ["#8adcff", "Its lift"],
  gate: ["#ffe25b", "Teleporter"],
  arrival: ["#8adcff", "Leads here"],
  health: ["#ffffff", "Bars of health"],
};
/** The marks' letters, in layout units. */
const LETTER = 5.2;
/** Stage dots across the page when the map opens round the hero: a little under three screens. */
const ACROSS = 900;
const SEAM = "#4a4320";
/** A picture larger than this is halved for the whole view, which shows it far smaller still. */
const LARGE = 3_000_000;

function drawMarks(o: ArtOverlayContext, all: readonly Mark[], place: (x: number, y: number) => { x: number; y: number }, letter: number) {
  const { ctx } = o;
  // Health first, so that ways, panels and doors stand over it.
  for (const m of [...all].sort((a, b) => Number(b.kind === "health") - Number(a.kind === "health"))) {
    const px = letter * o.dpr * (m.kind === "health" ? 0.8 : 1);
    const at = place(m.x, m.y);
    const to = o.toCanvas(at.x, at.y);
    const edge = 0.75 * px;
    // A mark at the map's rim is kept whole on the page, one out of sight is left out.
    if (to.x < -edge || to.y < -edge || to.x > o.viewW * o.dpr + edge || to.y > o.viewH * o.dpr + edge) continue;
    const x = Math.max(edge, Math.min(o.viewW * o.dpr - edge, to.x));
    const y = Math.max(edge, Math.min(o.viewH * o.dpr - edge, to.y));
    ctx.beginPath();
    ctx.arc(x, y, 0.72 * px, 0, 2 * Math.PI);
    ctx.fillStyle = MARKS[m.kind][0];
    ctx.fill();
    ctx.lineWidth = 2 * o.dpr;
    ctx.strokeStyle = "#000000";
    ctx.stroke();
    ctx.font = `bold ${Math.round(px)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    ctx.fillText(m.sign, x, y);
  }
}
function drawHero(o: ArtOverlayContext, view: PanelView, place: (x: number, y: number) => { x: number; y: number }) {
  const { ctx } = o;
  const at = view.at!;
  const p = place(at.x, at.y);
  const hero = o.toCanvas(p.x, p.y);
  // The console's screen, from the hero's own piece of a folded map.
  const wide = o.toCanvas(p.x + (place(320, 0).x - place(0, 0).x), p.y + (place(0, 224).y - place(0, 0).y));
  const [w, h] = [wide.x - hero.x, wide.y - hero.y];
  ctx.lineWidth = 1.5 * o.dpr;
  ctx.strokeStyle = "#ffffff";
  ctx.strokeRect(hero.x - ((at.x - at.screenX) / 320) * w, hero.y - ((at.y - at.screenY) / 224) * h, w, h);
  // A ring, so that the hero shows on dark and light land and does not hide it.
  for (const [ink, line] of [
    ["#000000", 8],
    ["#ffce39", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(hero.x, hero.y, 14 * o.dpr, 0, 2 * Math.PI);
    ctx.strokeStyle = ink;
    ctx.lineWidth = line * o.dpr;
    ctx.stroke();
  }
}

interface MapState {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** The picture as the whole view lays it: rows of a long part, columns of a tall one, and its scale. */
  sheet: { canvas: HTMLCanvasElement; fold: Fold; k: number } | null;
  whole: boolean;
  map: ArtMapCanvas | null;
}
const maps = new WeakMap<HTMLElement, MapState>();

/** The whole part for this room, long ones in rows and tall ones in columns. */
function sheetFor(picture: HTMLCanvasElement, width: number, height: number): NonNullable<MapState["sheet"]> {
  let from = picture;
  let k = 1;
  if (picture.width * picture.height > LARGE) {
    k = 0.5;
    from = el("canvas");
    from.width = picture.width * k;
    from.height = picture.height * k;
    from.getContext("2d")!.drawImage(picture, 0, 0, from.width, from.height);
  }
  const f = fold(from.width, from.height, width, height);
  return { canvas: folded(from, f, SEAM), fold: f, k };
}

/** The whole part shows what leads on; the health lying about shows round the hero, where there is room for it. */
const seen = (view: PanelView, whole: boolean) => (whole ? view.marks.filter((m) => m.kind !== "health") : view.marks);

/** What stands under the map: the buttons, and once asked the key, what is to be done, and always a guardian. */
function fillWords(words: HTMLElement, view: PanelView, s: MapState, small: boolean, tools?: PanelTools) {
  const { shown, guardians: foes } = view;
  const all = seen(view, s.whole);
  const said = JSON.stringify([shown, s.whole, small, view.at!.stage, all.map((m) => m.kind), foes]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  const taps = el("div", "xm-taps");
  const tap = (text: string, pressed: boolean, press: () => void) => {
    const b = el("button", "xm-tap", text);
    b.type = "button";
    b.setAttribute("aria-pressed", String(pressed));
    b.onclick = press;
    taps.append(b);
  };
  tap(shown.marks ? "Hide ways" : "Show ways", shown.marks, () => tools?.act({ marks: !shown.marks } satisfies Shown));
  // A part no larger than the page is on it whole as it is.
  if (!small)
    tap(s.whole ? "Near me" : "Whole map", false, () => {
      s.whole = !s.whole;
      s.map = null;
      tools?.redraw();
    });
  words.replaceChildren(taps);
  if (shown.marks) {
    const key = el("div", "xm-key");
    for (const kind of Object.keys(MARKS) as MarkKind[]) {
      const some = all.filter((m) => m.kind === kind).length;
      if (!some) continue;
      const line = el("span");
      const mark = el("b", "", kind === "way" ? ">" : kind === "health" ? "1" : "A");
      mark.style.background = MARKS[kind][0];
      line.append(mark, MARKS[kind][1]);
      key.append(line);
    }
    words.append(key);
    const goal = GOALS[view.at!.stage];
    if (goal) words.append(el("div", "xm-goal", goal));
  }
  words.append(...foes.map(foeLine));
}

const mapPanel: PagePanel<PanelView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const { at, art, status } = view;
    if (!at) {
      maps.delete(root);
      root.replaceChildren(el("div", "xm-empty", "Enter a stage to see the current section."));
      return;
    }
    const s: MapState = maps.get(root) ?? { key: "", loading: "", picture: null, sheet: null, whole: false, map: null };
    maps.set(root, s);
    const take = (bytes: Uint8Array) => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.sheet = null;
      s.map = null;
    };
    if (art && s.key !== art) {
      const bytes = recallArtPicture(art);
      if (bytes) take(bytes);
      else if (tools?.store && view.stored && s.loading !== art) {
        s.loading = art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== art || !data || decodeArtMap(data)?.key !== art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!art || !s.picture || s.key !== art) {
      root.replaceChildren(el("div", "xm-empty", "Drawing the stage…"));
      return;
    }
    let box = root.querySelector<HTMLElement>(".xm-map");
    if (!box) {
      box = el("div", "xm-map");
      box.append(el("div", "xm-map-caption"), el("div", "xm-map-stats"), el("div"), el("div", "xm-words"));
      root.replaceChildren(box);
      s.map = null;
    }
    const [caption, stats, room, words] = [...box.children] as HTMLElement[];
    if (!drewAlready(caption!, [at.stage, status.character], size)) caption!.replaceChildren(el("b", "", at.stage));
    if (!drewAlready(stats!, [status.health, status.meter], size)) {
      stats!.replaceChildren(el("span", "", `Health ${status.health}`), bar("health", status.health, HEALTH_BARS));
      if (status.meter >= 0) stats!.append(el("span", "", "Power"), bar("meter", Math.round((status.meter * 8) / METER_FULL), 8));
    }
    const { width: mapW, height: mapH } = s.picture;
    // The room without the words a tap adds, so that a tap never lays the page out anew.
    const high = Math.max(1, size.height - 28 * size.mm);
    const near = size.width / ACROSS;
    const small = near <= Math.min(size.width / mapW, high / mapH);
    const whole = s.whole && !small;
    if (whole && !s.sheet) s.sheet = sheetFor(s.picture, size.width, high);
    if (!s.map) {
      // A canvas of its own for each view: two views on one would both answer a drag.
      const canvas = el("canvas");
      canvas.style.display = "block";
      s.map = new ArtMapCanvas(canvas, whole || small ? "fit" : near);
      room!.replaceChildren(canvas);
    }
    fillWords(words!, view, s, small, tools);
    const sheet = whole ? s.sheet : null;
    const place = (x: number, y: number) => (sheet ? foldPoint(sheet.fold, x * sheet.k, y * sheet.k) : { x, y });
    s.map.update({
      areaKey: `${art} ${whole}`,
      picture: sheet?.canvas ?? s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - 14 * size.mm - words!.offsetHeight),
      target: place(at.x, at.y),
      baseScale: whole || small ? "fit" : near,
      holdMs: 4000,
      overlay(o) {
        if (view.shown.marks) drawMarks(o, seen(view, whole), place, LETTER * size.mm);
        drawHero(o, view, place);
      },
    });
  },
};

const table = comparePanel<CompareTable>({ id: "heroes", title: "Heroes", tab: () => "Heroes", noDim: true });
const heroesPanel: PagePanel<PanelView> = {
  ...table,
  tabLabel: undefined,
  draw(root, view, size, tools) {
    if (view.compare) return table.draw(root, view, size, tools);
    root.replaceChildren(el("div", "xm-empty", "Compare the X-Men on the character select screen."));
  },
};

/** What the player finds A, B and C under: on the keys, the controller or the screen, whichever is in use. */
export function buttonWords(hands: Hands): { A: string; B: string; C: string } {
  if (hands === "touch") return { A: "A", B: "B", C: "C" };
  const map = hands === "keys" ? newKeyMap() : newPadMap();
  try {
    map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
  } catch {
    // No storage: the app's own places.
  }
  const label = hands === "keys" ? keyLabel : padButtonLabel;
  const word = (button: string) => label(map.get(button).find((code) => code) ?? "") || "no button";
  return { A: word("A"), B: word("B"), C: word("C") };
}

const movesPanel: PagePanel<PanelView> = {
  id: "moves",
  title: "Moves",
  draw(root, { hero }, size) {
    let box = root.querySelector<HTMLElement>(".xm-moves");
    if (!box) {
      box = el("div", "xm-moves");
      root.replaceChildren(box);
    }
    const list = hero ? moves(hero, buttonWords(handsNow())) : [];
    if (drewAlready(box, [hero, list], size)) return;
    if (!hero) {
      box.replaceChildren(el("div", "xm-empty", "The moves of the X-Man you play."));
      return;
    }
    const title = el("h3");
    title.append(el("span", "", CHARACTERS[hero.hero]!), el("span", "", "Harm"));
    const rows = list.map((m) => {
      const row = el("div", "xm-move");
      const line = el("div");
      line.append(el("span", "xm-press", m.keys), el("span", "", m.harm));
      row.append(line, el("div", "xm-does", m.does));
      return row;
    });
    const note = hero.bars >= STRONG_BARS ? "Power at its strongest: 8 bars or more." : "From 8 bars of health the power is stronger.";
    box.replaceChildren(title, ...rows, el("div", "xm-more", note));
  },
};

export const pagePanels: PagePanels<PanelView> = {
  first: "map",
  oneScreenTabs: {},
  observe: async (c) => observer(c.store, c.rom),
  style: look.css + STYLE,
  panels: [statusPanel, mapPanel, heroesPanel, movesPanel].map((p) => look.wrap(p)),
  // The heroes while one is to be chosen, then the new part's map.
  follow: (v) => v.wants,
  margin: look.wrap(statusPanel),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
