// The Ecco games' "Map" panel (the second screen's panel page, the column beside the game and the
// over layer on one screen): the whole level in one fixed frame by default, fitted to the level's
// size and the panel's (it never rescales as Ecco swims), with pinch, wheel, drag, and snap-back
// via shared/artmappanel.ts. Ecco is an arrow facing his way (Desert Strike's arrow) and the
// console's picture is a white outline. Browser only, except `mapScale`, which is plain. The views
// come from shared/eccomap.ts (EccoMapObserver).

import type { PagePanel, PagePanels, PanelSize } from "../../companion-kit/src/pagepanels.ts";
import { drawArrow } from "./arrow.ts";
import { drewAlready } from "./panelfit.ts";
import { ArtMapCanvas } from "./artmappanel.ts";
import { EccoMapObserver } from "./eccomap.ts";
import type { EccoMapFacts, EccoMapView } from "./eccomap.ts";

const STYLE = `
  .eccomap { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; }
  .eccomap canvas { flex: none; display: block; background: #0b0d12; image-rendering: pixelated; touch-action: none; }
  .eccomap .note { flex: none; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
  .eccomap [hidden] { display: none !important; }
`;

/** The line under the map, in layout units. */
const NOTE_MM = 7;
export const MAP_NOTE = "Arrow: Ecco; white box: the screen";
export const NO_MAP = "No map here: it shows while Ecco swims in a level.";

/**
 * Device pixels per level pixel for a level of `width` by `height` pixels in a room of that many
 * device pixels: the whole level fits. Depends on nothing but the two sizes, so the frame stays put.
 */
export function mapScale(width: number, height: number, roomWidth: number, roomHeight: number): number {
  if (width <= 0 || height <= 0) return 0;
  return Math.max(0, Math.min(roomWidth / width, roomHeight / height));
}

/** The level's picture, one canvas pixel a square, made once per picture. */
const pictures = new WeakMap<HTMLElement, { colours: string; canvas: HTMLCanvasElement }>();
const viewports = new WeakMap<HTMLElement, ArtMapCanvas>();

export function picture(box: HTMLElement, v: EccoMapView): HTMLCanvasElement {
  const kept = pictures.get(box);
  if (kept && kept.colours === v.colours) return kept.canvas;
  const small = document.createElement("canvas");
  small.width = v.width;
  small.height = v.height;
  const sctx = small.getContext("2d")!;
  const image = sctx.createImageData(v.width, v.height);
  for (let i = 0; i < v.width * v.height; i++) {
    const c = parseInt(v.colours.slice(i * 3, i * 3 + 3), 16);
    image.data[i * 4] = ((c >> 8) & 15) * 17;
    image.data[i * 4 + 1] = ((c >> 4) & 15) * 17;
    image.data[i * 4 + 2] = (c & 15) * 17;
    image.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(image, 0, 0);
  // The picture is in squares, so the viewport works in squares too: `paintMap` divides Ecco's
  // place and the console's box (level pixels) by `v.square`.
  pictures.set(box, { colours: v.colours, canvas: small });
  return small;
}

/**
 * Draws the map into `canvas` through the shared viewport (shared/artmappanel.ts) in its "fit"
 * mode: the whole level, centred, in the room `size` leaves above the note's line; a pinch, the
 * wheel or a drag moves it, and it goes back to the whole level when Ecco next moves.
 */
export function paintMap(box: HTMLElement, canvas: HTMLCanvasElement, v: EccoMapView, size: PanelSize): void {
  let vp = viewports.get(box);
  if (!vp || vp.canvas !== canvas) {
    vp = new ArtMapCanvas(canvas, "fit");
    viewports.set(box, vp);
  }
  const pic = picture(box, v);
  const viewW = Math.max(1, Math.floor(size.width));
  const viewH = Math.max(1, Math.floor(size.height - NOTE_MM * size.mm));
  const sq = Math.max(1, v.square);
  vp.update({
    areaKey: `${v.levelWidth}x${v.levelHeight}:${v.width}x${v.height}`,
    picture: pic,
    viewW,
    viewH,
    target: v.at ? { x: v.at.x / sq, y: v.at.y / sq } : null,
    overlay(o) {
      const { ctx, dpr } = o;
      if (v.screen) {
        const tl = o.toCanvas(v.screen.x / sq, v.screen.y / sq);
        const br = o.toCanvas((v.screen.x + v.screen.width) / sq, (v.screen.y + v.screen.height) / sq);
        const line = Math.max(1, Math.round(dpr));
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = line;
        ctx.strokeRect(Math.round(tl.x) + line / 2, Math.round(tl.y) + line / 2, Math.round(br.x - tl.x), Math.round(br.y - tl.y));
      }
      // The arrow's tip at Ecco's head, at least 3 units long.
      if (v.at) {
        const pt = o.toCanvas(v.at.x / sq, v.at.y / sq);
        drawArrow(ctx, pt.x, pt.y, v.at.angle, Math.max(Math.round(3 * size.mm * dpr), Math.round((96 / sq) * o.scale * dpr)));
      }
    },
  });
}

const mapPanel: PagePanel<EccoMapView> = {
  id: "map",
  title: "Map",
  draw(root, view, size) {
    let box = root.querySelector<HTMLElement>(".eccomap");
    if (!box) {
      box = document.createElement("div");
      box.className = "eccomap";
      const note = document.createElement("div");
      note.className = "note";
      box.append(document.createElement("canvas"), note);
      root.replaceChildren(box);
    }
    if (drewAlready(box, view, size)) return;
    const canvas = box.querySelector("canvas")!;
    const note = box.querySelector<HTMLElement>(".note")!;
    canvas.hidden = !view.on;
    note.textContent = view.on ? MAP_NOTE : NO_MAP;
    if (view.on) paintMap(box, canvas, view, size);
  },
};

/** The panels for an Ecco game with these facts: the map, first and alone. */
export function eccoPagePanels(facts: EccoMapFacts): PagePanels<EccoMapView> {
  return {
    observe: async () => new EccoMapObserver(facts),
    style: STYLE,
    panels: [mapPanel],
  };
}
