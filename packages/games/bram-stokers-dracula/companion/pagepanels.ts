import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { Sheet } from "../../shared/sheet.ts";
import { observer, type SwitchShow, type Views } from "../panels.ts";
import { nameOf, part, type Place } from "../stage.ts";
import { draw as drawWeapons } from "../weapons.ts";
import { labels } from "./labels.ts";

const css = `
.bsd { display:flex; flex-direction:column; height:100%; font-size:calc(5.2 * var(--mm)); line-height:1.2; color:#fff; }
.bsd canvas { display:block; }
.bsd .room { flex:1; min-height:0; }
.bsd .wait { padding:1em; }
.bsd .row { flex:none; box-sizing:border-box; display:flex; align-items:center; justify-content:space-between; gap:.6em; min-height:calc(15 * var(--mm)); padding:calc(1 * var(--mm)) .3em; }
.bsd .task { color:#6dff9a; font-weight:bold; }
.bsd button { flex:none; min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#7a1f1a; border:2px solid #ffb9a8; border-radius:.4em; }
.bsd button.on { background:#1c4a2c; border-color:#6dff9a; }
.bsw { width:100%; height:100%; overflow:hidden; background:#120d12; color:#fff; }
.bsw canvas { display:block; }
.bsw .wait { padding:1em; font-size:calc(5.2 * var(--mm)); }
`;
/** The map's letters, in layout units. */
const LETTER = 5.2;
const YOU = "#ff4a3d";
const COLOURS = { goal: "#6dff9a", thing: "#ffe25b" } as const;

/** The missiles, for the foot of the map while the way is hidden. */
const carried = (view: Views): string =>
  view.arms && view.arms.missile > 0 ? `${nameOf(view.arms.missile)}: ${view.arms.left} left` : "No missiles";

function marks(o: ArtOverlayContext, at: Place, show: boolean, letter: number): void {
  const { ctx, dpr, target } = o;
  const { left, top } = part(at.stage);
  const size = letter * dpr;
  const dot = size * 0.36;
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const spots = [];
  if (show)
    for (const [kind, s] of [...(at.goal ? [["goal", at.goal] as const] : []), ...at.things.map((t) => ["thing", t] as const)]) {
      const p = o.mark(s.x - left, s.y - top, dot);
      if (p) spots.push({ ...p, text: s.name, width: ctx.measureText(s.name).width, colour: COLOURS[kind] });
    }
  for (const s of spots) {
    ctx.beginPath();
    ctx.arc(s.x, s.y, dot, 0, 2 * Math.PI);
    ctx.fillStyle = s.colour;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
  }
  // The player: a ring, so that nothing under it is lost.
  const you = target && o.mark(target.x, target.y, size);
  if (you)
    for (const [colour, width] of [
      ["#000", 7],
      [YOU, 4],
    ] as const) {
      ctx.beginPath();
      ctx.arc(you.x, you.y, size * 0.75, 0, 2 * Math.PI);
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * dpr;
      ctx.stroke();
    }
  for (const l of labels(spots, size, o.viewW * dpr, o.viewH * dpr, you)) {
    ctx.strokeStyle = "#000";
    ctx.lineWidth = size * 0.28;
    ctx.strokeText(l.text, l.x, l.y);
    ctx.fillStyle = l.colour;
    ctx.fillText(l.text, l.x, l.y);
  }
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
}
const states = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<Views> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const { at, art, stored, show } = view;
    let box = root.querySelector<HTMLElement>(".bsd");
    if (!box) {
      box = el("div", "bsd");
      root.replaceChildren(box);
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, map: null };
    states.set(root, s);
    const wait = (text: string): void => {
      s.map = null;
      if (box.textContent !== text) box.replaceChildren(el("div", "wait", text));
    };
    if (!at) return wait("Enter a stage.");
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.map = null;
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
    if (!art || !s.picture || s.key !== art) return wait("Drawing the stage…");
    if (!s.map || !box.contains(s.map.canvas)) {
      // The stage is shown whole, a long low one in rows. A pinch or the wheel changes that until the next stage.
      s.map = new ArtMapCanvas(el("canvas"), "fit");
      const room = el("div", "room");
      room.append(s.map.canvas);
      box.replaceChildren(room, el("div", "row"));
    }
    const row = box.querySelector<HTMLElement>(".row")!;
    fillRow(row, view, at, tools);
    const { left, top } = part(at.stage);
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - row.offsetHeight),
      target: { x: at.x - left, y: at.y - top },
      holdMs: 4000,
      fold: true,
      overlay: (o) => marks(o, at, show, LETTER * size.mm),
    });
  },
};

/** Under the map: the missiles, or once asked for what to do next; and the button. */
function fillRow(row: HTMLElement, view: Views, at: Place, tools?: PanelTools): void {
  const { show } = view;
  const lines = show ? [at.task, at.more] : [carried(view)];
  const text = JSON.stringify([show, lines]);
  if (row.dataset.text === text) return;
  row.dataset.text = text;
  const words = el("div");
  lines.forEach((line, i) => {
    if (line) words.append(el("div", show && i === 0 ? "task" : "", line));
  });
  const button = el("button", show ? "on" : "", show ? "Hide the way" : "Show the way");
  button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
  row.replaceChildren(words, button);
}

const weapons: PagePanel<Views> = {
  id: "weapons",
  title: "Weapons",
  draw(root, { arms, feared, guardian, pictures }, size) {
    let box = root.querySelector<HTMLElement>(".bsw");
    if (!box) {
      box = el("div", "bsw");
      root.replaceChildren(box);
    }
    if (!arms || !pictures) {
      if (!box.querySelector(".wait")) box.replaceChildren(el("div", "wait", "Enter a stage."));
      return;
    }
    let canvas = box.querySelector("canvas");
    if (!canvas) {
      canvas = el("canvas");
      box.replaceChildren(canvas);
    }
    const dpr = globalThis.devicePixelRatio || 1;
    const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
    if (w < 1 || h < 1 || drewAlready(canvas, [arms, feared, guardian, dpr], size)) return;
    const sheet = new Sheet(w, h);
    drawWeapons(sheet, arms, feared, guardian, pictures, size.mm * dpr);
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w / dpr}px`;
    canvas.style.height = `${h / dpr}px`;
    canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h), 0, 0);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map, weapons],
  quick: { panel: "map", key: "n", label: "Map" },
  // With a guardian up there is nowhere to go, but the right weapon counts.
  follow: ({ at, guardian }) => (guardian ? "weapons" : at ? "map" : null),
};
