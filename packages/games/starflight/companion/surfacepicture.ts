// A planet's surface as a picture, read from the companion's storage, where the game page keeps the
// one it made last (surfacemap.ts). Browser only.

import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { artMapCanvas } from "../../shared/artmappanel.ts";
import { SURFACE_MAP_NAME, surfacePlanet } from "../surfacemap.ts";
import type { SurfaceMapView } from "../surfacemap.ts";

/** Pictures read from storage, by key (the newest two), and the key being read. */
const surfacePictures = new Map<string, HTMLCanvasElement>();
let surfaceLoading = "";
let surfaceTries = 0;
/** The picture key the tries are counted for: a retry empties surfaceLoading, so that cannot tell. */
let surfaceTriesKey = "";
/** The same planet at another hour keeps its zoom. */
const planetOf = surfacePlanet;
/** A kept picture's key, from its header (artmap.ts's format), without unpacking it. */
function pictureKey(bytes: Uint8Array): string {
  if (bytes.length < 16) return "";
  const len = (bytes[14] << 8) | bytes[15];
  return new TextDecoder().decode(bytes.subarray(16, 16 + len));
}

/**
 * The picture the view names, once read from the game's storage (the game page keeps it there);
 * until then the last one of the same planet, or null (the grid is shown). The panel is drawn
 * again when it is in.
 */
export function surfacePicture(view: SurfaceMapView, tools: PanelTools | undefined): HTMLCanvasElement | null {
  const have = surfacePictures.get(view.key);
  if (have) return have;
  let older: HTMLCanvasElement | null = null;
  for (const [key, canvas] of surfacePictures) if (planetOf(key) === planetOf(view.key)) older = canvas;
  const store = tools?.store;
  if (!store || surfaceLoading === view.key) return older;
  if (surfaceTriesKey !== view.key) {
    surfaceTriesKey = view.key;
    surfaceTries = 0;
  }
  surfaceLoading = view.key;
  const retry = () => {
    // The write may still be on its way: look again shortly, a few times.
    if (++surfaceTries > 25) return void tools!.redraw(); // gave up: the grid takes the place of the waiting box
    setTimeout(() => {
      if (surfaceLoading === view.key) surfaceLoading = "";
      tools!.redraw();
    }, 400);
  };
  void store
    .get(SURFACE_MAP_NAME)
    .then((bytes) => {
      const canvas = bytes && pictureKey(bytes) === view.key ? artMapCanvas(bytes) : null;
      if (!canvas) return void retry();
      if (surfacePictures.size >= 2) surfacePictures.delete(surfacePictures.keys().next().value!);
      surfacePictures.set(view.key, canvas);
      tools!.redraw();
    })
    .catch(() => void retry());
  return older;
}

/** True once the picture was looked for long enough: the grid takes the place of the waiting box. */
export const gaveUp = (key: string): boolean => surfaceTriesKey === key && surfaceTries > 25;
