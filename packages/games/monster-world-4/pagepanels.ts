import type { PagePanels, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import type { GoalView } from "../shared/goals.ts";
import { attachZoom, type MapZoom, type ZoomPlan } from "../shared/mapzoom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import type { GoalAction, GoalsView } from "./goals.ts";
import { observer, type Views, type MapView } from "./panels.ts";

const style = `
.mw4{box-sizing:border-box;height:100%;display:flex;flex-direction:column;gap:calc(2 * var(--mm));color:#f3f5ff;font:calc(3.8 * var(--mm))/1.3 system-ui,sans-serif}
.mw4 header,.mw4 nav,.mw4 section{display:flex;align-items:center;flex-wrap:wrap;gap:calc(1.3 * var(--mm))}
.mw4 header{justify-content:space-between}
.mw4 strong{font-size:1.13em;color:#f3d58c}
.mw4 button{font:inherit;min-height:calc(10 * var(--mm));min-width:calc(10 * var(--mm));padding:0 .6em;border-radius:.4em;border:1px solid #7595b0;background:#233951;color:inherit;cursor:pointer}
.mw4 canvas{min-height:0;flex:1 1 auto;width:100%;height:0;display:block;touch-action:none;background:#0e1524}
.mw4 small{font:inherit;color:#c7daea}
.mw4 small b{color:#ffcf61}
.mw4-bag{overflow:auto}
.mw4 section>div{flex:1 0 30%;background:#1c3045;border-radius:.35em;padding:.35em .6em;box-sizing:border-box;overflow-wrap:anywhere}
.mw4 section span{display:block;color:#b9d4e6}
.mw4 section b{font-variant-numeric:tabular-nums}
.mw4 ul{margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10em),1fr));list-style:none;gap:.3em}
.mw4 li{border-left:.18em solid #5fcaba;padding:.2em .5em;background:#172938}
.mw4-goals{overflow:hidden}
.mw4-goals-list{flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:calc(1.3 * var(--mm))}
.mw4-goal{border:1px solid #2e4863;border-radius:.4em;background:#172938;padding:calc(1.2 * var(--mm)) calc(1.6 * var(--mm));display:flex;flex-direction:column;gap:calc(.8 * var(--mm))}
.mw4-goal.next{border-color:#ffcf61;background:#242c24}
.mw4-goal.done{opacity:.62;background:#121e2b}
.mw4-goal-row{display:flex;align-items:center;gap:calc(1.4 * var(--mm));width:100%}
.mw4-goal-tick{flex:none;width:calc(4.4 * var(--mm));height:calc(4.4 * var(--mm));border-radius:50%;border:2px solid #5fcaba;display:inline-flex;align-items:center;justify-content:center;font-weight:700;color:#0e1524}
.mw4-goal.next .mw4-goal-tick{border-color:#ffcf61}
.mw4-goal.done .mw4-goal-tick{border-color:#5fcaba;background:#5fcaba}
.mw4-goal-title{flex:1 1 auto;min-width:0;font-weight:650}
.mw4-goal.done .mw4-goal-title{font-weight:500;text-decoration:line-through;color:#a8bfd4}
.mw4-goal-tag{flex:none;color:#f3d58c;font-size:.9em;white-space:nowrap}
.mw4-goal.done .mw4-goal-tag{color:#9ab4cc}
.mw4-goal p{margin:0;color:#d6e4f0}
.mw4-goal-hint{padding:calc(.8 * var(--mm)) calc(1.2 * var(--mm));border-left:3px solid #ffcf61;background:#2a2515;color:#f7e8bc}
.mw4-goal-acts{display:flex;flex-wrap:wrap;gap:calc(1.2 * var(--mm))}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function bagPanel(root: HTMLElement, bag: Views["bag"]) {
  if (!bag) {
    root.textContent = "Waiting for Asha";
    return;
  }
  const box = el("div");
  box.className = "mw4 mw4-bag";
  function group(...rows: [string, string | number][]) {
    const section = el("section");
    for (const [label, value] of rows) {
      const card = el("div");
      card.append(el("span", label), el("b", String(value)));
      section.append(card);
    }
    box.append(section);
  }
  group(["Hearts", `${bag.hearts} / ${bag.capacity}`], ["Life Drops", `${bag.drops} / 10`], ["Gold", bag.gold]);
  box.append(el("small", `Heart capacity · ${bag.red} red + ${bag.blue} blue`));
  box.append(el("strong", "Equipment"));
  group(["Sword", bag.sword], ["Shield", bag.shield], ["Armour", bag.armor]);
  box.append(el("strong", `Items · ${bag.carried.length} / 10`));
  box.append(el("div", bag.medicine ? "Medicine ready" : "No medicine"));
  const list = el("ul");
  for (const item of bag.carried) list.append(el("li", item));
  box.append(list);
  const scroll = root.firstElementChild?.scrollTop ?? 0;
  root.replaceChildren(box);
  box.scrollTop = scroll;
}

function goalCard(g: GoalView, isNext: boolean, send: (action: GoalAction) => void) {
  const card = el("div");
  card.className = `mw4-goal${isNext ? " next" : ""}${g.state === "done" ? " done" : ""}`;
  const row = el("div");
  row.className = "mw4-goal-row";
  const tick = el("span", g.state === "done" ? "✓" : "");
  tick.className = "mw4-goal-tick";
  const title = el("span", g.title);
  title.className = "mw4-goal-title";
  const tagText =
    g.state === "done"
      ? g.doneHow === "player"
        ? "Ticked"
        : "Done"
      : isNext
        ? g.manual
          ? "Next · manual"
          : "Next"
        : g.manual
          ? "Manual"
          : "";
  row.append(tick, title);
  if (tagText) {
    const tag = el("span", tagText);
    tag.className = "mw4-goal-tag";
    row.append(tag);
  }
  card.append(row);
  if (isNext || g.state === "active") {
    card.append(el("p", g.body));
    if (g.hintShown) {
      const hint = el("p", g.hint);
      hint.className = "mw4-goal-hint";
      card.append(hint);
    }
    const acts = el("div");
    acts.className = "mw4-goal-acts";
    const hintBtn = el("button", g.hintShown ? "Hide hint" : "Hint");
    hintBtn.onclick = () => send({ type: "hint", id: g.id });
    acts.append(hintBtn);
    const tickBtn = el("button", "Tick done");
    tickBtn.onclick = () => send({ type: "tick", id: g.id });
    acts.append(tickBtn);
    card.append(acts);
  } else if (g.doneHow === "player") {
    const acts = el("div");
    acts.className = "mw4-goal-acts";
    const untickBtn = el("button", "Untick");
    untickBtn.onclick = () => send({ type: "untick", id: g.id });
    acts.append(untickBtn);
    card.append(acts);
  }
  return card;
}

function goalsPanel(root: HTMLElement, view: GoalsView | null, tools?: PanelTools) {
  if (!view) {
    root.textContent = "Waiting for Asha";
    return;
  }
  const send = (action: GoalAction) => tools?.act({ goals: action });
  const box = el("div");
  box.className = "mw4 mw4-goals";
  const head = el("header");
  head.append(
    el("strong", view.current ? `Next: ${view.current.title}` : "All story goals done"),
    el("small", `${view.done} / ${view.total} done`),
  );
  const list = el("div");
  list.className = "mw4-goals-list";
  const active = view.goals.filter((g) => g.state === "active");
  const done = view.goals.filter((g) => g.state === "done");
  for (const g of active) list.append(goalCard(g, view.current?.id === g.id, send));
  for (const g of done.reverse()) list.append(goalCard(g, false, send));
  box.append(head, list);
  const prevList = root.querySelector(".mw4-goals-list");
  const scroll = prevList?.scrollTop ?? 0;
  root.replaceChildren(box);
  list.scrollTop = scroll;
}

function makeMap(root: HTMLElement) {
  const box = el("div"),
    bar = el("header"),
    title = el("strong"),
    controls = el("nav"),
    canvas = el("canvas");
  box.className = "mw4";
  canvas.dataset.ownDrag = "1";
  canvas.setAttribute("aria-label", "Explored ground and Asha’s position");
  const legend = el("small");
  legend.append(el("b", "● Asha"), "   ·   White frame = screen   ·   Dark = unseen");
  bar.append(title, controls);
  box.append(bar, canvas, legend);
  root.replaceChildren(box);
  let current: MapView | null = null,
    zoom: MapZoom | null = null;
  function plan(z: MapZoom | null): ZoomPlan {
    const v = current!;
    const fit = Math.min(canvas.width / v.width, canvas.height / v.height);
    const cell = z && z.cell > fit ? z.cell : fit < 1 ? fit : Math.floor(fit);
    const follow = z?.centre ?? { x: v.x / 16, y: v.y / 16 };
    function axis(n: number, pixels: number, at: number) {
      const half = pixels / (2 * cell);
      return half >= n / 2 ? n / 2 : Math.min(n - half, Math.max(half, at));
    }
    return { cell, zoomed: cell > fit, centre: { x: axis(v.width, canvas.width, follow.x), y: axis(v.height, canvas.height, follow.y) } };
  }
  function paint() {
    const v = current;
    if (!v) return;
    const ratio = globalThis.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio)),
      height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, width, height);
    const { cell, centre } = plan(zoom);
    const ox = Math.round(width / 2 - centre.x * cell),
      oy = Math.round(height / 2 - centre.y * cell);
    ctx.fillStyle = "#080e19";
    ctx.fillRect(ox, oy, v.width * cell, v.height * cell);
    for (let i = 0; i < v.cells.length; i++) {
      const kind = v.cells[i];
      if (kind === " ") continue;
      const x = ox + (i % v.width) * cell,
        y = oy + Math.floor(i / v.width) * cell;
      ctx.fillStyle = kind === "#" ? "#518d88" : kind === "+" ? "#818fa7" : kind === ":" ? "#2a415d" : "#21334d";
      ctx.fillRect(x, y, cell, cell);
      if (kind === "#" && v.cells[i - v.width] !== "#") {
        ctx.fillStyle = "#97e2bc";
        ctx.fillRect(x, y, cell, Math.max(1, Math.floor(cell / 4)));
      } else if (kind === "|") {
        ctx.fillStyle = "#edb477";
        ctx.fillRect(x + Math.floor(cell / 3), y, Math.ceil(cell / 3), cell);
      }
    }
    const stroke = 2 * Math.max(1, Math.round(ratio));
    ctx.lineWidth = stroke;
    ctx.strokeStyle = "#fff";
    ctx.strokeRect(ox + Math.round((v.left * cell) / 16), oy + Math.round((v.top * cell) / 16), 16 * cell, 14 * cell);
    ctx.beginPath();
    ctx.arc(ox + Math.round((v.x * cell) / 16), oy + Math.round((v.y * cell) / 16), Math.max(4 * ratio, cell * 0.48), 0, Math.PI * 2);
    ctx.fillStyle = "#ffcf61";
    ctx.fill();
    ctx.strokeStyle = "#231e19";
    ctx.stroke();
  }
  const step = attachZoom(canvas, {
    plan: () => (current ? plan : null),
    get: () => zoom,
    set: (z) => {
      zoom = z;
    },
    render: paint,
    ratio: () => globalThis.devicePixelRatio || 1,
  });
  function button(label: string, click: () => void) {
    const b = el("button", label);
    b.onclick = click;
    controls.append(b);
  }
  button("−", () => step(false));
  button("+", () => step(true));
  button("Centre", () => {
    if (zoom) zoom.centre = null;
    paint();
  });
  button("Fit", () => {
    zoom = null;
    paint();
  });
  return {
    box,
    update(v: MapView) {
      if (current?.key !== v.key) zoom = null;
      current = v;
      title.textContent = v.name;
      paint();
    },
  };
}

const maps = new WeakMap<HTMLElement, ReturnType<typeof makeMap>>();
export const pagePanels: PagePanels<Views> = {
  style,
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
  observe: (context) => observer(context.store, context.now),
  panels: [
    {
      id: "map",
      title: "Map",
      ownDrags: true,
      draw(root, { map }, size) {
        if (drewAlready(root, map, size)) return;
        if (!map) {
          root.textContent = "Waiting for Asha";
          return;
        }
        let panel = maps.get(root);
        if (!panel || panel.box.parentNode !== root) {
          panel = makeMap(root);
          maps.set(root, panel);
        }
        panel.update(map);
      },
    },
    {
      id: "inventory",
      title: "Inventory",
      draw(root, { bag }, size) {
        if (!drewAlready(root, bag, size)) bagPanel(root, bag);
      },
    },
    {
      id: "goals",
      title: "Goals",
      draw(root, { goals }, size, tools) {
        if (!drewAlready(root, goals, size)) goalsPanel(root, goals, tools);
      },
    },
  ],
};
