import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { type Box, Sheet } from "../../shared/sheet.ts";
import { knownCode } from "../memory.ts";
import { draw } from "../picture.ts";
import { type Gun, gun, KINDS, markPixels, type Status, status } from "../status.ts";

export interface Views {
  game: Status | null;
  /** Every gun, for the list; null while the player keeps it shut. */
  all: Gun[] | null;
  /** The guns' marks from the cartridge, as plain lists of pixels. */
  marks: number[][];
}
const KEPT = "guns.json";

const css = `
.rvt { width:100%; height:100%; overflow:hidden; background:#10131c; }
.rvt canvas { display:block; }
.rvt .wait { display:flex; align-items:center; justify-content:center; height:100%; text-align:center; font-size:calc(5.2 * var(--mm)); line-height:1.4; color:#fff; }
.rvt [hidden] { display:none !important; }
`;

interface State {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  wait: HTMLElement;
  /** The button on the canvas, and the canvas's pixels for one of the page's. */
  button: Box | null;
  dpr: number;
  all: boolean;
  tools?: PanelTools;
}
const states = new WeakMap<HTMLElement, State>();

function make(root: HTMLElement): State {
  const box = el("div", "rvt");
  const canvas = el("canvas");
  const wait = el("div", "wait", "Enter a level.");
  box.append(canvas, wait);
  const s: State = { box, canvas, wait, button: null, dpr: 1, all: false };
  canvas.addEventListener("click", (e) => {
    const at = canvas.getBoundingClientRect();
    const [x, y] = [(e.clientX - at.left) * s.dpr, (e.clientY - at.top) * s.dpr];
    const b = s.button;
    if (b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) s.tools?.act({ all: !s.all });
  });
  states.set(root, s);
  return s;
}

const weapons: PagePanel<Views> = {
  id: "weapons",
  title: "Weapons",
  draw(root, view, size, tools) {
    const s = states.get(root) ?? make(root);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    const { game, all, marks } = view;
    s.tools = tools;
    s.all = all !== null;
    s.wait.hidden = game !== null;
    s.canvas.hidden = game === null;
    if (!game) return;
    s.dpr = globalThis.devicePixelRatio || 1;
    const [w, h] = [Math.floor(size.width * s.dpr), Math.floor(size.height * s.dpr)];
    if (w < 1 || h < 1 || drewAlready(s.canvas, [game, s.all, s.dpr], size)) return;
    const sheet = new Sheet(w, h);
    s.button = draw(
      sheet,
      game,
      all,
      marks.map((m) => Uint32Array.from(m)),
      size.mm * s.dpr,
    );
    s.canvas.width = w;
    s.canvas.height = h;
    s.canvas.style.width = `${w / s.dpr}px`;
    s.canvas.style.height = `${h / s.dpr}px`;
    s.canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h), 0, 0);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open({ rom, kept, keep }) {
    const known = rom !== null && knownCode(rom);
    const guns = known ? KINDS.map((_, id) => gun(rom, id)) : [];
    const marks = known ? KINDS.map((_, id) => [...markPixels(rom, id)]) : [];
    let all = kept[KEPT] === true;
    return {
      observe: (ram) => ({ game: known ? status(ram, rom) : null, all: all ? guns : null, marks }),
      act(action) {
        all = (action as { all?: unknown }).all === true;
        keep(KEPT, all);
      },
    };
  },
  style: css,
  panels: [weapons],
  quick: { panel: "weapons", key: "n", label: "Weapons" },
  follow: ({ game }) => (game ? "weapons" : null),
};
