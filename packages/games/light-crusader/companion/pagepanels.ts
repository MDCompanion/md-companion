// Light Crusader's panels: Jump (when and where David lands, over an isometric 9x9
// floor-height diagram round him), Map (mappanel.ts) and Status
// (floor/room, life bar, gold, attack/defence, equipped gear, four element counts, active spell
// and carried items), and Compare (../compare.ts), which comes forward by itself at a choice.
//
// Drawn the same beside the game on the PC (page.ts via host.ts), on a second screen (panelpage.ts)
// and in the one-screen over layer (overlayer.ts, opened by F9 / L2+R2 / button). Pure DOM drawing,
// sized in `--mm`.

import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { comparePanel } from "../../shared/comparetable.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { LcCompare } from "../compare.ts";
import { openCompanion } from "../companion.ts";
import { GRID_COLS, HIGH_JUMP_REACH, NORMAL_JUMP_REACH, QUIET } from "../panels.ts";
import type { Guide, JumpView, LcViews, StatusView } from "../panels.ts";
import { el } from "../../shared/dom.ts";
import { penFor } from "../../sword-of-vermilion/companion/pages.ts";
import type { Pen } from "../../sword-of-vermilion/companion/pages.ts";
import { compareHelper } from "./helper.ts";
import { guideButton, mapPanel } from "./mappanel.ts";
import { drawElements, drawGoals } from "./pages.ts";
import { LC_PANEL_STYLE } from "./panelstyle.ts";

export const STYLE = `
  .lc { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.1); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 3.6); line-height: calc(var(--mm) * 4.6); color: #dfe4ec; font-variant-numeric: tabular-nums; box-sizing: border-box; }
  .lc > * { flex: none; }
  .lc .bars { display: grid; grid-template-columns: auto 1fr auto; gap: calc(var(--mm) * 0.8) calc(var(--mm) * 1.8); align-items: center; }
  .lc .bar { height: calc(var(--mm) * 3); background: #2a2f3c; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .lc .bar > div { height: 100%; background: #d84040; }
  .lc .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.9) calc(var(--mm) * 1.6); }
  .lc .stat { background: #1c212e; border: 1px solid #2b3244; border-radius: calc(var(--mm) * 1.1); padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.4); }
  .lc .stat .k { display: block; font-size: calc(var(--mm) * 2.7); line-height: calc(var(--mm) * 3.4); color: #9aa3b5; }
  .lc .stat .v { display: block; font-weight: 650; color: #f2d488; }
  .lc .grid2.jumps { row-gap: 0; }
  .lc .landhead { grid-column: 1 / -1; padding: 0 calc(var(--mm) * 1.4); font-size: calc(var(--mm) * 2.7); line-height: calc(var(--mm) * 3.4); color: #9aa3b5; }
  .lc .place { font-weight: 650; }
  .lc .stat .v.air { color: #5ce1e6; }
  .lc .stat .v.up { color: #5ad19a; }
  .lc .stat .v.drop { color: #f0b35a; }
  .lc .stat .v.pit { color: #ff6b5e; }
  .lc .elems { display: grid; grid-template-columns: repeat(4, 1fr); gap: calc(var(--mm) * 0.9); }
  .lc .elem { background: #1c212e; border: 1px solid #2b3244; border-radius: calc(var(--mm) * 1); padding: calc(var(--mm) * 0.5) calc(var(--mm) * 0.8); text-align: center; }
  .lc .elem .k { display: block; font-size: calc(var(--mm) * 2.6); line-height: calc(var(--mm) * 3.2); color: #9aa3b5; }
  .lc .elem .v { font-weight: 650; color: #dfe4ec; }
  .lc .label, .lc .note { color: #9aa3b5; }
  .lc .legend { font-size: calc(var(--mm) * 2.8); line-height: calc(var(--mm) * 3.6); color: #9aa3b5; }
  .lc .mapkey { color: #dfe4ec; }
  .lc .bar2 { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.5); }
  .lc .bar2 button { background: #263348; color: #f2d488; border: 1px solid #546886; border-radius: calc(var(--mm) * 1.1); font: inherit; min-height: calc(var(--mm) * 10); padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .lc .bar2 button:focus-visible { outline: 2px solid #5ce1e6; outline-offset: -3px; }
  .lc.page { overflow: hidden; }
  .lc.page canvas { flex: 1 1 0; min-height: 0; width: 100%; background: transparent; border-radius: 0; }
  .lc b { font-weight: 650; color: #f2d488; }
  .lc canvas { display: block; align-self: center; max-width: 100%; background: #0b0d12; border-radius: calc(var(--mm) * 1.2); }
  .lc .scale { background:#263348; color:#f2d488; border:1px solid #546886; border-radius:calc(var(--mm)*1.1); font:inherit; min-height:calc(var(--mm)*7); cursor:pointer; }
  .lc .scale:focus-visible { outline:2px solid #5ce1e6; outline-offset:-3px; }
  .lc.side { font-size:calc(var(--mm)*4); line-height:1.3; overflow:hidden; overflow-wrap:anywhere; gap:calc(var(--mm)*2); }
  .lc.side .bar { height:calc(var(--mm)*1.5); }
  .lc [hidden] { display: none !important; }
`;

/** A height in the blocks the rooms are built of (16 pixels each), to the half block. */
export function blocks(px: number): string {
  const n = Math.round(Math.abs(px) / 8) / 2;
  return n === 0.5 ? "half a block" : `${n} block${n === 1 ? "" : "s"}`;
}

/** Plain lines for the Jump Helper (also read by unit tests). */
export function jumpLines(j: JumpView): {
  /** Stands over both figures in the air, in place of their own names: the landing is worked out ahead and can be off. */
  heading: string;
  landing: string;
  floorName: string;
  floor: string;
  tone: "ground" | "level" | "up" | "drop" | "pit";
} {
  if (j.swimming) return { heading: "", landing: "In the water", floorName: "Jump reach", floor: "-", tone: "ground" };
  if (!j.airborne) {
    const reach = Math.floor((j.highJump ? HIGH_JUMP_REACH : NORMAL_JUMP_REACH) / 16);
    return { heading: "", landing: "On the ground", floorName: "Jump reach", floor: `${reach} blocks up`, tone: "ground" };
  }
  const landing = `In ${j.landingFrames} frame${j.landingFrames === 1 ? "" : "s"}`;
  const [floor, tone] = j.landingPit
    ? (["A pit", "pit"] as const)
    : j.landingDelta > 3
      ? ([`${blocks(j.landingDelta)} up`, "up"] as const)
      : j.landingDelta < -3
        ? ([`${blocks(j.landingDelta)} down`, "drop"] as const)
        : (["Same height", "level"] as const);
  return { heading: "Estimated landing", landing, floorName: "", floor, tone };
}

/** Plain lines for the Status card (also read by unit tests). */
export function statusLines(s: StatusView): {
  hp: string;
  place: string;
  stats: string;
  gear: string;
  magic: string;
  elements: string;
  items: string;
} {
  const held = s.items.map((it) => (it.count > 1 ? `${it.name} x${it.count}` : it.name)).join(", ");
  return {
    hp: `${s.hp} / ${s.hpMax}`,
    place: s.paused ? `${s.roomCode} (Paused)` : s.roomCode,
    stats: `${s.gold} GP · Atk ${s.attack} · Def ${s.defence}`,
    gear: `Gear: ${s.sword} · ${s.armour} · ${s.gloves}`,
    magic: s.spellMask === 0 ? `Magic: ${s.spellName}` : `Magic: ${s.spellName} (${s.spellCasts} ${s.spellCasts === 1 ? "cast" : "casts"})`,
    elements: s.elementNames.map((n, i) => `${n} ${s.elements[i]}`).join(" · "),
    items: `Items (${s.itemCount}): ${held || "none"}`,
  };
}

export const JUMP_LEGEND = "Gold: David · Blue: landing · Green: can jump up · Grey: level · Brown: drop · Red: pit · Dark: too high";

/** Draw the 9x9 local floor elevation map in Light Crusader's isometric orientation (Up = -x,-y). */
function drawJumpGrid(canvas: HTMLCanvasElement, j: JumpView, cssW: number, cssH: number, room?: number[]): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const w = Math.max(120, Math.floor(cssW));
  const h = Math.max(88, Math.floor(cssH));
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.fillStyle = "#0b0d12";
  ctx.fillRect(0, 0, w, h);

  // The whole room is drawn from wall to wall, not the whole of the grid it lies in.
  let [left, top, cols, rows] = [0, 0, j.gridSize, j.gridSize];
  if (room) {
    const cells = room.flatMap((v, i) => (v < 0xf0 ? [[i % GRID_COLS, Math.floor(i / GRID_COLS)]] : []));
    const xs = cells.map((c) => c[0]),
      ys = cells.map((c) => c[1]);
    [left, top] = [Math.max(0, Math.min(...xs) - 1), Math.max(0, Math.min(...ys) - 1)];
    [cols, rows] = [Math.min(GRID_COLS, Math.max(...xs) + 2) - left, Math.min(GRID_COLS, Math.max(...ys) + 2) - top];
  }
  const radius = (j.gridSize - 1) >> 1;
  const reach = j.highJump ? HIGH_JUMP_REACH : NORMAL_JUMP_REACH;
  // A grid turned 45 degrees spans as many diamonds each way as half its two sides together.
  const n = (cols + rows) / 2;
  const pad = 8;
  const tileW = Math.min((w - pad * 2) / n, ((h - pad * 2) / n) * 1.85);
  const halfW = tileW / 2;
  const halfH = halfW * 0.54;
  const cx0 = w / 2;
  const cy0 = h / 2;

  const project = (gx: number, gy: number) => {
    const dc = gx - left - cols / 2;
    const dr = gy - top - rows / 2;
    return {
      x: cx0 + (dc - dr) * halfW,
      y: cy0 + (dc + dr) * halfH,
    };
  };

  for (let row = top; row < top + rows; row++) {
    for (let col = left; col < left + cols; col++) {
      const floor = room ? room[row * GRID_COLS + col] : j.grid[row * cols + col];
      const p = project(col + 0.5, row + 0.5);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - halfH);
      ctx.lineTo(p.x + halfW, p.y);
      ctx.lineTo(p.x, p.y + halfH);
      ctx.lineTo(p.x - halfW, p.y);
      ctx.closePath();

      if (floor === 0) {
        ctx.fillStyle = "#7a1e2b"; // pit / void
      } else if (floor >= 0xf0) {
        ctx.fillStyle = "#141822"; // solid wall
      } else if (floor === j.floorUnder) {
        ctx.fillStyle = "#333d52"; // same level as David's floor
      } else if (floor > j.floorUnder) {
        ctx.fillStyle = floor - j.floorUnder <= reach ? "#287353" : "#1d2230"; // reachable up vs too high
      } else {
        ctx.fillStyle = "#6e5128"; // lower drop
      }
      ctx.fill();
      ctx.strokeStyle = "#0b0d12";
      ctx.lineWidth = room ? 0.35 : 1;
      ctx.stroke();
    }
  }

  // David's position on the floor + airborne marker
  const hero = room ? project(j.x / 16, j.y / 16) : project(radius + j.heroSubX, radius + j.heroSubY);
  const dotR = Math.max(3, Math.min(6, halfH * 0.55));

  if (j.airborne) {
    const lx = Math.max(0.2, Math.min(j.gridSize - 0.2, j.landRelX));
    const ly = Math.max(0.2, Math.min(j.gridSize - 0.2, j.landRelY));
    const land = room ? project(j.landingX / 16, j.landingY / 16) : project(lx, ly);

    // Trajectory line from shadow to landing point
    ctx.beginPath();
    ctx.setLineDash([3, 3]);
    ctx.moveTo(hero.x, hero.y);
    ctx.lineTo(land.x, land.y);
    ctx.strokeStyle = j.landingPit ? "#ff6b5e" : "#5ce1e6";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);

    // Landing target ring
    ctx.beginPath();
    ctx.arc(land.x, land.y, dotR * 1.4, 0, Math.PI * 2);
    ctx.strokeStyle = j.landingPit ? "#ff6b5e" : "#5ce1e6";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Ground shadow directly beneath David
    ctx.beginPath();
    ctx.ellipse(hero.x, hero.y, dotR * 0.9, dotR * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
    ctx.fill();
  }

  // David marker (lifted slightly while airborne)
  const lift = j.airborne && !room ? Math.min(18, j.heightAbove * 0.22) : 0;
  ctx.beginPath();
  ctx.arc(hero.x, hero.y - lift, dotR, 0, Math.PI * 2);
  ctx.fillStyle = "#f2d488";
  ctx.fill();
  ctx.strokeStyle = "#0b0d12";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();
}

function statTile(cls: string, label: string): HTMLElement {
  const box = el("div", `stat ${cls}`);
  box.append(el("span", "k", label), el("span", "v", "—"));
  return box;
}

const jumpPanel: PagePanel<LcViews> = {
  id: "jump",
  title: "Jump",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".lc.jump");
    if (!box) {
      box = el("div", "lc jump");
      const grid = el("div", "grid2 jumps");
      grid.append(el("div", "landhead"), statTile("s-land", "Landing"), statTile("s-lfloor", "Jump reach"));
      box.append(
        el("div", "off note", "Jump help starts when David enters the castle."),
        grid,
        el("button", "scale", "Show whole room"),
        el("canvas"),
        el("div", "legend", JUMP_LEGEND),
      );
      root.replaceChildren(box);
    }
    const toggle = box.querySelector("button")!;
    const whole = toggle.dataset.room === "yes";
    if (drewAlready(box, [views.jump, whole, whole ? views.map : null], size)) return;
    toggle.hidden = !views.jump || !views.map;
    toggle.textContent = whole ? "Show nearby tiles" : "Show whole room";
    toggle.onclick = () => {
      toggle.dataset.room = whole ? "no" : "yes";
      jumpPanel.draw(root, views, size);
    };
    const part = (s: string) => box!.querySelector<HTMLElement>(s)!;
    const j = views.jump;
    part(".off").hidden = !!j;
    for (const k of [".grid2", "canvas", ".legend"]) part(k).hidden = !j;
    if (!j) return;

    const lines = jumpLines(j);
    // The heading takes the line of the two names, so the diagram keeps its size through a jump.
    part(".landhead").textContent = lines.heading;
    part(".landhead").hidden = !lines.heading;
    part(".s-land .k").hidden = part(".s-lfloor .k").hidden = !!lines.heading;
    const lVal = part(".s-land .v");
    lVal.textContent = lines.landing;
    lVal.className = j.airborne ? (j.landingPit ? "v pit" : "v air") : "v";

    const lfVal = part(".s-lfloor .v");
    lfVal.textContent = lines.floor;
    part(".s-lfloor .k").textContent = lines.floorName;
    lfVal.className = lines.tone === "pit" ? "v pit" : lines.tone === "up" ? "v up" : lines.tone === "drop" ? "v drop" : "v";

    const canvas = box.querySelector("canvas")!;
    const availW = Math.max(140, Math.min(size.width, box.clientWidth || size.width) - 4);
    // The room left once the figures, the button and the key are laid out (the game's letters are
    // larger than the Standard look's); without a layout to measure, the Standard look's allowance.
    const others = [".grid2", "button", ".legend"].reduce((sum, s) => sum + (part(s).offsetHeight || 0), 0);
    const room = others && box.clientHeight ? box.clientHeight - others - 3 * 1.1 * size.mm - 2 : size.height - 35 * size.mm;
    const availH = Math.max(96, Math.min(availW * 0.56, room));
    drawJumpGrid(canvas, j, availW, availH, whole ? views.map : undefined);
  },
};

const statusPanel: PagePanel<LcViews> = {
  id: "status",
  title: "Status",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".lc.status");
    if (!box) {
      box = el("div", "lc status");
      const bars = el("div", "bars");
      const hp = el("div", "bar hp");
      hp.append(el("div"));
      bars.append(el("span", "label", "Life"), hp, el("span", "hpn"));
      const elems = el("div", "elems");
      for (let i = 0; i < 4; i++) {
        const tile = el("div", `elem e${i}`);
        tile.append(el("span", "k"), el("span", "v"));
        elems.append(tile);
      }
      box.append(
        el("div", "off note", "Status appears when David enters the castle."),
        el("div", "place"),
        el("b", "goal"),
        bars,
        el("div", "stats"),
        el("div", "gear"),
        el("div", "magic"),
        elems,
        el("div", "items"),
      );
      root.replaceChildren(box);
    }
    if (drewAlready(box, [views.status, views.goal], size)) return;
    const part = (s: string) => box!.querySelector<HTMLElement>(s)!;
    const s = views.status;
    part(".off").hidden = !!s;
    part(".goal").hidden = !views.goal;
    part(".goal").textContent = views.goal ?? "";
    for (const k of [".place", ".bars", ".stats", ".gear", ".magic", ".elems", ".items"]) part(k).hidden = !s;
    if (!s) return;

    const lines = statusLines(s);
    part(".place").textContent = lines.place;
    part(".hpn").textContent = lines.hp;
    (part(".hp").firstElementChild as HTMLElement).style.width = `${s.hpMax ? Math.round((100 * s.hp) / s.hpMax) : 0}%`;
    part(".stats").textContent = lines.stats;
    part(".gear").textContent = lines.gear;
    part(".magic").textContent = lines.magic;
    for (let i = 0; i < 4; i++) {
      part(`.e${i} .k`).textContent = s.elementNames[i];
      part(`.e${i} .v`).textContent = String(s.elements[i]);
    }
    part(".items").textContent = lines.items;
  },
};

/** A page drawn on a canvas over its row of buttons. */
function drawnPage(o: {
  id: string;
  title: string;
  buttons(): ReturnType<typeof guideButton>[];
  of(views: LcViews): unknown;
  /** False when something found no room: it is tried again with less (0, 1, 2), then in smaller letters. */
  paint(pen: Pen, views: LcViews, guide: Guide, less: number): boolean;
}): PagePanel<LcViews> {
  return {
    id: o.id,
    title: o.title,
    draw(root, views, size, tools) {
      let box = root.querySelector<HTMLElement>(`.lc.${o.id}`);
      if (!box) {
        box = el("div", `lc page ${o.id}`);
        const row = el("div", "bar2");
        row.append(...o.buttons());
        box.append(el("canvas"), row);
        root.replaceChildren(box);
      }
      const guide = views.guide ?? QUIET;
      const row = box.querySelector(".bar2")!;
      for (const b of Array.from(row.children)) (b as ReturnType<typeof guideButton>).set(guide, tools?.act.bind(tools));
      const shown = o.of(views);
      if (drewAlready(box, [shown, guide], size)) return;
      const pen = penFor(box, box.querySelector("canvas")!, size);
      if (!pen) return;
      if (!shown) {
        pen.para("Start a game.");
        return;
      }
      if ([0, 1, 2].some((less) => o.paint(pen, views, guide, less))) return;
      for (let p = pen.smaller(); p && !o.paint(p, views, guide, 2); ) p = p.smaller();
    },
  };
}
const goalsPanel = drawnPage({
  id: "goals",
  title: "Goals",
  buttons: () => [guideButton("how", "Show how", "Hide how"), guideButton("answer", "Show answer", "Hide answer")],
  of: (v) => v.story,
  paint: (pen, v, guide, less) => drawGoals(pen, v.story!, guide, less),
});
const elementsPanel = drawnPage({
  id: "elements",
  title: "Elements",
  buttons: () => [guideButton("spells", "Show mixes not tried", "Hide mixes not tried")],
  of: (v) => v.magic,
  paint: (pen, v, guide) => drawElements(pen, v.magic!, guide),
});

const dashboard: PagePanel<LcViews> = {
  id: "dashboard",
  title: "Dashboard",
  draw(root, { status: s, jump: j, goal }, size) {
    if (!j || !s) {
      root.replaceChildren();
      return;
    }
    let box = root.querySelector<HTMLElement>(".lc.side");
    if (!box) {
      box = el("div", "lc side");
      root.replaceChildren(box);
    }
    if (drewAlready(box, [s, j, goal], size)) return;
    const bar = el("div", "bar"),
      fill = el("div");
    fill.style.width = (s.hpMax ? (100 * s.hp) / s.hpMax : 0) + "%";
    bar.append(fill);
    const canvas = el("canvas");
    drawJumpGrid(canvas, j, size.width, size.width * 0.6);
    box.replaceChildren(
      el("b", "", s.roomCode),
      el("div", "", statusLines(s).hp + " life"),
      bar,
      canvas,
      el("div", "", s.gold + " GP"),
      el("div", "", statusLines(s).magic),
    );
    if (goal) box.append(el("div", "note", goal));
  },
};

const TABS: Record<LcCompare["kind"], string> = {
  buy: "Shop",
  near: "Shop",
  shelf: "Shop",
  sell: "Sell",
  equip: "Equip",
  bag: "Item",
  magic: "Magic",
  found: "Found",
  life: "Life",
};
/** What a tap asks: gear or life just gained is put away. */
export const tapOf = (view: LcCompare): unknown => (view.kind === "found" || view.kind === "life" ? { gain: "away" } : null);
const compare = LC_PANEL_STYLE.wrap<LcViews>(comparePanel<LcCompare>({ tab: (view) => TABS[view.kind], tap: tapOf, band: "band" }));

export const pagePanels: PagePanels<LcViews> = {
  oneScreenTabs: {},
  // In a shop, with a trader, on the menu's pages and at gear or life gained: the comparison comes forward.
  temporary: (views) => (views.compare ? compare : null),
  // On one screen: a small box beside the choice.
  beside: compareHelper,
  margin: LC_PANEL_STYLE.wrap(dashboard),
  open: openCompanion,
  style: STYLE + LC_PANEL_STYLE.css,
  panels: [jumpPanel, mapPanel, statusPanel, goalsPanel, elementsPanel].map((p) => LC_PANEL_STYLE.wrap(p)),
  first: "map",
  displaySettings: [LC_PANEL_STYLE.display],
  dress: (p) => LC_PANEL_STYLE.wrap(p),
};
