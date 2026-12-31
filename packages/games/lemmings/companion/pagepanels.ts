// Lemmings' second-screen panel on the page: the picture of picture.ts on a canvas, and the finger.
// A tap on a job chooses it, on Pause stands the game still, on the level (or a finger drawn along
// it) brings the game's picture there.
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { KeptPart } from "../../shared/sentonce.ts";
import { Sheet } from "../../shared/sheet.ts";
import { openPanels } from "../panels.ts";
import type { LemmingsViews, Ground } from "../panels.ts";
import { drawFigures, drawMap, figuresKey, groundPixels, hit, layout } from "../picture.ts";
import type { Layout } from "../picture.ts";

const STYLE = `
  .lemmings { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .lemmings canvas { display: block; cursor: pointer; }
  .lemmings .level { position: absolute; touch-action: none; cursor: crosshair; }
  .lemmings .note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
  .lemmings [hidden] { display: none !important; }
`;
const NOTE = "Start a one-player level.";

interface State {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  level: HTMLElement;
  note: HTMLElement;
  sheet: Sheet | null;
  at: Layout | null;
  dpr: number;
  figures: string;
  ground: { key: number; size: string; pixels: Uint32Array } | null;
  whole: KeptPart<Ground>;
  tools: PanelTools | undefined;
}
const states = new WeakMap<HTMLElement, State>();

function make(root: HTMLElement): State {
  const box = el("div", "lemmings"),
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

const levelPanel: PagePanel<LemmingsViews> = {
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
    if (!s.sheet || !s.at || s.sheet.w !== w || s.sheet.h !== h || s.dpr !== dpr) {
      s.sheet = new Sheet(w, h);
      s.at = layout(w, h, size.mm * dpr);
      s.dpr = dpr;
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
    const mapSize = `${map.w}x${map.h}`;
    if (s.ground?.key !== ground.key || s.ground.size !== mapSize) {
      const planes = base64ToBytes(ground.b64);
      if (!planes) return;
      s.ground = { key: ground.key, size: mapSize, pixels: groundPixels(planes, ground.colours, map) };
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

export const pagePanels: PagePanels<LemmingsViews> = {
  oneScreenTabs: {},
  open: openPanels,
  style: STYLE,
  panels: [levelPanel],
};
