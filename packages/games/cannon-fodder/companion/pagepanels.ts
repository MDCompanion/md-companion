// Cannon Fodder's second-screen panel on the page: the picture of picture.ts on a canvas, and the
// finger. A tap on Grenades or Rockets makes the next tap throw one; a tap on the map is a tap on
// that place of the game.
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { KeptPart } from "../../shared/sentonce.ts";
import { Sheet } from "../../shared/sheet.ts";
import { openPanels } from "../panels.ts";
import type { CannonFodderViews, Ground } from "../panels.ts";
import { drawFigures, drawMap, figuresKey, figuresOf, groundPixels, hit, layout, longestLine } from "../picture.ts";
import type { Layout } from "../picture.ts";

const STYLE = `
  .cannon-fodder { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .cannon-fodder canvas { display: block; cursor: crosshair; }
  .cannon-fodder .note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
  .cannon-fodder [hidden] { display: none !important; }
`;
const NOTE = "Start a phase to see the map.";

interface State {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  note: HTMLElement;
  sheet: Sheet | null;
  at: Layout | null;
  dpr: number;
  /** The size, the map and the numbers the layout was made for. */
  made: string;
  figures: string;
  ground: { key: number; made: string; pixels: Uint32Array } | null;
  whole: KeptPart<Ground>;
  tools: PanelTools | undefined;
}
const states = new WeakMap<HTMLElement, State>();

function make(root: HTMLElement): State {
  const box = el("div", "cannon-fodder"),
    canvas = el("canvas"),
    note = el("div", "note", NOTE);
  box.append(canvas, note);
  const s: State = {
    box,
    canvas,
    note,
    sheet: null,
    at: null,
    dpr: 1,
    made: "",
    figures: "",
    ground: null,
    whole: new KeptPart(),
    tools: undefined,
  };
  canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    const action = s.at && hit(s.at, (e.clientX - r.left) * s.dpr, (e.clientY - r.top) * s.dpr);
    if (action) s.tools?.act(action);
  });
  states.set(root, s);
  return s;
}

const mapPanel: PagePanel<CannonFodderViews> = {
  id: "map",
  title: "Map",
  draw(root, views, size, tools) {
    const s = states.get(root) ?? make(root);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    s.tools = tools;
    const { phase } = views;
    s.note.hidden = !!phase;
    s.canvas.hidden = !phase;
    const ground = phase && views.ground && s.whole.of(views.ground, tools);
    if (!phase || !ground) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const w = Math.floor(size.width * dpr),
      h = Math.floor(size.height * dpr);
    if (w < 1 || h < 1) return;
    const line = longestLine(phase),
      figures = figuresOf(phase).length;
    const made = [w, h, dpr, size.mm, ground.columns, ground.rows, figures, line].join();
    if (!s.sheet || !s.at || s.made !== made) {
      s.sheet = new Sheet(w, h);
      s.at = layout(w, h, size.mm * dpr, ground.columns, ground.rows, figures, line);
      s.dpr = dpr;
      s.made = made;
      s.figures = "";
      s.canvas.width = w;
      s.canvas.height = h;
      s.canvas.style.width = `${w / dpr}px`;
      s.canvas.style.height = `${h / dpr}px`;
    }
    const { sheet, at } = s;
    const { map } = at;
    if (s.ground?.key !== ground.key || s.ground.made !== made) {
      const squares = base64ToBytes(ground.squares),
        pictures = base64ToBytes(ground.pictures);
      if (!squares || !pictures) return;
      s.ground = { key: ground.key, made, pixels: groundPixels(squares, pictures, ground.colours, ground.columns, ground.rows, map) };
    }
    const ctx = s.canvas.getContext("2d");
    if (!ctx) return;
    const picture = new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h);
    const key = figuresKey(phase);
    if (key !== s.figures) drawFigures(sheet, phase, at);
    drawMap(sheet, phase, at, s.ground.pixels);
    // The numbers change now and then; the map every time.
    if (key !== s.figures) ctx.putImageData(picture, 0, 0);
    else ctx.putImageData(picture, 0, 0, map.x, map.y, map.w, map.h);
    s.figures = key;
  },
};

export const pagePanels: PagePanels<CannonFodderViews> = {
  oneScreenTabs: {},
  open: openPanels,
  style: STYLE,
  panels: [mapPanel],
};
