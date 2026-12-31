// The Map page: the whole maze in the game's own art with the player and the kiwi in its cage, and beside it the time until the chaser
// comes and the air left under water. The hidden way and the letters are marked once the player asks. It reads the game's memory and changes nothing.
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { Sheet } from "../../shared/sheet.ts";
import { observer, type ShowSecrets, type View } from "../artmap.ts";
import { drawWords, marks, type Paint, wordsWidth } from "../picture.ts";

const css = `
.nzs { display:flex; width:100%; height:100%; overflow:hidden; background:#10131c; }
.nzs canvas { display:block; flex:none; }
.nzs canvas.maze { touch-action:none; }
.nzs .side { flex:none; display:flex; flex-direction:column; }
.nzs button { flex:none; box-sizing:border-box; margin:0 calc(1 * var(--mm)) calc(1 * var(--mm)); padding:0; font-weight:bold; line-height:1; color:#fff; background:#3b2470; border:2px solid #c9a8ff; border-radius:.4em; }
.nzs button.on { background:#1c4a2c; border-color:#5dff8a; }
.nzs .wait { margin:auto; padding:0 1em; text-align:center; font-size:calc(5.2 * var(--mm)); line-height:1.4; color:#fff; }
.nzs [hidden] { display:none !important; }
`;
/** The button's height and letters, in layout units. */
const BUTTON = 11;
const BUTTON_LETTERS = 5.2;

interface State {
  box: HTMLElement;
  maze: HTMLCanvasElement;
  side: HTMLElement;
  words: HTMLCanvasElement;
  button: HTMLButtonElement;
  wait: HTMLElement;
  map: ArtMapCanvas;
  secrets: boolean;
  tools?: PanelTools;
}
const states = new WeakMap<HTMLElement, State>();

function make(root: HTMLElement): State {
  const box = el("div", "nzs");
  const maze = el("canvas", "maze");
  const side = el("div", "side");
  const words = el("canvas");
  const button = el("button");
  const wait = el("div", "wait");
  side.append(words, button);
  box.append(maze, side, wait);
  // The whole maze to begin with; a pinch goes closer.
  const s: State = { box, maze, side, words, button, wait, map: new ArtMapCanvas(maze, "fit"), secrets: false };
  button.addEventListener("click", () => s.tools?.act({ secrets: !s.secrets } satisfies ShowSecrets));
  states.set(root, s);
  return s;
}

let current: { key: string; image: HTMLCanvasElement } | null = null;
let asked = "";
/** The maze's picture: from this page's memory, or on a second screen from the store. */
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

/** A canvas as something that fills boxes. */
const paint = (ctx: CanvasRenderingContext2D): Paint => ({
  fill(x, y, w, h, rgb) {
    ctx.fillStyle = `#${rgb.toString(16).padStart(6, "0")}`;
    ctx.fillRect(x, y, w, h);
  },
});

const map: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const s = states.get(root) ?? make(root);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    s.tools = tools;
    s.secrets = view.secrets;
    const { game } = view;
    const image = game && picture(view, tools);
    const wait = !game ? "Start a game to see the whole maze." : !image ? "Waiting for the round map." : "";
    s.wait.textContent = wait;
    s.wait.hidden = wait === "";
    s.maze.hidden = s.side.hidden = wait !== "";
    if (!game || !image) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const [w, h, unit] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr), size.mm * dpr];
    if (w < 1 || h < 1) return;
    // A page higher than wide has the words under the maze.
    const tall = w < h;
    s.box.style.flexDirection = tall ? "column" : "row";
    const wide = tall ? w : wordsWidth(w, h, image.width, image.height, unit);
    const high = tall ? h - Math.min(Math.round((w * image.height) / image.width), h >> 1) : h;
    const foot = Math.round((BUTTON + 1) * unit);
    s.button.textContent = view.secrets ? "Hide secrets" : "Show secrets";
    s.button.className = view.secrets ? "on" : "";
    s.button.style.height = `${BUTTON * size.mm}px`;
    s.button.style.fontSize = `${BUTTON_LETTERS * size.mm}px`;
    // Where the player is changes all the time; the words do not.
    const said = { ...game, you: null, letters: null };
    if (!drewAlready(s.words, [said, view.secrets, wide, high], size)) {
      const sheet = new Sheet(wide, Math.max(1, high - foot));
      drawWords(sheet, game, view.secrets, unit);
      s.words.width = sheet.w;
      s.words.height = sheet.h;
      s.words.style.width = `${sheet.w / dpr}px`;
      s.words.style.height = `${sheet.h / dpr}px`;
      s.words.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), sheet.w, sheet.h), 0, 0);
    }
    if (drewAlready(s.maze, [view.key, view.secrets, game, w, h], size)) return;
    s.map.update({
      areaKey: view.key,
      picture: image,
      viewW: (tall ? w : Math.max(1, w - wide)) / dpr,
      viewH: (tall ? Math.max(1, h - high) : h) / dpr,
      target: game.you,
      glideMs: 150,
      holdMs: 3000,
      overlay: (o) => marks(paint(o.ctx), game, view.secrets, (x, y) => o.toCanvas(x, y), unit, o.target ?? game.you),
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
