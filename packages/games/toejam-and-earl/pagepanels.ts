// ToeJam & Earl: Map, Presents and Status panels.
// Uses shared map zoom/drag and Track; works on the second screen and over the game.

import type { PagePanel, PagePanels, PanelSize } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { attachZoom, type MapZoom, type ZoomPlan } from "../shared/mapzoom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { snapToParty } from "../shared/snaptoparty.ts";
import { CELL_GROUND, CELL_VOID, CELL_WATER, MAP_COLS, MAP_ROWS, levelName } from "./level.ts";
import { observer, type MapView } from "./panels.ts";
import type { PlayerPresents, PlayerStatus, PresentEntry, StatusView } from "./status.ts";
import { look } from "./companion/panelstyle.ts";

const GAME_ID = "toejam-and-earl";

// Each 128 x 64 world cell is drawn 2 units wide by 1 unit tall (38 x 26), matching the game's
// own 304 x 208 map proportions while keeping zoom and drag 1:1 in both axes.
const GRID_W = MAP_COLS * 2;
const GRID_H = MAP_ROWS;

const style = `
.tje{height:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:calc(var(--mm)*1.6);font:calc(var(--mm)*3.8)/1.25 system-ui,sans-serif;color:#ece7ff}
.tje-bar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:calc(var(--mm)*1.5);flex-wrap:wrap}
.tje-title{font-weight:700;font-size:calc(var(--mm)*4.4);white-space:nowrap}
.tje-controls{display:flex;align-items:center;gap:calc(var(--mm)*1.2);flex-wrap:wrap}
.tje button{font:inherit;color:#fff;background:#261d46;border:1px solid #6b58b8;border-radius:calc(var(--mm)*1.2);min-height:calc(var(--mm)*12);min-width:calc(var(--mm)*12);padding:0 calc(var(--mm)*2.4);cursor:pointer}
.tje .snap-party{min-height:calc(var(--mm)*12);padding:0 calc(var(--mm)*1.6)}
.tje canvas{flex:1 1 auto;min-height:calc(var(--mm)*24);height:0;width:100%;display:block;touch-action:none;background:#120f22;border-radius:calc(var(--mm)*1.2)}
.tje-wait{padding:calc(var(--mm)*4);color:#c5bce8}
.tje-sub,.tje-note{font-size:calc(var(--mm)*3.4);color:#c5bce8}
.tje-sub{white-space:nowrap}
.tje-scroll{flex:1 1 auto;min-height:0;overflow:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(calc(var(--mm)*56),1fr));align-content:start;gap:calc(var(--mm)*2)}
.tje-card{background:#191430;border:1px solid #3c3168;border-radius:calc(var(--mm)*1.4);padding:calc(var(--mm)*2);display:flex;flex-direction:column;gap:calc(var(--mm)*1.4);min-width:0}
.tje-card-head{display:flex;align-items:center;justify-content:space-between;gap:calc(var(--mm)*1.5);flex-wrap:wrap}
.tje-who{display:flex;align-items:center;gap:calc(var(--mm)*1.4);font-weight:700;font-size:calc(var(--mm)*4.2)}
.tje-dot{width:calc(var(--mm)*2.8);height:calc(var(--mm)*2.8);border-radius:50%;flex:none}
.tje-dot.p1{background:#ff4d4d;box-shadow:0 0 0 1px #fff}
.tje-dot.p2{background:#ffc83d;box-shadow:0 0 0 1px #1b1407}
.tje-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(var(--mm)*52),1fr));gap:calc(var(--mm)*1.1) calc(var(--mm)*2)}
.tje-item{display:flex;align-items:center;justify-content:space-between;gap:calc(var(--mm)*1.5);padding:calc(var(--mm)*1) calc(var(--mm)*1.6);background:#221c40;border-left:calc(var(--mm)*0.7) solid #6b58b8;border-radius:calc(var(--mm)*0.9);min-width:0}
.tje-item.unk{border-left-color:#ffc83d;background:#261f3a}
.tje-item-name{display:flex;align-items:baseline;gap:calc(var(--mm)*1.4);min-width:0;flex-wrap:wrap}
.tje-tag{font-size:calc(var(--mm)*3.1);color:#d7c6ff;background:#342a5e;border-radius:calc(var(--mm)*0.8);padding:calc(var(--mm)*0.2) calc(var(--mm)*1.2);white-space:nowrap}
.tje-item.unk .tje-tag{color:#ffe28a;background:#45351b}
.tje-count{font-weight:700;font-size:calc(var(--mm)*4.2);font-variant-numeric:tabular-nums;color:#fff;white-space:nowrap}
.tje-ship{flex:none;background:#191430;border:1px solid #3c3168;border-radius:calc(var(--mm)*1.4);padding:calc(var(--mm)*1.6) calc(var(--mm)*2);display:flex;flex-direction:column;gap:calc(var(--mm)*1.2)}
.tje-chips{display:flex;flex-wrap:wrap;gap:calc(var(--mm)*1)}
.tje-chip{box-sizing:border-box;min-width:calc(var(--mm)*9);height:calc(var(--mm)*8);padding:0 calc(var(--mm)*1);display:flex;align-items:center;justify-content:center;border:2px solid #51428a;border-radius:calc(var(--mm)*0.8);font-variant-numeric:tabular-nums;color:#fff}
.tje-chip.found{background:#45b36b;border-color:#7ce09c}
.tje-chip.here{border-color:#ffc83d;color:#ffe28a}
.tje-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(calc(var(--mm)*24),1fr));gap:calc(var(--mm)*1.2)}
.tje-stat{background:#221c40;border-radius:calc(var(--mm)*1);padding:calc(var(--mm)*1) calc(var(--mm)*1.6);display:flex;flex-direction:column;gap:calc(var(--mm)*0.3);min-width:0}
.tje-stat.wide{grid-column:1/-1}
.tje-stat-k{font-size:calc(var(--mm)*3.1);color:#c5bce8}
.tje-stat-v{font-size:calc(var(--mm)*4.4);font-weight:700;font-variant-numeric:tabular-nums;color:#fff;display:flex;align-items:baseline;justify-content:space-between;gap:calc(var(--mm)*1);flex-wrap:wrap}
.tje-bar-track{height:calc(var(--mm)*2.4);background:#120f22;border-radius:calc(var(--mm)*0.9);overflow:hidden}
.tje-bar-fill{height:100%;background:#45b36b;border-radius:calc(var(--mm)*0.9)}
.tje-bar-fill.low{background:#ff5c5c}
.tje-badge{font-size:calc(var(--mm)*3.2);font-weight:700;color:#111;background:#7ce09c;border-radius:calc(var(--mm)*0.9);padding:calc(var(--mm)*0.3) calc(var(--mm)*1.4);white-space:nowrap}
.tje-active{font-size:calc(var(--mm)*3.4);color:#ffe28a}
`;

const COLOUR_FOG = "#120f22";
const COLOUR_VOID = "#1d213b";
const COLOUR_GROUND = "#45b36b";
const COLOUR_GROUND_EDGE = "#2b7a46";
const COLOUR_WATER = "#2b7cd3";

function fitPlan(width: number, height: number): ZoomPlan {
  const cell = Math.max(2, Math.floor(Math.min(width / GRID_W, height / GRID_H)));
  return { cell, centre: { x: GRID_W / 2, y: GRID_H / 2 }, zoomed: false };
}

function targetOf(v: MapView): { x: number; y: number } {
  if (v.p1 && v.p1.level === v.level) return { x: v.p1.x * 2, y: v.p1.y };
  if (v.p2 && v.p2.level === v.level) return { x: v.p2.x * 2, y: v.p2.y };
  return { x: GRID_W / 2, y: GRID_H / 2 };
}

function clampCentre(centre: { x: number; y: number }, cell: number, width: number, height: number): { x: number; y: number } {
  const halfW = width / (2 * cell);
  const halfH = height / (2 * cell);
  const x = halfW >= GRID_W / 2 ? GRID_W / 2 : Math.max(halfW, Math.min(GRID_W - halfW, centre.x));
  const y = halfH >= GRID_H / 2 ? GRID_H / 2 : Math.max(halfH, Math.min(GRID_H - halfH, centre.y));
  return { x, y };
}

function drawMarker(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke: string, label: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.28);
  ctx.strokeStyle = stroke;
  ctx.stroke();
  if (label) {
    ctx.fillStyle = stroke;
    ctx.font = `700 ${Math.max(9, Math.round(r * 1.25))}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y + 0.5);
  }
}

function paint(canvas: HTMLCanvasElement, v: MapView, plan: ZoomPlan, dpr: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.fillStyle = COLOUR_FOG;
  ctx.fillRect(0, 0, width, height);

  const cell = plan.cell;
  const ox = Math.round(width / 2 - plan.centre.x * cell);
  const oy = Math.round(height / 2 - plan.centre.y * cell);

  // Subtle outline of the 19 x 26 level bounds.
  ctx.strokeStyle = "#2d2654";
  ctx.lineWidth = Math.max(1, dpr);
  ctx.strokeRect(ox - 0.5, oy - 0.5, GRID_W * cell + 1, GRID_H * cell + 1);

  const cw = cell * 2;
  const ch = cell;
  const inset = cell >= 8 ? 1 : 0;

  for (let r = 0, i = 0; r < v.rows; r++) {
    const py = oy + r * ch;
    if (py + ch < 0 || py > height) {
      i += v.columns;
      continue;
    }
    for (let c = 0; c < v.columns; c++, i++) {
      const k = v.cells.charCodeAt(i) - 48;
      if (k <= 0) continue;
      const px = ox + c * cw;
      if (px + cw < 0 || px > width) continue;
      if (k === CELL_VOID) {
        ctx.fillStyle = COLOUR_VOID;
        ctx.fillRect(px, py, cw, ch);
      } else if (k === CELL_WATER) {
        ctx.fillStyle = COLOUR_WATER;
        ctx.fillRect(px, py, cw, ch);
      } else if (k === CELL_GROUND) {
        ctx.fillStyle = COLOUR_GROUND_EDGE;
        ctx.fillRect(px, py, cw, ch);
        ctx.fillStyle = COLOUR_GROUND;
        ctx.fillRect(px + inset, py + inset, Math.max(1, cw - inset * 2), Math.max(1, ch - inset * 2));
      }
    }
  }

  const twoPlayers = Boolean(v.p1 && v.p2);
  const r = Math.max(5 * dpr, Math.min(11 * dpr, cell * 0.55));
  if (v.p2 && v.p2.level === v.level) {
    drawMarker(ctx, ox + v.p2.x * cw, oy + v.p2.y * ch, r, "#ffc83d", "#1b1407", twoPlayers ? "2" : "");
  }
  if (v.p1 && v.p1.level === v.level) {
    drawMarker(ctx, ox + v.p1.x * cw, oy + v.p1.y * ch, r, "#ff4d4d", "#ffffff", twoPlayers ? "1" : "");
  }
}

function build(root: HTMLElement) {
  const box = el("div", "tje tje-map");
  const bar = el("div", "tje-bar");
  const title = el("span", "tje-title");
  const controls = el("div", "tje-controls");
  const canvas = el("canvas");
  canvas.dataset.ownDrag = "1";
  bar.append(title, controls);
  box.append(bar, canvas);
  root.replaceChildren(box);

  let v: MapView | null = null;
  let zoom: MapZoom | null = null;
  let lastLevel: number | null = null;

  const snap = snapToParty(GAME_ID, () => {
    if (snap.on() && zoom) zoom = { cell: zoom.cell, centre: null };
    render();
  });

  function makePlan(z: MapZoom | null): ZoomPlan {
    const fit = fitPlan(canvas.width, canvas.height);
    if (!z || z.cell <= fit.cell) return fit;
    const raw = z.centre ?? (v ? targetOf(v) : fit.centre);
    return { cell: z.cell, centre: clampCentre(raw, z.cell, canvas.width, canvas.height), zoomed: true };
  }

  function render(): void {
    if (!v || v.level === null) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const w = Math.max(1, Math.round((canvas.clientWidth || 320) * dpr));
    const h = Math.max(1, Math.round((canvas.clientHeight || 220) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    paint(canvas, v, makePlan(zoom), dpr);
  }

  const step = attachZoom(canvas, {
    plan: () => (v && v.level !== null ? makePlan : null),
    get: () => zoom,
    set: (next) => {
      zoom = next;
    },
    render,
    ratio: () => globalThis.devicePixelRatio || 1,
    snap: () => snap.on(),
  });

  function addButton(label: string, onClick: () => void): void {
    const b = el("button", "", label);
    b.onclick = onClick;
    controls.append(b);
  }

  addButton("-", () => step(false));
  addButton("+", () => step(true));
  addButton("Fit", () => {
    zoom = null;
    render();
  });
  controls.append(snap.el);

  return {
    box,
    update(next: MapView, _size: PanelSize) {
      v = next;
      if (next.level !== lastLevel) {
        lastLevel = next.level;
        zoom = null;
      }
      const p2Note = next.p2 && next.p2.level !== next.level ? ` - Earl on ${next.p2.level}` : "";
      title.textContent = `${levelName(next.level ?? 1)}${p2Note}`;
      render();
    },
  };
}

const instances = new WeakMap<HTMLElement, ReturnType<typeof build>>();

const mapPanel: PagePanel<MapView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size) {
    if (v.level === null) {
      const wait =
        root.querySelector<HTMLElement>(".tje-map-wait") ?? el("div", "tje tje-wait tje-map-wait", "Start a game to see the level map.");
      if (!wait.isConnected) root.replaceChildren(wait);
      return;
    }
    const existing = root.querySelector<HTMLElement>(".tje-map");
    let inst = existing ? instances.get(existing) : undefined;
    if (!inst) {
      inst = build(root);
      instances.set(inst.box, inst);
    } else if (drewAlready(inst.box, [v.level, v.cells, v.p1, v.p2], size)) {
      return;
    }
    inst.update(v, size);
  },
};

const NAMES = ["ToeJam", "Earl"] as const;

function drawPresentRow(item: PresentEntry): HTMLElement {
  const row = el("div", item.known ? "tje-item" : "tje-item unk");
  const left = el("div", "tje-item-name");
  left.append(el("span", "", item.name));
  if (!item.known) {
    left.append(el("span", "tje-tag", item.mystery ? "Mystery" : `Wrap ${item.wrap}`));
  }
  row.append(left, el("span", "tje-count", `x${item.count}`));
  return row;
}

function drawPlayerPresentsCard(pl: PlayerPresents): HTMLElement {
  const card = el("div", "tje-card");
  const head = el("div", "tje-card-head");
  const who = el("div", "tje-who");
  who.append(el("span", `tje-dot p${pl.player}`), el("span", "", NAMES[pl.player - 1]));
  head.append(who, el("span", "tje-sub", `${pl.slotsUsed} / ${pl.slotsMax} held`));
  card.append(head);

  const list = el("div", "tje-list");
  if (pl.items.length === 0) {
    list.append(el("div", "tje-note", "No presents held."));
  } else {
    for (const item of pl.items) list.append(drawPresentRow(item));
  }
  card.append(list);
  return card;
}

const presentsPanel: PagePanel<MapView> = {
  id: "presents",
  title: "Presents",
  draw(root, v, size) {
    let box = root.querySelector<HTMLElement>(".tje-presents");
    if (!box) {
      box = el("div", "tje tje-presents");
      root.replaceChildren(box);
    }
    const p = v.presents;
    if (drewAlready(box, [p], size)) return;
    if (!p) {
      box.replaceChildren(el("div", "tje-wait", "Start a game to see your presents."));
      return;
    }

    const bar = el("div", "tje-bar");
    bar.append(el("span", "tje-title", "Presents"), el("span", "tje-sub", `${p.knownKinds} / ${p.totalKinds} kinds known`));
    const body = el("div", "tje-scroll");
    for (const pl of p.players) body.append(drawPlayerPresentsCard(pl));
    box.replaceChildren(bar, body);
  },
};

function drawStatTile(label: string, value: string, note?: string, wide = false): HTMLElement {
  const tile = el("div", wide ? "tje-stat wide" : "tje-stat");
  tile.append(el("span", "tje-stat-k", label));
  const v = el("div", "tje-stat-v");
  v.append(el("span", "", value));
  if (note) v.append(el("span", "tje-sub", note));
  tile.append(v);
  return tile;
}

function drawPlayerStatusCard(pl: PlayerStatus): HTMLElement {
  const card = el("div", "tje-card");
  const head = el("div", "tje-card-head");
  const who = el("div", "tje-who");
  who.append(el("span", `tje-dot p${pl.player}`), el("span", "", NAMES[pl.player - 1]));
  const right = el("div", "tje-controls");
  right.append(el("span", "tje-sub", levelName(pl.level)));
  if (pl.pieceOnLevel) right.append(el("span", "tje-badge", "Piece here"));
  head.append(who, right);
  card.append(head);

  const stats = el("div", "tje-stats");
  const hpTile = drawStatTile("Health", `${pl.health} / ${pl.maxHealth}`, undefined, true);
  const track = el("div", "tje-bar-track");
  const pct = pl.maxHealth > 0 ? Math.min(100, Math.max(0, Math.round((pl.health * 100) / pl.maxHealth))) : 0;
  const fill = el("div", pct <= 25 ? "tje-bar-fill low" : "tje-bar-fill");
  fill.style.width = `${pct}%`;
  track.append(fill);
  hpTile.append(track);
  stats.append(hpTile);

  stats.append(
    drawStatTile("Lives", String(pl.lives)),
    drawStatTile("Bucks", String(pl.bucks)),
    drawStatTile(`Rank ${pl.rank}`, pl.rankName),
    drawStatTile("Points", String(pl.points), pl.nextRankPoints !== null ? `next ${pl.nextRankPoints}` : "top rank"),
  );
  card.append(stats);

  if (pl.activePresent) {
    card.append(el("div", "tje-active", `Using: ${pl.activePresent}`));
  }
  return card;
}

/** What is left to win, in a line: where the nearest missing piece is from where the players stand. */
export function goalLine(s: StatusView): string {
  const left = s.shipTotal - s.shipFound;
  if (left <= 0) return "Every piece found: the ship is whole.";
  const here = s.players.filter((p) => s.pieceLevels.includes(p.level));
  if (here.length)
    return `A piece is on ${here.length > 1 && here[0].level !== here[1].level ? "both your levels" : levelName(here[0].level)}.`;
  const from = Math.min(...s.players.map((p) => p.level).filter((l) => l > 0), 99);
  const next = s.pieceLevels.find((l) => l > from) ?? s.pieceLevels[s.pieceLevels.length - 1];
  return `${left} to find. Next one up: ${levelName(next)}.`;
}

const statusPanel: PagePanel<MapView> = {
  id: "status",
  title: "Status",
  draw(root, v, size) {
    let box = root.querySelector<HTMLElement>(".tje-status");
    if (!box) {
      box = el("div", "tje tje-status");
      root.replaceChildren(box);
    }
    const s = v.status;
    if (drewAlready(box, [s], size)) return;
    if (!s) {
      box.replaceChildren(el("div", "tje-wait", "Start a game to see player status."));
      return;
    }

    // The ship's pieces and the goal: found pieces first, then the level holding each missing one.
    const ship = el("div", "tje-ship");
    const head = el("div", "tje-bar");
    head.append(el("span", "tje-title", `Ship pieces ${s.shipFound} / ${s.shipTotal}`));
    const chips = el("div", "tje-chips");
    for (let i = 0; i < s.shipFound; i++) chips.append(el("span", "tje-chip found", ""));
    const levels = new Set(s.players.map((p) => p.level));
    for (const lvl of s.pieceLevels) chips.append(el("span", levels.has(lvl) ? "tje-chip here" : "tje-chip", String(lvl)));
    ship.append(head, chips, el("div", "tje-note", goalLine(s)));

    const body = el("div", "tje-scroll");
    for (const pl of s.players) body.append(drawPlayerStatusCard(pl));
    box.replaceChildren(ship, body);
  },
};

export const pagePanels: PagePanels<MapView> = {
  oneScreenTabs: { inset: 104 },
  style: style + look.css,
  observe: (c) => observer(c.store, c.now),
  panels: [mapPanel, presentsPanel, statusPanel].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
