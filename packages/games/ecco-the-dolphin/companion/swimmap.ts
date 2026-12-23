// Ecco's own map uses the same picture, heading and meter snapshot as the Map and Status panels.
import type { PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import { drawArrow } from "../../shared/arrow.ts";
import { NO_MAP, picture } from "../../shared/eccomappanel.ts";
import { LOW, statusLines } from "../../shared/eccostatuspanel.ts";
import type { EccoStatus, EccoViews } from "../../shared/eccostatuspanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";

export function bearing(angle: number): string {
  return ["E", "SE", "S", "SW", "W", "NW", "N", "NE"][Math.round(angle / 45) % 8];
}

// The quarter mark belongs to Status. Only an empty meter triggers the game's drowning damage.
export function swimAdvice(s: EccoStatus) {
  if (s.air === 0) return { label: "No air", tip: "Without air you lose health. The surface refills air." };
  if (s.air < LOW) return { label: "Low air", tip: "The surface refills air. At zero air you lose health." };
  if (s.health < 1) return { label: "Air", tip: "Stay at the surface to regain health gradually." };
  return { label: "Air", tip: "The white box shows your screen. The arrow points the way you face." };
}

/** About three console pictures across. Leave room above and below even in a short panel. */
export function nearScale(width: number, height: number, square: number): number {
  return square * Math.min(width / 960, height / 512);
}

export const SWIM_STYLE = `
  .eccomap.swim { gap: calc(1.2 * var(--mm)); color: inherit; overflow: auto; line-height: 1.22; }
  .swim .heading, .swim .readout { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap: .25em; }
  .swim .heading strong { overflow-wrap:anywhere; }
  .swim .meters { display:flex; flex-wrap:wrap; gap:calc(2 * var(--mm)); }
  .swim .gauge { flex: 1 1 11em; min-width:0; }
  .swim .track { margin-top: .18em; height: calc(var(--mm) * 2.6); background:#0b0d12; border:2px solid #345879; }
  .swim .fill { height:100%; background:#5fb8ff; }
  .swim .health .fill { background:#f2d488; }
  .swim .chart { position:relative; flex: 1 0 calc(20 * var(--mm)); overflow:hidden; }
  .swim .chart canvas { position:absolute; inset:0; }
  .swim .actions { display:flex; gap:calc(1.2 * var(--mm)); flex-wrap:wrap; align-items:stretch; }
  .swim .actions button { flex:1 1 auto; min-height:calc(12 * var(--mm)); color:inherit; font:inherit; text-transform:inherit; padding:.15em .4em; background:#162843; border:2px solid #5180ac; }
  .swim .actions button[aria-pressed=true] { border-color:currentColor; }
  .swim .actions button:active { color:#89dcff; }
  .swim .low .readout { background:#962524; color:white; padding-inline:.25em; }
  .swim .low .fill { background:#ff6a5a; }
  .swim .advice { overflow-wrap:anywhere; }
  .swim .heading span { white-space:nowrap; }
`;

function build() {
  const box = document.createElement("div");
  box.className = "eccomap swim";
  const meter = (kind: string) =>
    `<div class="gauge ${kind}"><div class="readout"><span></span><span></span></div><div class="track"><div class="fill"></div></div></div>`;
  box.innerHTML = `<div class="heading"><strong></strong><span></span></div>
    <div class="meters">${meter("air")}${meter("health")}</div>
    <div class="chart"><canvas></canvas></div>
    <div class="actions"><button type="button" title="Follow Ecco">Ecco</button><button type="button" title="Whole level">Level</button><button type="button" aria-pressed="false">Tip</button></div>
    <div class="advice" hidden></div>`;
  const chart = box.querySelector<HTMLElement>(".chart")!;
  const canvas = chart.querySelector("canvas")!;
  const [follow, level, tip] = box.querySelectorAll("button");
  const advice = box.querySelector<HTMLElement>(".advice")!;
  const vp = new ArtMapCanvas(canvas);
  let whole = false;
  let latest: EccoViews, size: PanelSize;
  const paint = () => {
    const { map: v, status: s } = latest;
    if (!s || !v.on) return;
    const width = chart.clientWidth,
      height = chart.clientHeight;
    if (!width || !height) return;
    const sq = v.square;
    const scale = whole ? "fit" : Math.max(nearScale(width, height, sq), Math.min(width / v.width, height / v.height));
    follow.setAttribute("aria-pressed", String(!whole));
    level.setAttribute("aria-pressed", String(whole));
    vp.update({
      areaKey: `${s.level}:${v.width}x${v.height}`,
      picture: picture(box, v),
      viewW: width,
      viewH: height,
      baseScale: scale,
      // Give fingers time to browse while swimming. A change of mode starts at the new scale.
      holdMs: vp.state().defaultMode === scale ? 4500 : undefined,
      target: v.at ? { x: v.at.x / sq, y: v.at.y / sq } : null,
      overlay(o) {
        const { ctx, dpr } = o;
        if (v.screen) {
          const a = o.toCanvas(v.screen.x / sq, v.screen.y / sq);
          const b = o.toCanvas((v.screen.x + v.screen.width) / sq, (v.screen.y + v.screen.height) / sq);
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = Math.max(1, Math.round(dpr));
          ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        }
        if (v.at) {
          const pt = o.toCanvas(v.at.x / sq, v.at.y / sq);
          drawArrow(ctx, pt.x, pt.y, v.at.angle, Math.round((whole ? 3.6 : 5.5) * size.mm * dpr));
        }
      },
    });
  };
  follow.onclick = () => {
    whole = false;
    paint();
    vp.zoomTo("default");
  };
  level.onclick = () => {
    whole = true;
    paint();
    vp.zoomTo("default");
  };
  tip.onclick = () => {
    advice.hidden = !advice.hidden;
    tip.setAttribute("aria-pressed", String(!advice.hidden));
    paint();
  };
  function gauge(kind: string, label: string, part: number, text: string) {
    const row = box.querySelector<HTMLElement>("." + kind)!;
    const [name, amount] = row.querySelectorAll("span");
    name.textContent = label;
    amount.textContent = part > 0 && text === "0%" ? "<1%" : text;
    row.classList.toggle("low", part < LOW);
    row.querySelector<HTMLElement>(".fill")!.style.width = part * 100 + "%";
  }
  return {
    box,
    update(views: EccoViews, room: PanelSize) {
      latest = views;
      size = room;
      if (drewAlready(box, [views.map, views.status], room)) return;
      const s = views.status!;
      const lines = statusLines(s),
        hint = swimAdvice(s);
      box.querySelector("strong")!.textContent = lines.level;
      box.querySelector(".heading span")!.textContent = views.map.at ? "Facing " + bearing(views.map.at.angle) : "";
      gauge("air", hint.label, s.air, lines.air);
      gauge("health", "Health", s.health, lines.health);
      advice.textContent = hint.tip;
      paint();
    },
  };
}

const panels = new WeakMap<HTMLElement, ReturnType<typeof build>>();
export const swimMap: PagePanel<EccoViews> = {
  id: "map",
  title: "Map",
  draw(root, views, size) {
    if (!views.map.on || !views.status) {
      if (!root.querySelector(".eccomap .note")) {
        const box = document.createElement("div"),
          note = document.createElement("div");
        box.className = "eccomap";
        note.className = "note";
        note.textContent = NO_MAP;
        box.append(note);
        root.replaceChildren(box);
      }
      return;
    }
    let panel = panels.get(root);
    if (!panel || panel.box.parentElement !== root) {
      panel = build();
      panels.set(root, panel);
      root.replaceChildren(panel.box);
    }
    panel.update(views, size);
  },
};
