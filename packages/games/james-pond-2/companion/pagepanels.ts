import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { fold, type Fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { observer, type MapView, type Place, type SwitchShow } from "../panels.ts";
import { count, DOOR_LOOKS, key, type Look, LOOKS } from "./layout.ts";

const css = `
.jp { display:flex; flex-direction:column; height:100%; font-size:calc(5.2 * var(--mm)); line-height:1.15; color:#fff; }
.jp.beside { flex-direction:row; }
.jp .room { flex:1; min-height:0; min-width:0; }
.jp canvas { display:block; }
.jp .wait { padding:1em; }
.jp .words { flex:none; box-sizing:border-box; padding:calc(1 * var(--mm)) .4em; }
.jp .row { display:flex; align-items:center; justify-content:space-between; gap:.6em; min-height:calc(13 * var(--mm)); }
.jp button { min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#7a1f1a; border:2px solid #ffb9a8; border-radius:.4em; }
.jp button.on { background:#1c4a2c; border-color:#5dff8a; }
.jp .key { display:grid; grid-template-columns:auto 1fr; align-items:center; gap:.2em .5em; padding-top:.2em; }
.jp .mark { display:inline-block; min-width:1.45em; height:1.45em; line-height:1.45em; border-radius:1em; text-align:center; font-weight:bold; }
.jp .doors { grid-template-columns:auto 1fr auto; gap:.1em .5em; padding:0 0 .4em; }
.jp .doors .mark { height:1.3em; line-height:1.3em; min-width:1.3em; }
.jp.beside .words { display:flex; flex-direction:column; justify-content:center; }
.jp.beside button { align-self:flex-start; }
`;
/** The marks' letters, in layout units. */
const LETTER = 5.2;
/** How far a sign stands over its place, in its own halves. */
const PIN = 1.9;
/** Between two pieces of a folded level. */
const SEAM = "#4a5aa8";

function marks(o: ArtOverlayContext, at: Place, show: boolean, f: Fold, letter: number): void {
  const { ctx, dpr } = o;
  const disc = (x: number, y: number, r: number, fill: string): { x: number; y: number } => {
    const p = o.toCanvas(x, y);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * dpr, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
    return p;
  };
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const r = letter * 0.72;
  /** `up`: the sign stands on a post, so that what is beside the exit stays in sight. */
  const mark = (x: number, y: number, look: Look, up: boolean): void => {
    const p = foldPoint(f, x, y);
    let rise = 0;
    if (up) {
      const foot = o.toCanvas(p.x, p.y);
      const post = r * PIN * dpr;
      // At the top of the page it hangs.
      const over = foot.y > post + r * dpr;
      rise = ((over ? 1 : -1) * r * PIN) / o.scale;
      ctx.fillStyle = look.fill;
      ctx.fillRect(foot.x - 2.5 * dpr, over ? foot.y - post : foot.y, 5 * dpr, post);
    }
    const c = disc(p.x, p.y - rise, r, look.fill);
    ctx.fillStyle = look.ink;
    ctx.fillText(look.mark, c.x, c.y);
  };
  for (const d of at.doors) mark(d.x, d.y, { mark: d.mark, ...DOOR_LOOKS[d.is] }, false);
  for (const s of show ? at.spots : []) {
    if (s.kind !== "penguin") mark(s.x, s.y, LOOKS[s.kind], at.level !== 0);
    else {
      const p = foldPoint(f, s.x, s.y);
      disc(p.x, p.y, r * 0.5, LOOKS.penguin.fill);
    }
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

function badge(look: Pick<Look, "mark" | "fill" | "ink">): HTMLElement {
  const mark = el("span", "mark", look.mark);
  mark.style.background = look.fill;
  mark.style.color = look.ink;
  return mark;
}

/** The words: what is left to do, the button, and once asked for the key to the marks. Outside the factory, the doors. */
function fillWords(words: HTMLElement, at: Place, show: boolean, tools?: PanelTools): void {
  words.replaceChildren();
  if (at.doors.length) {
    const list = el("div", "key doors");
    for (const d of at.doors) {
      if (d.mark === "G") continue;
      const look = DOOR_LOOKS[d.is];
      const word = el("b", "", look.word);
      word.style.color = d.is === "open" ? look.fill : "#fff";
      list.append(badge({ mark: d.mark, ...look }), el("span", "", d.name), word);
    }
    list.append(badge({ mark: "G", fill: "#fff", ink: "#000" }), el("span", "", "Guardian"));
    words.append(list);
  }
  const row = el("div", "row");
  const left = count(at);
  if (left && !at.doors.length) row.append(el("span", "", left));
  if (at.spots.length) {
    const what = at.doors.length ? "the hidden door" : at.penguins > 0 ? "exits and penguins" : "the exits";
    const button = el("button", show ? "on" : "", (show ? "Hide " : "Show ") + what);
    button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
    row.append(button);
  }
  if (row.childElementCount) words.append(row);
  if (!show || !at.spots.length) return;
  const list = el("div", "key");
  for (const line of key(at)) list.append(badge(line.look), el("span", "", line.text));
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

const map: PagePanel<MapView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored, show }, size, tools) {
    let box = root.querySelector<HTMLElement>(".jp");
    if (!box) {
      box = el("div", "jp");
      root.replaceChildren(box);
    }
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the level…" : "Enter a level."));
      return;
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, fold: null, sheet: null, map: null };
    states.set(root, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.fold = s.map = null;
    };
    if (s.key !== art) {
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
    if (!s.picture || s.key !== art) {
      box.replaceChildren(el("div", "wait", "Drawing the level…"));
      return;
    }
    let room = box.querySelector<HTMLElement>(".room");
    let words = box.querySelector<HTMLElement>(".words");
    if (!room || !words) {
      room = el("div", "room");
      words = el("div", "words");
      box.replaceChildren(room, words);
      s.map = null;
    }
    // The doors stand beside the factory where the page is wide enough for both.
    const beside = at.doors.length > 0 && size.width > size.height;
    box.classList.toggle("beside", beside);
    const text = JSON.stringify([show, count(at), at.level, at.doors.map((d) => d.is), key(at).map((l) => l.text)]);
    if (words.dataset.text !== text) {
      words.dataset.text = text;
      fillWords(words, at, show, tools);
    }
    const width = Math.max(1, size.width - (beside ? words.offsetWidth : 0));
    const height = Math.max(1, size.height - (beside ? 0 : words.offsetHeight));
    // Folded for the room without the key, so that a tap on the button does not lay the level out anew.
    const f = fold(s.picture.width, s.picture.height, width, beside ? height : Math.max(1, size.height - 15 * size.mm));
    if (!s.fold || !s.map || s.fold.pieces !== f.pieces) {
      s.fold = f;
      s.sheet = folded(s.picture, f, SEAM);
      // The level is shown whole. A pinch or the wheel changes that until the next level.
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

export const pagePanels: PagePanels<MapView> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map],
  quick: { panel: "map", key: "n", label: "Map" },
  follow: ({ at }) => (at ? "map" : null),
};
