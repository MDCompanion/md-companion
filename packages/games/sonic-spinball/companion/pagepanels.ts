import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { observer, type View } from "../artmap.ts";
import type { Status } from "../status.ts";

const css = `
.sb { display:flex; height:100%; box-sizing:border-box; gap:calc(2 * var(--mm)); font-size:calc(5 * var(--mm)); line-height:1.2; color:#dfe8ff; }
.sb.tall { flex-direction:column; gap:calc(1 * var(--mm)); }
.sb canvas.map { display:block; flex:none; touch-action:none; }
.sb .side { flex:1; min-width:0; display:flex; flex-direction:column; justify-content:center; gap:calc(3 * var(--mm)); }
.sb.tall .side { flex:none; flex-flow:row wrap; justify-content:space-between; gap:0 .8em; }
.sb h3 { margin:0; font-size:calc(6.6 * var(--mm)); color:#fff; }
.sb .line { display:flex; align-items:center; gap:.5em; }
.sb .words { display:flex; flex-direction:column; min-width:0; }
.sb.tall .words { flex-direction:row; align-items:baseline; gap:.4em; }
.sb b { color:#fff; font-size:1.25em; font-variant-numeric:tabular-nums; }
.sb .line canvas { flex:none; }
.sb .wait { margin:auto; }
`;

/** An emerald: whole while it is still on the table, an outline once it is found. Its middle at x, y; r half its height. */
function gem(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, taken: boolean): void {
  ctx.beginPath();
  for (const [dx, dy] of [
    [-0.45, -1],
    [0.45, -1],
    [0.85, -0.35],
    [0, 1],
    [-0.85, -0.35],
  ])
    ctx.lineTo(x + dx * r, y + dy * r);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = r * 0.62;
  ctx.strokeStyle = "#04120a";
  ctx.stroke();
  if (!taken) {
    ctx.fillStyle = "#27e06f";
    ctx.fill();
  }
  ctx.lineWidth = r * 0.24;
  ctx.strokeStyle = taken ? "#a9c4b2" : "#fff";
  ctx.stroke();
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = r * 1.5;
  ctx.strokeStyle = "#1c1200";
  ctx.stroke();
  ctx.lineWidth = r * 0.8;
  ctx.strokeStyle = "#ffd23c";
  ctx.stroke();
}

function sonic(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = "#1e4dff";
  ctx.fill();
  ctx.lineWidth = r * 0.75;
  ctx.strokeStyle = "#101010";
  ctx.stroke();
  ctx.lineWidth = r * 0.4;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
}

/** The marks of the map: rings small, the emeralds over them, Sonic on top. */
function marks(o: ArtOverlayContext, game: Status, mm: number): void {
  const unit = mm * o.dpr;
  for (let i = 0; game.rings && i < game.rings.length; i += 2) {
    const p = o.toCanvas(game.rings[i], game.rings[i + 1]);
    ring(o.ctx, p.x, p.y, 0.5 * unit);
  }
  for (const emerald of game.emeralds) {
    const p = o.toCanvas(emerald.x, emerald.y);
    gem(o.ctx, p.x, p.y, (emerald.taken ? 1.7 : 2.4) * unit, emerald.taken);
  }
  if (!o.target) return;
  const p = o.toCanvas(o.target.x, o.target.y);
  sonic(o.ctx, p.x, p.y, 1.5 * unit);
}

/** A mark of the map beside its words. */
function icon(mm: number, draw: (ctx: CanvasRenderingContext2D, x: number, y: number, unit: number) => void): HTMLCanvasElement {
  const dpr = globalThis.devicePixelRatio || 1;
  const canvas = el("canvas");
  canvas.width = canvas.height = Math.round(6.4 * mm * dpr);
  canvas.style.width = canvas.style.height = canvas.width / dpr + "px";
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, canvas.width / 2, canvas.width / 2, mm * dpr);
  return canvas;
}

let current: { key: string; image: HTMLCanvasElement } | null = null;
let asked = "";
/** The table's picture: from this page's memory, or on a second screen from the store. */
function picture({ key, stored }: View, tools?: PanelTools): HTMLCanvasElement | null {
  if (!key) return null;
  if (current?.key === key) return current.image;
  const bytes = recallArtPicture(key);
  const image = bytes && artMapCanvas(bytes);
  if (image) {
    current = { key, image };
    return image;
  }
  if (stored && tools?.store && asked !== key) {
    asked = key;
    tools.store
      .get(ART_STORE_KEY)
      .then((kept) => {
        if (asked !== key) return;
        asked = "";
        const drawn = kept && artMapCanvas(kept);
        if (!drawn) return;
        current = { key, image: drawn };
        tools.redraw();
      })
      .catch(() => {
        if (asked === key) asked = "";
      });
  }
  return null;
}

/** The words beside the map. */
export function words(game: Status): { name: string; emeralds: string; found: string; rings: string | null } {
  const all = game.emeralds.length;
  return {
    name: game.name,
    emeralds: `${game.taken} of ${all}`,
    found: game.taken >= all ? "All emeralds found" : "Emeralds",
    rings: game.rings ? String(game.rings.length / 2) : null,
  };
}

const maps = new WeakMap<HTMLCanvasElement, ArtMapCanvas>();
const map: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, view, size, tools) {
    const { game } = view;
    const image = game && picture(view, tools);
    if (!game || !image) {
      const why = game ? "Waiting for the table." : "Start a game to see the whole table.";
      if (root.querySelector(".sb .wait")?.textContent === why) return;
      const box = el("div", "sb");
      box.append(el("div", "wait", why));
      root.replaceChildren(box);
      return;
    }
    let canvas = root.querySelector<HTMLCanvasElement>(".sb canvas.map");
    if (!canvas) {
      const box = el("div", "sb");
      canvas = el("canvas", "map");
      box.append(canvas, el("div", "side"));
      root.replaceChildren(box);
      // The whole table to begin with; a pinch goes closer.
      maps.set(canvas, new ArtMapCanvas(canvas, "fit"));
    }
    const box = root.querySelector<HTMLElement>(".sb")!;
    const side = root.querySelector<HTMLElement>(".sb .side")!;
    const tall = size.width < size.height;
    box.classList.toggle("tall", tall);
    const said = words(game);
    if (!drewAlready(side, said, size)) {
      side.replaceChildren(el("h3", "", said.name));
      const line = (label: string, value: string | null, draw: Parameters<typeof icon>[1]): void => {
        const row = el("div", "line");
        const text = el("div", "words");
        text.append(el("span", "", label));
        if (value !== null) text.append(el("b", "", value));
        row.append(icon(size.mm, draw), text);
        side.append(row);
      };
      line(said.found, said.emeralds, (ctx, x, y, unit) => gem(ctx, x, y, 2.4 * unit, false));
      if (said.rings !== null) line("Rings left", said.rings, (ctx, x, y, unit) => ring(ctx, x, y, 1.5 * unit));
      line("Sonic", null, (ctx, x, y, unit) => sonic(ctx, x, y, 1.7 * unit));
    }
    if (drewAlready(canvas, [view.key, game], size)) return;
    // Beside the words the map takes the width the whole table needs, and no more than leaves them room.
    const wide = Math.round(Math.min(size.width - 38 * size.mm, (size.height * image.width) / image.height));
    maps.get(canvas)!.update({
      areaKey: String(game.table),
      picture: image,
      viewW: tall ? size.width : Math.max(1, wide),
      viewH: tall ? Math.max(1, size.height - side.offsetHeight - size.mm) : size.height,
      target: game.sonic,
      glideMs: 150,
      holdMs: 3000,
      overlay: (o) => marks(o, game, size.mm),
    });
  },
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map],
  quick: { panel: "map", key: "n", label: "Map" },
  follow: ({ game }) => (game ? "map" : null),
};
