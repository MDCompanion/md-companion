import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { type Label, labels } from "../../bram-stokers-dracula/companion/labels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { type Fold, fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { type Choice, openCompanion, type Pair, type Views } from "../animals.ts";
import { ATLAS_COLUMNS, type MapView } from "../journey.ts";
import type { Kind } from "../places.ts";
import { arrowMiddle, arrowSide, drawArrow, type Spot } from "./marker.ts";
import { look } from "./panelstyle.ts";

const style = `
.centy{height:100%;overflow:auto;box-sizing:border-box;padding:calc(2 * var(--mm));line-height:1.3;font-size:calc(5 * var(--mm));color:#fff}
.centy h3{margin:0 0 calc(1 * var(--mm));font-size:1.24em;line-height:1.2;color:#f6d38a}
.centy section{border-top:2px solid #557775;margin-top:calc(2.4 * var(--mm));padding-top:calc(2.4 * var(--mm))}
.centy b{color:#91ded4}
.centy article+article{margin-top:calc(2 * var(--mm))}
.centy button{flex:none;min-height:calc(12 * var(--mm));padding:0 .7em;font:inherit;font-weight:bold;color:#fff;background:#1d4d4a;border:2px solid #91ded4;border-radius:.4em}
.centy button.on{background:#1c4a2c;border-color:#6dff9a}
.centy .foot{display:flex;justify-content:flex-end;margin-top:calc(2.4 * var(--mm))}
.centy .slots{display:grid;grid-template-columns:1fr 1fr;gap:calc(2 * var(--mm))}
.centy .slots.one{grid-template-columns:1fr}
.centy .slots article{margin:0;padding:calc(2 * var(--mm));border:2px solid #91ded4;border-radius:.3em}
.centy .list{display:grid;grid-template-columns:auto 1fr;gap:.25em .8em}
.centy .open{color:#ffe25b}
.centy.map{display:flex;flex-direction:column;padding:0;overflow:hidden}
.centy.map canvas{display:block}
.centy .room{flex:1;min-height:0}
.centy .wait{padding:1em}
.centy .bar{flex:none;box-sizing:border-box;display:flex;align-items:center;gap:.5em;min-height:calc(14 * var(--mm));padding:calc(1 * var(--mm)) .3em}
.centy .bar > b{flex:1;min-width:0;color:#fff}
.centy .goal{flex:none;padding:0 .3em calc(1 * var(--mm));color:#6dff9a;font-weight:bold}
.centy .where{color:#6dff9a;font-weight:bold}
.centy .tally{display:flex;align-items:center;justify-content:space-between;gap:.6em}
`;
/** The map's letters, in layout units. */
const LETTER = 4.8;
const UNSEEN = "#141824";
const SEAM = "#4a6aa8";
const WAY = "#ffffff";
const GO = "#6dff9a";
const LOOKS: Record<Kind, { colour: string; word: string }> = {
  apple: { colour: "#ff7a6b", word: "Apple" },
  bag: { colour: "#ffe25b", word: "" },
  chest: { colour: "#ffb04a", word: "" },
  animal: { colour: "#ff9ff0", word: "" },
};

function sheet(root: HTMLElement, name = ""): HTMLElement {
  const kind = `centy ${name}`.trim();
  let box = root.querySelector<HTMLElement>(".centy");
  if (box?.dataset.kind !== kind) {
    box = el("div", kind);
    box.dataset.kind = kind;
    root.replaceChildren(box);
  }
  return box;
}
function button(words: string, on: boolean, choice: Choice, tools?: PanelTools): HTMLElement {
  const b = el("button", on ? "on" : "", words);
  b.addEventListener("click", () => tools?.act(choice));
  return b;
}

// Partners

const UNTRIED = "Not tried yet";
function card(pair: Pair, title = pair.names.join(" and ")): HTMLElement {
  const item = el("article");
  item.append(el("b", "", title), el("div", pair.action ? "" : "open", pair.action || UNTRIED));
  return item;
}
const partners: PagePanel<Views> = {
  id: "partners",
  title: "Partners",
  draw(root, views, size, tools) {
    const box = sheet(root);
    const { current, choices, swap, animals, allPairs } = views;
    if (drewAlready(box, [current, choices, swap, animals, allPairs], size)) return;
    box.replaceChildren();
    if (!animals.length) {
      box.append(el("div", "", "No animal travels with you yet. What each one does shows here."));
      return;
    }
    box.append(el("h3", "", swap ? "Now" : "Equipped"));
    box.append(current ? card(current) : el("div", "", "No partner equipped"));
    const foot = el("div", "foot");
    if (animals.length > 1)
      foot.append(button(allPairs ? "Hide untried pairs" : "Show untried pairs", allPairs, { pairs: !allPairs }, tools));
    if (swap) {
      const part = el("section");
      const slots = el("div", swap.slots.length > 1 ? "slots" : "slots one");
      for (const { out, pair } of swap.slots)
        slots.append(card(pair, out ? `${pair.names.join(" and ")}, without ${out}` : pair.names.join(" and ")));
      part.append(el("h3", "", `With ${swap.name}: ${swap.alone}`), slots);
      box.append(part, foot);
    } else {
      if (choices.length) {
        const part = el("section");
        part.append(el("h3", "", "Tried together"), ...choices.map((pair) => card(pair)));
        box.append(part);
      }
      const part = el("section");
      const list = el("div", "list");
      for (const a of animals) list.append(el("b", "", a.name), el("span", "", a.alone));
      part.append(el("h3", "", "What each one does"), list);
      box.append(foot, part);
    }
  },
};

// Next

const next: PagePanel<Views> = {
  id: "next",
  title: "Next",
  draw(root, { next: view }, size, tools) {
    const box = sheet(root);
    if (drewAlready(box, view, size)) return;
    box.replaceChildren();
    if (!view) {
      box.append(el("div", "", "Start a game to follow the story."));
      return;
    }
    const foot = el("section", "tally");
    const counts = el("div");
    counts.append(el("div", "", `Apples of Life: ${view.apples}`), el("div", "", `Money bags: ${view.bags}`));
    foot.append(counts, button(view.show ? "Hide the way" : "Show the way", view.show, { way: !view.show }, tools));
    if (!view.show) {
      box.append(el("h3", "", "Where to go next"));
      box.append(
        el(
          "div",
          "",
          "Show the way puts the next step of the story here and on the map. It names places and helpers before you meet them.",
        ),
      );
      box.append(foot);
      return;
    }
    if (view.now) {
      box.append(el("h3", "", view.now.title), el("div", "where", view.now.where), el("div", "", view.now.text));
    } else box.append(el("h3", "", "The story is told"));
    if (view.beside.length) {
      const part = el("section");
      part.append(el("h3", "", "Also worth doing"));
      for (const { title, text } of view.beside) {
        const item = el("article");
        item.append(el("b", "", `${title}: `), text);
        part.append(item);
      }
      box.append(part);
    }
    box.append(foot);
  },
};

// Map

function marks(o: ArtOverlayContext, view: MapView, f: Fold, letter: number): void {
  const { ctx, dpr } = o;
  const size = letter * dpr;
  const spot = (x: number, y: number): { x: number; y: number } => {
    const p = foldPoint(f, Math.max(0, Math.min(view.columns * 16 - 1, x)), Math.max(0, Math.min(view.rows * 16 - 1, y)));
    return o.toCanvas(p.x, p.y);
  };
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const dot = (p: { x: number; y: number }, r: number, colour: string): void => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
  };
  const ring = (p: { x: number; y: number }, r: number, colour: string): void => {
    for (const [ink, width] of [
      ["#000", 7],
      [colour, 4],
    ] as const) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
      ctx.strokeStyle = ink;
      ctx.lineWidth = width * dpr;
      ctx.stroke();
    }
  };
  const words: Label[] = [];
  const say = (p: { x: number; y: number }, text: string, colour: string): void => {
    if (text) words.push({ ...p, text, colour, width: ctx.measureText(text).width });
  };
  const covered: (Spot & { r: number })[] = [];
  for (const w of view.ways) {
    const p = spot(w.x, w.y);
    const r = size * (w.go ? 0.36 : 0.24);
    covered.push({ ...p, r });
    dot(p, r, w.go ? GO : WAY);
    say(p, w.name, w.go ? GO : WAY);
  }
  for (const t of view.things) {
    const p = spot(t.x, t.y);
    const { colour, word } = LOOKS[t.kind];
    covered.push({ ...p, r: size * 0.34 });
    dot(p, size * 0.34, colour);
    say(p, word || t.name, colour);
  }
  if (view.goal) {
    const p = spot(view.goal.x, view.goal.y);
    covered.push({ ...p, r: size * 0.62 });
    ring(p, size * 0.62, GO);
    dot(p, size * 0.2, GO);
  }
  // The hero: an arrow whose tip is his place, from whichever side covers nothing.
  const you = spot(view.hero.x, view.hero.y);
  const unit = Math.max(2, Math.round(size * 0.15));
  const side = arrowSide(you, unit, covered, o.viewW * dpr, o.viewH * dpr);
  drawArrow(ctx, you, unit, side, "#ff4a3d");
  for (const l of labels(words, size, o.viewW * dpr, o.viewH * dpr, arrowMiddle(you, unit, side))) {
    ctx.strokeStyle = "#000";
    ctx.lineWidth = size * 0.28;
    ctx.strokeText(l.text, l.x, l.y);
    ctx.fillStyle = l.colour;
    ctx.fillText(l.text, l.x, l.y);
  }
}

interface Shown {
  atlas: HTMLCanvasElement | null;
  key: string;
  loading: string;
  /** The room's picture, and the text of blocks it shows. */
  picture: HTMLCanvasElement;
  room: string;
  cells: string;
  fold: Fold | null;
  sheet: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
}
const states = new WeakMap<HTMLElement, Shown>();

/** Puts the blocks in the room's order: only the ones that changed since the last look. */
function paint(s: Shown, view: MapView): boolean {
  const { picture, atlas } = s;
  const fresh = s.room !== view.room || !s.cells || s.cells.length !== view.cells.length;
  if (!fresh && s.cells === view.cells) return false;
  if (fresh) [picture.width, picture.height] = [view.columns * 16, view.rows * 16];
  const ctx = picture.getContext("2d")!;
  ctx.fillStyle = UNSEEN;
  for (let i = 0; i < view.cells.length; i++) {
    if (!fresh && view.cells[i] === s.cells[i]) continue;
    const [x, y] = [(i % view.columns) * 16, Math.floor(i / view.columns) * 16];
    const id = view.cells.charCodeAt(i) - 256;
    if (id < 0) ctx.fillRect(x, y, 16, 16);
    else ctx.drawImage(atlas!, (id % ATLAS_COLUMNS) * 16, Math.floor(id / ATLAS_COLUMNS) * 16, 16, 16, x, y, 16, 16);
  }
  s.room = view.room;
  s.cells = view.cells;
  return true;
}

const map: PagePanel<Views> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { map: view, next: story }, size, tools) {
    const box = sheet(root, "map");
    const s: Shown = states.get(root) ?? {
      atlas: null,
      key: "",
      loading: "",
      picture: el("canvas"),
      room: "",
      cells: "",
      fold: null,
      sheet: null,
      map: null,
    };
    states.set(root, s);
    const wait = (text: string): void => {
      s.map = null;
      if (box.textContent !== text) box.replaceChildren(el("div", "wait", text));
    };
    if (!view) return wait("Start a game to see the map.");
    const take = (bytes: Uint8Array): void => {
      s.atlas = artMapCanvas(bytes);
      s.key = view.art;
      s.cells = "";
    };
    if (view.art && s.key !== view.art) {
      const bytes = recallArtPicture(view.art);
      if (bytes) take(bytes);
      else if (tools?.store && view.stored && s.loading !== view.art) {
        s.loading = view.art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== view.art || !data || decodeArtMap(data)?.key !== view.art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!s.atlas || !view.art || s.key !== view.art || !view.cells) return wait("Drawing the map…");
    let room = box.querySelector<HTMLElement>(".room");
    if (!room) {
      room = el("div", "room");
      box.replaceChildren(room, el("div", "goal"), el("div", "bar"));
      s.map = null;
    }
    const [goal, bar] = [box.querySelector<HTMLElement>(".goal")!, box.querySelector<HTMLElement>(".bar")!];
    const aim = view.showWay && story?.now ? `Next: ${story.now.title}, ${story.now.where}` : "";
    if (goal.textContent !== aim) goal.textContent = aim;
    const words = JSON.stringify([view.title, view.hidden, view.showThings, view.showWay]);
    if (bar.dataset.text !== words) {
      bar.dataset.text = words;
      bar.replaceChildren(
        el("b", "", view.title),
        button(view.showThings ? "Hide secrets" : "Show secrets", view.showThings, { things: !view.showThings }, tools),
        button(view.showWay ? "Hide the way" : "Show the way", view.showWay, { way: !view.showWay }, tools),
      );
    }
    const height = Math.max(1, size.height - bar.offsetHeight - goal.offsetHeight);
    const changed = paint(s, view);
    // Folded for the room without the line above the buttons, so that a tap does not lay the map out anew.
    const f = fold(view.columns * 16, view.rows * 16, size.width, Math.max(1, size.height - 22 * size.mm));
    if (changed || !s.sheet || s.fold?.pieces !== f.pieces) s.sheet = folded(s.picture, f, SEAM);
    s.fold = f;
    if (!s.map || !room.contains(s.map.canvas)) {
      // Shown whole. A pinch or the wheel changes that until the next area.
      s.map = new ArtMapCanvas(el("canvas"), "fit");
      room.replaceChildren(s.map.canvas);
    }
    s.map.update({
      // Another height (the line of the next step came or went) fits the map anew.
      areaKey: `${view.room}/${f.pieces}/${Math.round(height)}`,
      picture: s.sheet,
      viewW: size.width,
      viewH: height,
      target: foldPoint(f, view.hero.x, view.hero.y),
      holdMs: 4000,
      overlay: (o) => marks(o, view, f, LETTER * size.mm),
    });
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: style + look.css,
  panels: [map, next, partners].map((panel) => look.wrap(panel)),
  quick: { panel: "map", key: "n", label: "Map" },
  // The animal menu is where pairs are chosen; everywhere else the map helps most.
  follow: ({ menu, animals, map: at }) => (menu && animals.length ? "partners" : at && !menu ? "map" : null),
  displaySettings: [look.display],
};
