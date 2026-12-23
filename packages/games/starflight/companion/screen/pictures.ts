// The game's own pictures on the panels: read once from the page's storage, where the page
// companion keeps them (../../art.ts), and painted at whole numbers of device pixels.

import type { PanelTools } from "../../../../companion-kit/src/pagepanels.ts";
import { ART_NAME, unpackArt } from "../../art.ts";
import type { Art } from "../../art.ts";
import type { Scene } from "./engine.ts";

let art: Art | null = null;
let reading = false;
let tries = 0;

/** The pictures, or null until they are read; the panel is drawn again when they are. */
export function artFrom(tools: PanelTools | undefined): Art | null {
  const store = tools?.store;
  if (art || reading || !store || tries > 25) return art;
  reading = true;
  const again = () => {
    tries++;
    setTimeout(() => {
      reading = false;
      tools.redraw();
    }, 400);
  };
  store
    .get(ART_NAME)
    .then((bytes) => {
      art = bytes && unpackArt(bytes);
      if (!art) return again();
      tools.redraw();
    })
    .catch(again);
  return null;
}

const painted = new Map<string, HTMLCanvasElement>();

/** A picture in a colour set as a canvas of its own size, or null when there is no such picture. */
export function picture(a: Art | null, name: string, palette: string): HTMLCanvasElement | null {
  const spot = a?.pictures[name],
    colours = a?.palettes[palette];
  if (!a || !spot || !colours) return null;
  const key = `${name}|${palette}`;
  const known = painted.get(key);
  if (known) return known;
  const [width, height, at] = spot;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const c = colours[a.pixels[at + i]];
    if (c >= 0) image.data.set([c >> 16, (c >> 8) & 255, c & 255, 255], i * 4);
  }
  ctx.putImageData(image, 0, 0);
  painted.set(key, canvas);
  return canvas;
}

/** The width of the console's pixel to its height in the 320-wide picture the game runs in: its globes are round with it. */
export const PIXEL_WIDTH = 32 / 35;

/** Where a picture's own pixels lie in its frame, and its commonest colour. */
export interface Shape {
  x: number;
  y: number;
  width: number;
  height: number;
  tint: string;
}
const shapes = new Map<string, Shape>();
export function shapeOf(a: Art | null, name: string, palette: string): Shape | null {
  const spot = a?.pictures[name],
    colours = a?.palettes[palette];
  if (!a || !spot || !colours) return null;
  const key = `${name}|${palette}`,
    known = shapes.get(key);
  if (known) return known;
  const [width, height, at] = spot,
    count = new Array<number>(16).fill(0);
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let i = 0; i < width * height; i++) {
    const c = a.pixels[at + i];
    if (!c) continue;
    count[c]++;
    const x = i % width,
      y = Math.floor(i / width);
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)];
  }
  const tint = `#${Math.max(0, colours[count.indexOf(Math.max(...count))])
    .toString(16)
    .padStart(6, "0")}`;
  const made = { x: x0, y: y0, width: x1 - x0, height: y1 - y0, tint };
  shapes.set(key, made);
  return made;
}

/** A place for a picture, `k` device pixels to each of its own; it keeps its size while the pictures are read. */
export function pic(s: Scene, name: string, palette: string, k: number, cls = ""): string {
  const [w, h] = s.art?.pictures[name] ?? [64, 64];
  const css = (n: number) => `${((n * k) / s.dpr).toFixed(2)}px`,
    wide = name.startsWith("globe") ? PIXEL_WIDTH : 1;
  return `<canvas class="pic ${cls}" width="${w}" height="${h}" data-pic="${name}" data-pal="${palette}" style="width:${css(w * wide)};height:${css(h)}"></canvas>`;
}

/** The largest whole number of device pixels that keeps a picture `high` pixels tall within `units` layout units. */
export const wholeScale = (s: Scene, units: number, high: number): number => Math.max(1, Math.floor((units * s.size.mm * s.dpr) / high));

const drawn = new WeakMap<HTMLCanvasElement, string>();
export function paintPictures(el: HTMLElement, s: Scene): void {
  for (const canvas of el.querySelectorAll<HTMLCanvasElement>("canvas[data-pic]")) {
    const key = `${canvas.dataset.pic}|${canvas.dataset.pal}`;
    if (drawn.get(canvas) === key) continue;
    const source = picture(s.art, canvas.dataset.pic!, canvas.dataset.pal!),
      ctx = canvas.getContext("2d");
    if (!source || !ctx) continue;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0);
    drawn.set(canvas, key);
  }
}
