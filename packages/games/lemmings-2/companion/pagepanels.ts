// Lemmings 2's second-screen panel on the page: the picture of picture.ts on a canvas, and the
// finger. A tap on a skill chooses it, on Pause, Fast or Fan works that sign of the game's bar, on
// the level (or a finger drawn along it) brings the game's picture there.
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { KeptPart } from "../../shared/sentonce.ts";
import { Sheet } from "../../shared/sheet.ts";
import { BLOCK_H, BLOCK_W } from "../level.ts";
import { openPanels } from "../panels.ts";
import type { Lemmings2Views, Ground } from "../panels.ts";
import { drawFigures, drawMap, figuresKey, groundPixels, hit, layout, placesOf } from "../picture.ts";
import type { Layout } from "../picture.ts";

const STYLE = `
  .lemmings-2 { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .lemmings-2 canvas { display: block; cursor: pointer; }
  .lemmings-2 .level { position: absolute; touch-action: none; cursor: crosshair; }
  .lemmings-2 .note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
  .lemmings-2 [hidden] { display: none !important; }
`;
const NOTE = "Start a level.";

interface State {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  level: HTMLElement;
  note: HTMLElement;
  sheet: Sheet | null;
  at: Layout | null;
  dpr: number;
  /** The size and the part of the level the layout was made for. */
  made: string;
  figures: string;
  ground: { key: number; made: string; pixels: Uint32Array } | null;
  whole: KeptPart<Ground>;
  tools: PanelTools | undefined;
}
const states = new WeakMap<HTMLElement, State>();

function make(root: HTMLElement): State {
  const box = el("div", "lemmings-2"),
    canvas = el("canvas"),
    level = el("div", "level"),
    note = el("div", "note", NOTE);
  // Over the level's picture: a finger drawn along it looks along the level and never changes panel.
  level.setAttribute(OWN_DRAG_ATTR, "");
  box.append(canvas, level, note);
  const s: State = {
    box,
    canvas,
    level,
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
  const ask = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    const action = s.at && hit(s.at, (e.clientX - r.left) * s.dpr, (e.clientY - r.top) * s.dpr);
    if (action) s.tools?.act(action);
  };
  canvas.addEventListener("click", ask);
  level.addEventListener("pointerdown", (e) => {
    level.setPointerCapture(e.pointerId);
    ask(e);
  });
  level.addEventListener("pointermove", (e) => {
    if (e.buttons) ask(e);
  });
  states.set(root, s);
  return s;
}

const levelPanel: PagePanel<Lemmings2Views> = {
  id: "level",
  title: "Level",
  draw(root, views, size, tools) {
    const s = states.get(root) ?? make(root);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    s.tools = tools;
    const { level } = views;
    s.note.hidden = !!level;
    s.canvas.hidden = s.level.hidden = !level;
    const ground = level && views.ground && s.whole.of(views.ground, tools);
    if (!level || !ground) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const w = Math.floor(size.width * dpr),
      h = Math.floor(size.height * dpr);
    if (w < 1 || h < 1) return;
    const part = { x: ground.x, y: ground.y, w: ground.columns * BLOCK_W, h: ground.rows * BLOCK_H };
    const made = [w, h, dpr, size.mm, part.x, part.y, part.w, part.h, placesOf(level)].join();
    if (!s.sheet || !s.at || s.made !== made) {
      s.sheet = new Sheet(w, h);
      s.at = layout(w, h, size.mm * dpr, part, placesOf(level));
      s.dpr = dpr;
      s.made = made;
      s.figures = "";
      s.canvas.width = w;
      s.canvas.height = h;
      s.canvas.style.width = `${w / dpr}px`;
      s.canvas.style.height = `${h / dpr}px`;
      const { map } = s.at;
      Object.assign(s.level.style, {
        left: `${map.x / dpr}px`,
        top: `${map.y / dpr}px`,
        width: `${map.w / dpr}px`,
        height: `${map.h / dpr}px`,
      });
    }
    const { sheet, at } = s;
    const { map } = at;
    if (s.ground?.key !== ground.key || s.ground.made !== made) {
      const blocks = base64ToBytes(ground.blocks),
        pictures = base64ToBytes(ground.pictures);
      if (!blocks || !pictures) return;
      s.ground = { key: ground.key, made, pixels: groundPixels(blocks, pictures, ground.colours, part, map) };
    }
    const ctx = s.canvas.getContext("2d");
    if (!ctx) return;
    const picture = new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h);
    const key = figuresKey(level);
    if (key !== s.figures) drawFigures(sheet, level, at);
    drawMap(sheet, level, at, s.ground.pixels);
    // The figures and buttons change once a second; the level every time.
    if (key !== s.figures) ctx.putImageData(picture, 0, 0);
    else ctx.putImageData(picture, 0, 0, map.x, map.y, map.w, map.h);
    s.figures = key;
  },
};

export const pagePanels: PagePanels<Lemmings2Views> = {
  oneScreenTabs: {},
  open: openPanels,
  style: STYLE,
  panels: [levelPanel],
};
