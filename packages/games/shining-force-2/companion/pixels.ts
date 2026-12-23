// The game's own pictures in the panels: portraits, map sprites and icons (../art.ts) and the
// battlefields (../mapimage.ts). Browser only. A panel asks for a picture by name while it draws;
// the first time it gets a blank of the same size, and the panel is drawn again once the picture
// is there. Always shown at whole-number scales, so every game pixel stays square.
//
// Where they come from is the page's business: the standalone page asks the game page's companion
// for them (pagepanels.ts); the PC's companion page has them from its host by address.

import { readPicture } from "../art.ts";
import type { Picture } from "../art.ts";

type Drawable = HTMLCanvasElement | HTMLImageElement;

export const pixels = {
  /** Device pixels to a CSS pixel, and CSS pixels to a layout unit: set before each draw. */
  dpr: 1,
  mm: 4,
  /** Goes up when a picture has arrived: part of what a panel is redrawn for. */
  serial: 0,
  /** Asks for a picture; `pixels.arrived` is called with it. */
  ask: (name: string): void => loadByAddress(name, `/companion/art/${name}.png`),
  /** A battle's whole field, 24 pixels to a square, or null until there is one. */
  field: (battle: number, _area: { width: number; height: number }): Drawable | null => {
    const name = `field${battle}`;
    if (!asked.has(name)) loadByAddress(name, `/companion/field/${battle}.png`);
    return have.get(name) ?? null;
  },
  /** Draws the panel on show again. */
  redraw: (): void => {},
};

const have = new Map<string, Drawable>();
const urls = new Map<string, string>();
const asked = new Set<string>();

function loadByAddress(name: string, address: string): void {
  asked.add(name);
  const img = new Image();
  img.onload = () => arrived(name, img);
  img.src = address;
}

export function arrived(name: string, picture: Drawable): void {
  have.set(name, picture);
  if (!name.startsWith("field")) urls.set(name, picture instanceof HTMLCanvasElement ? picture.toDataURL() : picture.src);
  pixels.serial++;
  pixels.redraw();
}

/** A kept picture's bytes (art.ts packPicture) as a canvas, or null when they are not one. */
export function canvasOf(bytes: Uint8Array): HTMLCanvasElement | null {
  const p = readPicture(bytes);
  return p && paintPicture(p);
}

function paintPicture(p: Picture): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = p.width;
  canvas.height = p.height;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const data = new ImageData(p.width, p.height);
  p.pixels.forEach((c, i) => {
    if (c) data.data.set([p.colours[c * 3], p.colours[c * 3 + 1], p.colours[c * 3 + 2], 255], i * 4);
  });
  g.putImageData(data, 0, 0);
  return canvas;
}

/** A picture that did not come may be asked for again. */
export const forget = (name: string): void => void asked.delete(name);

/** A picture to draw on a canvas, or null until it is there. */
export function drawable(name: string): Drawable | null {
  const p = have.get(name);
  if (p) return p;
  if (!asked.has(name)) {
    asked.add(name);
    pixels.ask(name);
  }
  return null;
}

/** Width and height in game pixels, by the first letter of a picture's name. */
const SIZES: Record<string, [number, number]> = { p: [48, 64], s: [24, 24], t: [24, 24], i: [16, 24] };

/** The largest whole number of device pixels to a game pixel that keeps `high` game pixels within `units` layout units. */
export const pixelScale = (units: number, high: number): number => Math.max(1, Math.floor((units * pixels.mm * pixels.dpr) / high));

/** The picture as an element, as tall as fits in `units` layout units. */
export function art(name: string, units: number, cls = ""): string {
  const [w, h] = SIZES[name[0]] ?? [24, 24];
  const k = pixelScale(units, h) / pixels.dpr;
  const style = `style="width:${w * k}px;height:${h * k}px"`;
  drawable(name);
  const url = urls.get(name);
  return url ? `<img class="px ${cls}" alt="" draggable="false" ${style} src="${url}">` : `<span class="px ${cls}" ${style}></span>`;
}
