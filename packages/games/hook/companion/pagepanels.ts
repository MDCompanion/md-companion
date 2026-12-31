import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { fold, type Fold, foldedSize, foldPoint } from "../../shared/foldedmap.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { FULL, type MapView, observer, type Place, type SwitchShow } from "../panels.ts";
import { flying, key, type Look, LOOKS, reach, seconds, title } from "./layout.ts";

const css = `
.hk { display:flex; flex-direction:column; height:100%; font-size:calc(5.2 * var(--mm)); line-height:1.15; color:#fff; }
.hk .room { flex:1; min-height:0; min-width:0; }
.hk canvas { display:block; }
.hk .wait { padding:1em; }
.hk .words { flex:none; box-sizing:border-box; padding:calc(1 * var(--mm)) .4em; }
.hk .row { display:flex; align-items:center; justify-content:space-between; gap:.6em; min-height:calc(13 * var(--mm)); }
.hk button { min-height:calc(12 * var(--mm)); padding:0 .6em; font:inherit; font-weight:bold; color:#fff; background:#7a1f1a; border:2px solid #ffb9a8; border-radius:.4em; }
.hk button.on { background:#1c4a2c; border-color:#5dff8a; }
.hk .fly { flex:1; display:flex; align-items:center; gap:.4em; font-weight:bold; white-space:nowrap; }
.hk .bar { flex:1; height:.8em; border:2px solid #fff; border-radius:.3em; overflow:hidden; }
.hk .bar i { display:block; height:100%; background:#7cc8ff; }
.hk .left { min-width:3.2em; text-align:right; }
.hk .key { display:grid; grid-template-columns:repeat(4, auto 1fr); align-items:center; gap:.2em .35em; white-space:nowrap; padding-top:.2em; }
.hk .mark { display:inline-block; min-width:1.35em; height:1.35em; line-height:1.35em; border-radius:1em; text-align:center; font-weight:bold; }
`;
/** The marks' letters, in layout units. */
const LETTER = 5.2;
/** How far a sign stands over its place, in its own halves. */
const PIN = 1.7;
/** Between two pieces of a folded level. */
const SEAM = "#4a5aa8";
/** What flying still reaches. */
const REACH = "#7cc8ff";

/** The level's picture folded as the page needs it, drawn once. */
function folded(picture: HTMLCanvasElement, f: Fold): HTMLCanvasElement {
  if (f.pieces === 1) return picture;
  const canvas = el("canvas");
  [canvas.width, canvas.height] = foldedSize(f);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = SEAM;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let n = 0; n < f.pieces; n++) {
    const [fromX, fromY] = f.columns ? [0, n * f.height] : [n * f.width, 0];
    const to = foldPoint(f, fromX, fromY);
    ctx.fillStyle = "#000";
    ctx.fillRect(to.x, to.y, f.width, f.height);
    ctx.drawImage(picture, fromX, fromY, f.width, f.height, to.x, to.y, f.width, f.height);
  }
  return canvas;
}

function marks(o: ArtOverlayContext, at: Place, show: boolean, f: Fold, letter: number, picture: HTMLCanvasElement): void {
  const { ctx, dpr } = o;
  ctx.lineWidth = 3 * dpr;
  for (const b of reach(at, f, picture.width, picture.height)) {
    const p = o.toCanvas(b.x, b.y);
    const q = o.toCanvas(b.x + b.width, b.y + b.height);
    ctx.fillStyle = REACH + "38";
    ctx.fillRect(p.x, p.y, q.x - p.x, q.y - p.y);
    ctx.strokeStyle = REACH;
    ctx.strokeRect(p.x, p.y, q.x - p.x, q.y - p.y);
  }
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const r = letter * 0.72 * dpr;
  for (const s of show ? at.spots : []) {
    const look = s.to ? { ...LOOKS[s.kind], mark: s.to } : LOOKS[s.kind];
    const at = foldPoint(f, s.x, s.y);
    const foot = o.toCanvas(at.x, at.y);
    // The sign stands on a post, so that what it means stays in sight; at the top of the page it hangs.
    const up = foot.y > r * (PIN + 1) ? -1 : 1;
    ctx.fillStyle = look.fill;
    ctx.fillRect(foot.x - 2.5 * dpr, up < 0 ? foot.y - r * PIN : foot.y, 5 * dpr, r * PIN);
    ctx.beginPath();
    ctx.arc(foot.x, foot.y + up * r * PIN, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
    ctx.fillStyle = look.ink;
    ctx.fillText(look.mark, foot.x, foot.y + up * r * PIN);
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

function badge(look: Look): HTMLElement {
  const mark = el("span", "mark", look.mark);
  mark.style.background = look.fill;
  mark.style.color = look.ink;
  return mark;
}

/** The words: where you are, how long you can fly, the button, and once asked for the key to the signs. */
function fillWords(words: HTMLElement, at: Place, show: boolean, tools?: PanelTools): void {
  const row = el("div", "row");
  const fly = el("div", "fly");
  const bar = el("span", "bar");
  bar.append(el("i"));
  fly.append(el("span", "", "FLY"), bar, el("span", "left"));
  row.append(el("span", "", title(at)), fly);
  if (at.spots.length) {
    const button = el("button", show ? "on" : "", show ? "Hide signs" : "Show the way out");
    button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
    row.append(button);
  }
  words.replaceChildren(row);
  words.append(el("div", "", flying(at)));
  if (!show || !at.spots.length) return;
  const list = el("div", "key");
  for (const line of key(at)) list.append(badge(line.look), el("span", "", line.text));
  words.append(list);
}

/** The bar and the seconds change many times a second: only they are written then. */
function fly(words: HTMLElement, at: Place): void {
  const bar = words.querySelector<HTMLElement>(".bar i");
  const left = words.querySelector<HTMLElement>(".left");
  if (!bar || !left) return;
  bar.style.width = (at.frames / FULL) * 100 + "%";
  left.textContent = seconds(at);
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
    let box = root.querySelector<HTMLElement>(".hk");
    if (!box) {
      box = el("div", "hk");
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
    fly(words, at);
    const text = JSON.stringify([show, title(at), at.frames > 0, key(at).map((l) => l.text)]);
    if (words.dataset.text !== text) {
      words.dataset.text = text;
      fillWords(words, at, show, tools);
      fly(words, at);
    }
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height - words.offsetHeight);
    // Folded for the room without the key, so that a tap on the button does not lay the level out anew.
    const f = fold(s.picture.width, s.picture.height, width, Math.max(1, size.height - 21 * size.mm));
    if (!s.fold || !s.map || s.fold.pieces !== f.pieces) {
      s.fold = f;
      s.sheet = folded(s.picture, f);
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
      overlay: (o) => marks(o, at, show, f, LETTER * size.mm, s.picture!),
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
