import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, recallArtPicture } from "../../shared/artmap.ts";
import { artMapCanvas } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { Mission } from "../mission.ts";
import { observer, type View } from "../panels.ts";
import { LOOK } from "../picture.ts";
import { HEIGHT, WIDTH } from "../table.ts";
import { lines, type Line } from "./layout.ts";

export const RINGS = { gate: "#ffd02e", bonus: "#3fe0ff", sign: "#ff7ad9" } as const;

const css = `
.cb { display:flex; height:100%; box-sizing:border-box; gap:calc(2.5 * var(--mm)); font-size:calc(5 * var(--mm)); line-height:1.22; color:#fff; }
.cb canvas { display:block; flex:none; }
.cb .words { flex:1; min-width:0; overflow:hidden; }
.cb .words > div { display:flex; justify-content:space-between; gap:.6em; }
.cb .words span:last-child:not(:first-child) { white-space:nowrap; }
.cb .title { font-size:1.3em; font-weight:bold; }
.cb .title span + span { color:#ffd02e; }
.cb .head { font-weight:bold; margin-top:.5em; }
.cb .goal span + span { font-weight:bold; }
.cb .done { color:#6dff93; }
.cb .how { padding-left:.8em; color:#ffe9b0; }
.cb .note { margin-top:.5em; }
.cb.tall { flex-direction:column; align-items:center; }
.cb.tall .words { flex:none; align-self:stretch; }
.cb .wait { margin:auto; text-align:center; }
`;

/** The table's picture taken apart: the table, and a see-through look for each creature. */
interface Art {
  key: string;
  table: HTMLCanvasElement;
}
let art: Art | null = null;
let asked = "";

/** The picture beside the table has one colour for "nothing": made see-through here. */
function clear(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d")!;
  const looks = ctx.getImageData(WIDTH, 0, LOOK, HEIGHT);
  // The corner of the column is never drawn on.
  const at = (HEIGHT * LOOK - 1) * 4;
  const [r, g, b] = [looks.data[at], looks.data[at + 1], looks.data[at + 2]];
  for (let i = 0; i < looks.data.length; i += 4)
    if (looks.data[i] === r && looks.data[i + 1] === g && looks.data[i + 2] === b) looks.data[i + 3] = 0;
  ctx.putImageData(looks, WIDTH, 0);
}

function keep(key: string, bytes: Uint8Array | null | undefined): HTMLCanvasElement | null {
  const table = bytes ? artMapCanvas(bytes) : null;
  if (!table) return null;
  clear(table);
  art = { key, table };
  return table;
}

/** From this page's memory, or on a second screen from the store; until the new one is there the last one stays. */
function picture({ key, stored }: View, tools?: PanelTools): HTMLCanvasElement | null {
  if (!key) return null;
  if (art?.key === key) return art.table;
  const here = keep(key, recallArtPicture(key));
  if (here) return here;
  if (stored && tools?.store && asked !== key) {
    asked = key;
    tools.store
      .get(ART_STORE_KEY)
      .then((bytes) => {
        if (asked === key && keep(key, bytes)) tools.redraw();
      })
      .catch(() => {
        if (asked === key) asked = "";
      });
  }
  return art?.table ?? null;
}

function drawTable(canvas: HTMLCanvasElement, image: HTMLCanvasElement, view: View, height: number, mm: number): void {
  const dpr = globalThis.devicePixelRatio || 1;
  canvas.height = Math.round(height * dpr);
  canvas.width = Math.round((canvas.height * WIDTH) / HEIGHT);
  canvas.style.height = `${canvas.height / dpr}px`;
  canvas.style.width = `${canvas.width / dpr}px`;
  const ctx = canvas.getContext("2d")!;
  const k = canvas.height / HEIGHT;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, WIDTH, HEIGHT, 0, 0, canvas.width, canvas.height);
  const look = (is: number, x: number, y: number): boolean => {
    const n = view.looks.indexOf(is);
    if (n >= 0) ctx.drawImage(image, WIDTH, n * LOOK, LOOK, LOOK, (x - LOOK / 2) * k, (y - LOOK / 2) * k, LOOK * k, LOOK * k);
    return n >= 0;
  };
  for (const c of view.creatures) look(c.is, c.x, c.y);
  if (view.mission)
    for (const [spots, colour, r] of rings(view.mission)) for (const s of spots) circle(ctx, s.x * k, s.y * k, r * k, colour, mm * dpr);
  if (!view.ball) return;
  if (!look(1, view.ball.x, view.ball.y)) circle(ctx, view.ball.x * k, view.ball.y * k, 6 * k, "#fff", mm * dpr);
  circle(ctx, view.ball.x * k, view.ball.y * k, 13 * k, "#fff", mm * dpr);
}

/** The rings round what can be hit now: the diamond and the wall wear a big one. */
export function rings(m: Mission): [{ x: number; y: number }[], string, number][] {
  const all: [{ x: number; y: number }[], string, number][] = [];
  const add = (goals: { name: string; spots: { x: number; y: number }[] }[], colour: string): void => {
    for (const g of goals) all.push([g.spots, colour, /brick|layer|Wall/.test(g.name) ? 46 : /letters|targets/.test(g.name) ? 9 : 18]);
  };
  if (m.signs) add([m.signs], RINGS.sign);
  if (m.bonus) add([m.bonus], RINGS.bonus);
  add(m.goals, RINGS.gate);
  return all;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, unit: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 0.7 * unit;
  ctx.stroke();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 0.36 * unit;
  ctx.stroke();
}

function wordLine(line: Line): HTMLElement {
  const row = el("div", line.done ? `${line.kind} done` : line.kind);
  const text = el("span", "", line.text);
  if (line.kind === "head" && line.ring) text.style.color = RINGS[line.ring];
  row.append(text);
  if (line.more) row.append(el("span", "", line.more));
  return row;
}

const table: PagePanel<View> = {
  id: "table",
  title: "Table",
  draw(root, view, size, tools) {
    const image = picture(view, tools);
    if (!image || (!view.mission && !view.ball && !view.away)) {
      const box = el("div", "cb");
      box.append(el("div", "wait", "Start a game to see the whole table and your next target."));
      root.replaceChildren(box);
      return;
    }
    let canvas = root.querySelector<HTMLCanvasElement>(".cb canvas");
    if (!canvas) {
      const box = el("div", "cb");
      canvas = el("canvas");
      box.append(canvas, el("div", "words"));
      root.replaceChildren(box);
    }
    const box = root.querySelector<HTMLElement>(".cb")!;
    const words = root.querySelector<HTMLElement>(".cb .words")!;
    const tall = size.width < size.height;
    box.classList.toggle("tall", tall);
    const said: Line[] = view.away
      ? [
          { kind: "title", text: "Bonus stage" },
          { kind: "how", text: "The table waits as you left it." },
        ]
      : view.mission
        ? lines(view.mission)
        : [];
    if (!drewAlready(words, said, size)) {
      words.replaceChildren(...said.map(wordLine));
      // Too much for the page: explanations go first, from the foot up.
      if (!tall)
        for (const how of [...words.querySelectorAll(".how")].reverse()) {
          if (words.scrollHeight <= words.clientHeight) break;
          how.remove();
        }
    }
    if (drewAlready(canvas, [art?.key, view.ball, view.creatures, view.looks, view.mission], size)) return;
    const room = tall ? Math.max(1, size.height - words.offsetHeight - 2.5 * size.mm) : size.height;
    drawTable(canvas, image, view, Math.min(room, (size.width * HEIGHT) / WIDTH), size.mm);
  },
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [table],
  quick: { panel: "table", key: "n", label: "Table" },
  follow: ({ mission }) => (mission ? "table" : null),
};
