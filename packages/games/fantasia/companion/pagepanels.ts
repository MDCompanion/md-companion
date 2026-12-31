import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { fold, type Fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { observer, type Notes, type Place, type SwitchShow, type View } from "../panels.ts";
import { BRINGER, key, type Look, LOOKS, rules, spells, wanting, where } from "./layout.ts";

const css = `
.fa { display:flex; flex-direction:column; height:100%; font-size:calc(5.2 * var(--mm)); line-height:1.15; color:#fff; }
.fa .wait { padding:1em; }
.fa .top, .fa .words { flex:none; box-sizing:border-box; padding:calc(1 * var(--mm)) .4em; }
.fa .top { background:#1b2350; border-bottom:2px solid #7f97ff; }
.fa .count { display:flex; align-items:center; gap:.35em; font-size:calc(7.5 * var(--mm)); font-weight:bold; }
.fa .count i { flex:none; box-sizing:border-box; width:.75em; height:.75em; border-radius:1em; border:.12em solid #ffe25b; }
.fa .count i.won { background:#ffe25b; }
.fa .row { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0 1em; }
.fa .want { color:#ffe25b; font-weight:bold; }
.fa .want.enough { color:#5dff8a; }
.fa .room { flex:1; min-height:0; min-width:0; }
.fa canvas { display:block; }
.fa .words .row { min-height:calc(13 * var(--mm)); }
.fa button { min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#2a2f7a; border:2px solid #aab6ff; border-radius:.4em; }
.fa button.on { background:#1c4a2c; border-color:#5dff8a; }
.fa .key { display:flex; flex-wrap:wrap; gap:.2em 1em; padding-top:.2em; }
.fa .key span { display:flex; align-items:center; gap:.4em; }
.fa .mark { display:inline-block; min-width:1.45em; height:1.45em; line-height:1.45em; border-radius:1em; text-align:center; font-weight:bold; }
.fa.rules { justify-content:space-evenly; padding:0 .5em; box-sizing:border-box; }
.fa.rules h3 { margin:0; font-size:calc(5.6 * var(--mm)); color:#ffe25b; }
.fa.rules p { margin:0; font-size:calc(4.8 * var(--mm)); line-height:1.12; }
`;
/** The marks' letters, in layout units. */
const LETTER = 5.2;
/** Between two pieces of a folded part. */
const SEAM = "#4a5aa8";

function marks(o: ArtOverlayContext, at: Place, show: boolean, f: Fold, letter: number): void {
  const { ctx, dpr } = o;
  const spot = (x: number, y: number): { x: number; y: number } => {
    const p = foldPoint(f, x, y);
    return o.toCanvas(p.x, p.y);
  };
  for (const s of at.stones) {
    if (s.unseen && !show) continue;
    const p = spot(s.x, s.y);
    ctx.fillStyle = s.unseen ? "#ff9a5a" : "#d8d8ff";
    ctx.fillRect(p.x, p.y, 40 * o.scale * dpr, Math.max(3 * dpr, 8 * o.scale * dpr));
  }
  if (show) {
    // The lines first, so that no mark is crossed.
    ctx.strokeStyle = BRINGER.fill;
    ctx.lineWidth = 3 * dpr;
    for (const s of at.spots) {
      if (!s.by) continue;
      const from = spot(s.by.x + 8, s.by.y - 8);
      const to = spot(s.x, s.y);
      // Not from one row of the page to another.
      if (Math.hypot(from.x - to.x, from.y - to.y) > 400 * o.scale * dpr) continue;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.font = `bold ${letter * dpr}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const mark = (x: number, y: number, look: Look): void => {
      const p = spot(x, y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, letter * 0.68 * dpr, 0, 2 * Math.PI);
      ctx.fillStyle = look.fill;
      ctx.fill();
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
      ctx.fillStyle = look.ink;
      ctx.fillText(look.mark, p.x, p.y);
    };
    for (const s of at.spots) if (s.by) mark(s.by.x + 8, s.by.y - 8, BRINGER);
    for (const s of at.spots) mark(s.x, s.y, s.kind === "part" ? { ...LOOKS.part, mark: String(s.to) } : LOOKS[s.kind]);
  }
  if (!o.target) return;
  // The player: a ring, so that nothing under it is lost.
  const p = o.toCanvas(o.target.x, o.target.y);
  for (const [colour, width] of [
    ["#000", 7],
    ["#ff4a3d", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, letter * 0.85 * dpr, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

/** The notes of this world as a row of discs, what is wanting, and the spells left. */
function fillTop(top: HTMLElement, n: Notes, magic: number): void {
  const count = el("div", "count");
  count.append(el("span", "", `Notes ${n.have} of ${n.need}`));
  for (let i = 0; i < n.need; i++) count.append(el("i", i < n.have ? "won" : ""));
  const row = el("div", "row");
  row.append(el("span", n.have >= n.need ? "want enough" : "want", wanting(n)), el("span", "", spells(magic)));
  top.replaceChildren(count, row);
}

function fillWords(words: HTMLElement, at: Place, show: boolean, tools?: PanelTools): void {
  const row = el("div", "row");
  row.append(el("span", "", where(at)));
  if (at.spots.length || at.stones.some((s) => s.unseen)) {
    const button = el("button", show ? "on" : "", show ? "Hide notes and doors" : "Show notes and doors");
    button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
    row.append(button);
  }
  words.replaceChildren(row);
  if (!show) return;
  const list = el("div", "key");
  for (const { look, text } of key(at)) {
    const line = el("span");
    const mark = el("b", "mark", look.mark);
    mark.style.background = look.fill;
    mark.style.color = look.ink;
    line.append(mark, el("span", "", text));
    list.append(line);
  }
  words.append(list);
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** The picture folded for one room, and the canvas that shows it. */
  fold: Fold | null;
  sheet: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
}
const states = new WeakMap<HTMLElement, Shown>();

/** Writes into an element only when what it says has changed. */
function once(at: HTMLElement, said: unknown, fill: () => void): void {
  const text = JSON.stringify(said);
  if (at.dataset.text === text) return;
  at.dataset.text = text;
  fill();
}

const map: PagePanel<View> = {
  id: "notes",
  title: "Notes and map",
  ownDrags: true,
  draw(root, { at, art, stored, show }, size, tools) {
    let box = root.querySelector<HTMLElement>(".fa");
    if (!box) {
      box = el("div", "fa");
      root.replaceChildren(box);
    }
    if (!at) {
      box.replaceChildren(el("div", "wait", "Enter a world to see its map and note target."));
      return;
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, fold: null, sheet: null, map: null };
    states.set(root, s);
    let top = box.querySelector<HTMLElement>(".top");
    let room = box.querySelector<HTMLElement>(".room");
    let words = box.querySelector<HTMLElement>(".words");
    if (!top || !room || !words) {
      top = el("div", "top");
      room = el("div", "room");
      words = el("div", "words");
      box.replaceChildren(top, room, words);
      s.map = null;
    }
    once(top, [at.notes, at.magic], () => fillTop(top, at.notes, at.magic));
    once(words, [show, where(at), at.spots.length > 0, key(at)], () => fillWords(words, at, show, tools));
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.fold = s.map = null;
    };
    if (art && s.key !== art) {
      const bytes = recallArtPicture(art);
      if (bytes) take(bytes);
      else if (tools?.store && stored && s.loading !== art) {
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
      room.replaceChildren(el("div", "wait", "Drawing the map…"));
      s.map = null;
      s.fold = null;
      return;
    }
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height - top.offsetHeight - words.offsetHeight);
    // Folded for the room without the key, so that a tap on the button does not lay the part out anew.
    const f = fold(s.picture.width, s.picture.height, width, Math.max(1, size.height - top.offsetHeight - 15 * size.mm));
    if (!s.fold || !s.map || s.fold.pieces !== f.pieces) {
      s.fold = f;
      s.sheet = folded(s.picture, f, SEAM);
      // The part is shown whole. A pinch or the wheel changes that until the next one.
      s.map = new ArtMapCanvas(el("canvas"), "fit");
      room.replaceChildren(s.map.canvas);
    }
    s.map.update({
      areaKey: art + "/" + f.pieces,
      picture: s.sheet!,
      viewW: width,
      viewH: height,
      target: foldPoint(f, at.x, at.y),
      holdMs: 4000,
      overlay: (o) => marks(o, at, show, f, LETTER * size.mm),
    });
  },
};

const how: PagePanel<View> = {
  id: "rules",
  title: "How notes count",
  draw(root, { at }) {
    let box = root.querySelector<HTMLElement>(".fa");
    if (!box) {
      box = el("div", "fa rules");
      root.replaceChildren(box);
    }
    if (!at) {
      box.replaceChildren(el("div", "wait", "Enter a world to see how notes count."));
      return;
    }
    const all = rules(at.notes);
    once(box, all, () => {
      box.replaceChildren(
        ...all.map(({ head, text }) => {
          const part = el("div");
          part.append(el("h3", "", head), el("p", "", text));
          return part;
        }),
      );
    });
  },
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map, how],
  quick: { panel: "notes", key: "n", label: "Notes and map" },
  follow: ({ at }) => (at ? "notes" : null),
};
