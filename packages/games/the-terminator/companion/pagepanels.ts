// The Map page: a strip with the whole stage, the part round the player as high as the page has room for, and a button
// for what the stage wants.
import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { type MapView, observer, type SwitchShow } from "../panels.ts";
import type { Place } from "../stage.ts";

const css = `
.tt { display:flex; flex-direction:column; height:100%; font-size:calc(5.4 * var(--mm)); line-height:1.15; color:#fff; }
.tt canvas { display:block; }
.tt .strip { flex:none; border-bottom:2px solid #6f8f97; }
.tt .room { flex:1; min-height:0; }
.tt .wait { padding:1em; }
.tt .row { flex:none; box-sizing:border-box; display:flex; align-items:center; justify-content:space-between; gap:.6em; min-height:calc(15 * var(--mm)); padding:calc(1 * var(--mm)) .3em; }
.tt .goal { color:#5dff8a; }
.tt button { flex:none; min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#7a1f1a; border:2px solid #ffb9a8; border-radius:.4em; }
.tt button.on { background:#1c4a2c; border-color:#5dff8a; }
`;
/** The map's own letters, in layout units: Size 4 on the handheld's second screen. */
const LETTER = 5.2;
/** The stages as the game's story names them. */
const STAGES = ["Los Angeles, 2029", "Los Angeles, 1984", "Los Angeles, 1984", "TechNoir", "Police station", "Factory"];
const YOU = "#ff4a3d";
const GOAL = "#5dff8a";
const SUPPLY = "#ffe25b";

export interface Mark {
  x: number;
  y: number;
  colour: string;
  text: string;
}

/** What is marked: the player, and once asked for the goal and what can be picked up. */
export function marks(at: Place, show: boolean): Mark[] {
  const you = { x: at.x, y: at.y, colour: YOU, text: "" };
  if (!show) return [you];
  return [
    ...at.supplies.map((s) => ({ x: s.x, y: s.y, colour: SUPPLY, text: s.what })),
    { x: at.goal.x, y: at.goal.y, colour: GOAL, text: "Goal" },
    you,
  ];
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, dpr: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1.5 * dpr;
  ctx.stroke();
}

/** The marks on the big part. One past its edge stands at the edge, with an arrow towards it. */
function onMap(o: ArtOverlayContext, all: readonly Mark[], letter: number): void {
  const { ctx, dpr } = o;
  const size = letter * dpr;
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const m of all) {
    const p = o.toCanvas(m.x, m.y);
    const right = o.viewW * dpr;
    const out = p.x < 0 ? -1 : p.x > right ? 1 : 0;
    if (out && m.colour !== GOAL) continue;
    const x = Math.max(size * 0.6, Math.min(right - size * 0.6, p.x));
    if (!out) dot(ctx, x, p.y, size * (m.text ? 0.35 : 0.42), m.colour, dpr);
    if (!m.text) continue;
    const text = out < 0 ? "◀ " + m.text : out > 0 ? m.text + " ▶" : m.text;
    const half = ctx.measureText(text).width / 2;
    ctx.textAlign = "center";
    const at = Math.max(half + 4, Math.min(right - half - 4, x));
    const up = p.y - size * (out ? 0 : 0.95);
    ctx.strokeStyle = "#000";
    ctx.lineWidth = size * 0.28;
    ctx.strokeText(text, at, up);
    ctx.fillStyle = m.colour;
    ctx.fillText(text, at, up);
  }
}

/** The whole stage across the page, with the screen's frame and the marks. */
class Strip {
  readonly canvas = el("canvas", "strip");
  private small: HTMLCanvasElement | null = null;
  private drawn = "";
  constructor(picture: HTMLCanvasElement, width: number, dpr: number) {
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round((picture.height * w) / picture.width));
    for (const c of [this.canvas, (this.small = document.createElement("canvas"))]) {
      c.width = w;
      c.height = h;
    }
    this.canvas.style.width = w / dpr + "px";
    this.canvas.style.height = h / dpr + "px";
    const ctx = this.small.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, 0, 0, w, h);
  }
  draw(at: Place, all: readonly Mark[], stageWidth: number, dpr: number): void {
    const scale = this.canvas.width / stageWidth;
    const spots = all.map((m) => [Math.round(m.x * scale), Math.round(m.y * scale), m.colour] as const);
    const frame = [at.screenX, at.screenY, 320, 224].map((v) => Math.round(v * scale));
    const now = JSON.stringify([spots, frame]);
    if (now === this.drawn) return;
    this.drawn = now;
    const ctx = this.canvas.getContext("2d")!;
    ctx.drawImage(this.small!, 0, 0);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeRect(frame[0], frame[1], frame[2], frame[3]);
    for (const [x, y, colour] of spots) dot(ctx, x, y, 5 * dpr, colour, dpr);
  }
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** Both made for one picture at one width. */
  map: ArtMapCanvas | null;
  strip: Strip | null;
  width: number;
}
const states = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<MapView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored, show }, size, tools) {
    let box = root.querySelector<HTMLElement>(".tt");
    if (!box) {
      box = el("div", "tt");
      root.replaceChildren(box);
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, map: null, strip: null, width: 0 };
    states.set(root, s);
    const wait = (text: string): void => {
      s.map = null;
      if (box.textContent !== text) box.replaceChildren(el("div", "wait", text));
    };
    if (!at || !art) return wait("Maps appear during stages.");
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.map = null;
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
    if (!s.picture || s.key !== art) return wait("Drawing the stage…");
    const dpr = window.devicePixelRatio || 1;
    if (!s.map || s.width !== size.width || !box.contains(s.map.canvas)) {
      // As high as the page has room for, following the player. A pinch or the wheel changes that until the next stage.
      s.map = new ArtMapCanvas(el("canvas"), { cover: 1 });
      // A stage short enough to be nearly all in the big part needs no strip.
      s.strip = s.picture.height / s.picture.width < 0.2 ? new Strip(s.picture, size.width, dpr) : null;
      s.width = size.width;
      const room = el("div", "room");
      room.append(s.map.canvas);
      box.replaceChildren(...(s.strip ? [s.strip.canvas] : []), room, el("div", "row"));
    }
    const row = box.querySelector<HTMLElement>(".row")!;
    const text = show ? at.goal.what : STAGES[at.stage];
    if (row.dataset.text !== text + show) {
      row.dataset.text = text + show;
      const button = el("button", show ? "on" : "", show ? "Hide the goal" : "Show the goal");
      button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
      row.replaceChildren(el("div", show ? "goal" : "", text), button);
    }
    const all = marks(at, show);
    s.strip?.draw(at, all, s.picture.width, dpr);
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - row.offsetHeight - (s.strip?.canvas.offsetHeight ?? 0)),
      target: { x: at.x, y: at.y },
      holdMs: 4000,
      overlay: (o) => onMap(o, all, LETTER * size.mm),
    });
  },
};

export const pagePanels: PagePanels<MapView> = {
  oneScreenTabs: {},
  observe: async ({ store }) => observer(store),
  style: css,
  panels: [map],
  quick: { panel: "map", key: "n", label: "Map" },
};
