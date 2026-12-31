import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { halfCanvas } from "../../bubsy/companion/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { type Fold, fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { type Kind, observer, type Place, type SwitchShow, type View } from "../panels.ts";
import { FLAG, FLY_IN, GOODS, type Look, LOOKS, ORB } from "./words.ts";

const css = `
.bz { display:flex; flex-direction:column; height:100%; font-size:calc(5.2 * var(--mm)); line-height:1.15; color:#fff; }
.bz .room { flex:1; min-height:0; }
.bz canvas { display:block; }
.bz .wait { padding:1em; }
.bz .words { flex:none; box-sizing:border-box; padding:calc(1 * var(--mm)) .5em; }
.bz .row { display:flex; align-items:center; justify-content:space-between; gap:.6em; min-height:calc(13 * var(--mm)); }
.bz button { min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#4a2a86; border:2px solid #cdb4ff; border-radius:.4em; }
.bz button.on { background:#1c4a2c; border-color:#5dff8a; }
.bz .row > span { flex:1; min-width:0; }
.bz .orbs { white-space:nowrap; margin-left:.6em; }
.bz .key { display:grid; grid-template-columns:auto 1fr auto 1fr; align-items:center; gap:.2em .5em; padding:.2em 0; }
.bz .doors { grid-template-columns:auto 1fr auto; gap:.45em .6em; padding:.4em 0 .8em; }
.bz .mark { display:inline-block; min-width:1.4em; height:1.4em; line-height:1.4em; border-radius:1em; text-align:center; font-weight:bold; }
.bz i { display:inline-block; width:.8em; height:.8em; border:.1em solid #000; border-radius:50%; margin-right:.35em; }
.bz .shop { display:grid; grid-template-columns:1fr auto auto; gap:0 .8em; padding:.4em .5em; align-content:space-between; height:100%; box-sizing:border-box; }
.bz .shop > .head { font-weight:bold; }
.bz .shop > .n { text-align:right; font-weight:bold; align-self:center; }
.bz .shop > .good { padding:.25em .4em; border-radius:.3em; }
.bz .shop > .good.on { background:#4a2a86; }
.bz .shop > .good b { display:block; font-size:1.15em; }
.bz .shop .no { color:#ffb1a6; }
`;
/** The marks' letters, in layout units. */
const LETTER = 5.2;
/** The picture is kept at half size: a whole level is up to 10,000 pixels long. */
const HALF = 2;
/** Between two pieces of a folded level. */
const SEAM = "#4a5aa8";

function marks(o: ArtOverlayContext, at: Place, show: boolean, f: Fold, letter: number): void {
  const { ctx, dpr } = o;
  const spot = (x: number, y: number): { x: number; y: number } => {
    const p = foldPoint(f, x / HALF, y / HALF);
    return o.toCanvas(p.x, p.y);
  };
  const disc = (p: { x: number; y: number }, r: number, fill: string): void => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * dpr, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = Math.max(1, Math.min(1.5, r * 0.4)) * dpr;
    ctx.stroke();
  };
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const r = letter * 0.72;
  const badge = (x: number, y: number, look: Pick<Look, "mark" | "fill" | "ink">): void => {
    const p = spot(x, y);
    disc(p, r, look.fill);
    ctx.fillStyle = look.ink;
    ctx.fillText(look.mark, p.x, p.y);
  };
  for (let i = 0; i < at.orbs.length; i += 2) disc(spot(at.orbs[i], at.orbs[i + 1]), letter * 0.18, ORB);
  for (let i = 0; i < at.flags.length; i += 3) {
    const p = spot(at.flags[i], at.flags[i + 1]);
    const size = letter * 0.7 * dpr;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + size);
    ctx.lineTo(p.x, p.y - size);
    ctx.lineTo(p.x + size * 1.2, p.y - size * 0.4);
    ctx.lineTo(p.x, p.y + size * 0.2);
    ctx.fillStyle = at.flags[i + 2] ? FLAG.passed : FLAG.fill;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
  }
  if (show) {
    for (const s of at.spots) {
      if (!s.to) continue;
      const [a, b] = [spot(s.x, s.y), spot(s.to.x, s.to.y)];
      const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const [dx, dy] = [((b.x - a.x) / long) * letter * dpr, ((b.y - a.y) / long) * letter * dpr];
      // The arrow's point stands just before the place, where another way may begin.
      const [tipX, tipY] = [b.x - dx * 0.45, b.y - dy * 0.45];
      const [footX, footY] = [tipX - dx * 0.8, tipY - dy * 0.8];
      for (const [colour, width] of [
        ["#000", 5],
        [LOOKS.way.fill, 2.5],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(footX, footY);
        ctx.strokeStyle = colour;
        ctx.lineWidth = width * dpr;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(footX - dy * 0.45, footY + dx * 0.45);
      ctx.lineTo(footX + dy * 0.45, footY - dx * 0.45);
      ctx.lineTo(tipX, tipY);
      ctx.fillStyle = LOOKS.way.fill;
      ctx.fill();
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
    }
    for (const s of at.spots) if (s.kind === "way") disc(spot(s.x, s.y), r * 0.6, LOOKS.way.fill);
    for (const kind of ["life", "game", "out"] as const) for (const s of at.spots) if (s.kind === kind) badge(s.x, s.y, LOOKS[kind]);
  }
  for (const d of at.doors) badge(d.x, d.y, { mark: d.mark, fill: d.done ? LOOKS.out.fill : "#fff", ink: "#000" });
  // Bubsy: a ring, so that nothing under it is lost.
  const p = spot(at.x, at.y);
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

const kinds = (at: Place): Kind[] => (["out", "way", "game", "life"] as const).filter((k) => at.spots.some((s) => s.kind === k));

/** The words under the map: the level's name, the orbs, the button, and once asked for the key. In the hub, the levels. */
function fillWords(words: HTMLElement, at: Place, show: boolean, tools?: PanelTools): void {
  words.replaceChildren();
  if (at.doors.length) {
    const list = el("div", "key doors");
    for (const d of at.doors) {
      const all = d.mark === "G" ? "opens when the five are done" : d.done ? "done" : "";
      const word = el("b", "", all);
      if (d.done) word.style.color = LOOKS.out.fill;
      list.append(badge({ mark: d.mark, fill: d.done ? LOOKS.out.fill : "#fff", ink: "#000" }), el("b", "", d.name), word);
    }
    words.append(list);
    return;
  }
  const row = el("div", "row");
  const left = el("span");
  const orbs = el("span", "orbs");
  const dot = el("i");
  dot.style.background = ORB;
  orbs.append(dot, el("b", "count"));
  left.append(el("b", "", at.name), " ", orbs);
  row.append(left);
  if (kinds(at).length) {
    const button = el("button", show ? "on" : "", show ? "Hide ways" : "Show ways");
    button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
    row.append(button);
  }
  words.append(row);
  if (!show || !kinds(at).length) return;
  const list = el("div", "key");
  for (const kind of kinds(at)) list.append(badge(LOOKS[kind]), el("span", "", kind === "way" && at.flying ? FLY_IN : LOOKS[kind].text));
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

function frame(root: HTMLElement): HTMLElement {
  let box = root.querySelector<HTMLElement>(".bz");
  if (!box) {
    box = el("div", "bz");
    root.replaceChildren(box);
  }
  return box;
}

const map: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored, show }, size, tools) {
    const box = frame(root);
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the level…" : "Enter a level."));
      return;
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, fold: null, sheet: null, map: null };
    states.set(root, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = halfCanvas(bytes);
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
    const text = JSON.stringify([show, at.key, at.doors.map((d) => d.done), kinds(at)]);
    if (words.dataset.text !== text) {
      words.dataset.text = text;
      fillWords(words, at, show, tools);
    }
    const count = words.querySelector<HTMLElement>(".count");
    if (count) count.textContent = String(at.orbs.length / 2);
    const height = Math.max(1, size.height - words.offsetHeight);
    // Folded for the room without the key, so that a tap on the button does not lay the level out anew.
    const f = fold(s.picture.width, s.picture.height, size.width, at.doors.length ? height : Math.max(1, size.height - 15 * size.mm));
    if (!s.fold || !s.map || s.fold.pieces !== f.pieces) {
      s.fold = f;
      s.sheet = folded(s.picture, f, SEAM);
      // The level is shown whole. A pinch or the wheel changes that until the next level.
      s.map = new ArtMapCanvas(el("canvas"), "fit");
      room.replaceChildren(s.map.canvas);
    }
    s.map.update({
      areaKey: `${art}/${f.pieces}`,
      picture: s.sheet!,
      viewW: size.width,
      viewH: height,
      target: foldPoint(f, at.x / HALF, at.y / HALF),
      holdMs: 4000,
      overlay: (o) => marks(o, at, show, f, LETTER * size.mm),
    });
  },
};

const giftShop: PagePanel<View> = {
  id: "shop",
  title: "Gift shop",
  draw(root, { shop }) {
    const box = frame(root);
    if (!shop) {
      box.replaceChildren(el("div", "wait", "Finish a level to see what each gift shop item does."));
      return;
    }
    const text = JSON.stringify(shop);
    if (box.dataset.shop === text) return;
    box.dataset.shop = text;
    const list = el("div", "shop");
    list.append(el("span", "head", `Cards: ${shop.cards}`), el("span", "head", "You have"), el("span", "head", "Cards"));
    shop.offers.forEach(({ have, cost, can }, i) => {
      const on = i === shop.at;
      const good = el("div", on ? "good on" : "good");
      good.append(el("b", "", GOODS[i].name), el("span", "", GOODS[i].does));
      // The row the hand is on: before and after buying one.
      const buys = on && can > 0;
      const price = el("span", can > 0 ? "n" : "n no", buys ? `${shop.cards} → ${shop.cards - cost}` : String(cost));
      list.append(good, el("span", "n", buys ? `${have} → ${have + 1}` : String(have)), price);
    });
    box.replaceChildren(list);
  },
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map, giftShop],
  quick: { panel: "map", key: "n", label: "Map" },
  follow: ({ at, shop }) => (shop ? "shop" : at ? "map" : null),
};
