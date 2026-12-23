// A view of the same 48 by 48 array used to paint the ground.
// Only mark observed ground codes. The Key also hides individual layers.
import type { PanelLogic, PanelSize, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { fitSquares } from "../shared/panelfit.ts";
import { Pan, valid } from "./pad.ts";
import { park, type Park } from "./park.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";

/** What the panels draw: the park's figures and the game's look (gamestyle.ts) for the theme. */
export type TpViews = { park: Park; gameStyle?: GameStyleView | null };

const key = [
  ["P", "Path", "#f6d388"],
  ["Q", "Queue", "#82dfff"],
  ["R", "Ride", "#fc8269"],
  ["S", "Shop", "#d4abfe"],
  ["E", "Entrance", "#fffcf2"],
  ["G", "Gate", "#eea7be"],
] as const;
export function openPark(): PanelLogic<TpViews> {
  const pan = new Pan();
  let last = -1;
  let gameStyle: GameStyleView | null = null;
  return {
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe(r, frame) {
      if (frame !== undefined) {
        if (frame < last) pan.start(null);
        last = frame;
      }
      const p = park(r);
      if (!p?.canPan) pan.start(null);
      return { park: p, gameStyle };
    },
    act(a) {
      if (!a || typeof a !== "object" || !("square" in a) || typeof a.square !== "number") return;
      const i = a.square;
      const p = { x: i % 48, y: Math.floor(i / 48) };
      if (valid(p)) pan.start(p);
    },
    pad: (r, held) => pan.pad(r, held),
  };
}
export const mapStyle = `
.tp-heading{display:flex;justify-content:space-between;align-items:center;gap:.4em}
.tp-board button{font:inherit;line-height:1.1;border:1px solid #63889c;border-radius:.32em;color:inherit;background:#213749;padding:.32em .55em;min-height:calc(var(--mm)*9)}
.tp-board button:focus-visible,.tp-board button:hover{outline:2px solid #ffc859}
.tp-board.tp-overview{display:flex;flex-direction:column;gap:.3em}
.tp-map{min-height:0;flex:1;display:flex;align-items:stretch;gap:.7em}
.tp-plot{min-width:0;flex:1;display:grid;place-items:center;background:#101f2a}
.tp-plot canvas{display:block;touch-action:manipulation;cursor:pointer}
.tp-key{display:flex;flex-direction:column;gap:.18em;justify-content:center;font-size:.9em}
.tp-key button{text-align:left;padding:.22em .35em}
.tp-key i{display:inline-block;width:.7em;height:.7em;margin-right:.38em}
.tp-key button[aria-pressed=false]{text-decoration:line-through;opacity:.68}
.tp-key strong{color:#f6ce67}
`;
export function toggleMap(box: HTMLElement, h: HTMLElement, tools?: PanelTools) {
  const b = el("button", "", box.dataset.map ? "Figures" : "Map");
  b.onclick = () => {
    box.dataset.map = box.dataset.map ? "" : "on";
    tools?.redraw();
  };
  h.classList.add("tp-heading");
  h.append(b);
}
export function drawParkMap(box: HTMLElement, p: NonNullable<Park>, size: PanelSize, tools?: PanelTools) {
  const { x, y } = p.cursor;
  let canvas = box.querySelector("canvas");
  if (!canvas) {
    const h = el("h3"),
      row = el("div", "tp-map"),
      plot = el("div", "tp-plot"),
      legend = el("div", "tp-key");
    h.append(el("span"));
    toggleMap(box, h, tools);
    canvas = el("canvas");
    canvas.setAttribute("aria-label", "Park map. Tap to move the pointer with the pad.");
    plot.append(canvas);
    legend.append(el("strong", "", "Key"));
    for (const [id, label, color] of key) {
      const b = el("button"),
        swatch = el("i");
      swatch.style.background = color;
      b.append(swatch, label);
      b.onclick = () => {
        const hidden = box.dataset.hidden ?? "";
        box.dataset.hidden = hidden.includes(id) ? hidden.replace(id, "") : hidden + id;
        tools?.redraw();
      };
      legend.append(b);
    }
    row.append(plot, legend);
    box.replaceChildren(h, row);
  }
  box.querySelector("h3 span")!.textContent = p.canPan ? `Park · ${x}, ${y}` : "Park · Close menus and put tools away to pan";
  const hidden = box.dataset.hidden ?? "";
  const buttons = box.querySelectorAll(".tp-key button");
  const scale = fitSquares(canvas, 48, 48, canvas.parentElement!.getBoundingClientRect(), size.mm);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#174036";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 48; i += 4) {
    ctx.fillStyle = "#225044";
    ctx.fillRect(i * scale, 0, 1, canvas.height);
    ctx.fillRect(0, i * scale, canvas.width, 1);
  }
  key.forEach(([id, , color], index) => {
    const show = !hidden.includes(id);
    buttons[index].setAttribute("aria-pressed", String(show));
    if (!show) return;
    ctx.fillStyle = color;
    for (let i = p.plan.indexOf(id); i >= 0; i = p.plan.indexOf(id, i + 1))
      ctx.fillRect((i % 48) * scale, Math.floor(i / 48) * scale, scale, scale);
  });
  // Invert the changing horizontal scroll at the two ends of the 192 park lines.
  ctx.beginPath();
  for (const [px, py] of [
    [0, 0],
    [320, 0],
    [320, 192],
    [0, 192],
  ]) {
    ctx.lineTo((x - 8 + (px + 104 - py / 2) / 24) * scale, (y - 6 + py / 16) * scale);
  }
  ctx.closePath();
  for (const [color, width] of [
    ["#0c1a23", 4],
    ["#ffffff", 2],
  ] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.strokeRect(x * scale, y * scale, scale, scale);
  }
  canvas.onclick = (e) => {
    if (!p.canPan) return;
    const b = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - b.left) * 48) / b.width),
      y = Math.floor(((e.clientY - b.top) * 48) / b.height);
    if (valid({ x, y })) tools?.act({ square: y * 48 + x });
  };
}
