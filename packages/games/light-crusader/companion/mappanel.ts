// The Map panel: the floor David is on, the way the game's own menu map lies (x to the lower right,
// y to the lower left), with the rooms he has seen, the ways through their walls and his place.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { MAP_SIZE } from "../floormap.ts";
import type { FloorMapView, ThingKind } from "../floormap.ts";
import { QUIET, roomLabel } from "../panels.ts";
import type { Guide, LcViews } from "../panels.ts";

const ROOM = "#333d52",
  HERE = "#4f6288",
  WALL = "#e8c860",
  AHEAD = "#5ce1e6",
  DAVID = "#ffffff",
  GOAL = "#8be9a0",
  SHUT = "#ff6b5e";

/** Each mark's colour, its shape and its name in the key. */
const THINGS: Record<ThingKind, { colour: string; key: string }> = {
  chest: { colour: "#ffd200", key: "Gold: chest" },
  opened: { colour: "#ffd200", key: "Empty: opened" },
  key: { colour: "#ffffff", key: "White box: key" },
  switch: { colour: "#ff9f4a", key: "Orange: switch" },
  lock: { colour: SHUT, key: "Red: shut" },
  save: { colour: "#c9b3ff", key: "S: save" },
  fountain: { colour: "#ff9ad5", key: "+: heals" },
};

/** A button for something a tap opens or puts away, kept in the companion's record. */
export function guideButton(key: keyof Guide, show: string, hide: string) {
  const button = el("button");
  button.type = "button";
  return Object.assign(button, {
    set(g: Guide, act?: (a: unknown) => void) {
      button.textContent = g[key] ? hide : show;
      button.setAttribute("aria-pressed", String(g[key]));
      button.onclick = () => act?.({ guide: { [key]: !g[key] } });
    },
  });
}

/** The key under the map, only for what is on it. */
export function mapKey(map: FloorMapView): string {
  const cell = (x: number, y: number) => (x < 0 || y < 0 ? 0 : map.cells[y * MAP_SIZE + x]);
  const ahead = map.ways.some((w, i) => {
    const x = i % MAP_SIZE,
      y = (i / MAP_SIZE) | 0;
    return (w & 1 && !(cell(x, y) && cell(x - 1, y))) || (w & 2 && !(cell(x, y) && cell(x, y - 1)));
  });
  return [
    map.here ? "White: David" : "This room is not on the game's map",
    ...(ahead ? ["Blue: a way not taken yet"] : []),
    ...(map.marks.some((m) => m.kind !== "teleporter") ? ["Arrow: stairs"] : []),
    ...(map.marks.some((m) => m.kind === "teleporter") ? ["Ring: teleporter"] : []),
    ...(map.path?.length ? ["Green: to your goal"] : []),
    ...Object.entries(THINGS).flatMap(([kind, t]) => (map.things?.some((m) => m.kind === kind) ? [t.key] : [])),
  ].join(" · ");
}

function drawFloor(canvas: HTMLCanvasElement, map: FloorMapView, w: number, h: number): void {
  const dpr = globalThis.devicePixelRatio || 1;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  ctx.fillStyle = "#0b0d12";
  ctx.fillRect(0, 0, w, h);

  // As large as all there is to show allows: the rooms seen, their openings and the way to the goal.
  const shown = map.cells.flatMap((room, i) => (room ? [[(i % MAP_SIZE) + 0.5, ((i / MAP_SIZE) | 0) + 0.5]] : []));
  const points = [...shown, ...(map.path ?? [])] as [number, number][];
  const range = (of: (p: [number, number]) => number): [number, number] => {
    const all = points.map(of);
    return all.length ? [Math.min(...all) - 1.4, Math.max(...all) + 1.4] : [0, MAP_SIZE];
  };
  const [left, right] = range(([x, y]) => x - y);
  const [top, bottom] = range(([x, y]) => x + y);
  const half = Math.min(w / (right - left), (h / (bottom - top)) * 2, w * 0.08);
  const at = (x: number, y: number): [number, number] => [
    w / 2 + (x - y - (left + right) / 2) * half,
    h / 2 + ((x + y - (top + bottom) / 2) * half) / 2,
  ];
  const path = (...points: [number, number][]) => {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(...at(x, y)); // the first one moves there
  };
  const cell = (x: number, y: number) => (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE ? 0 : map.cells[y * MAP_SIZE + x]);

  for (let y = 0; y < MAP_SIZE; y++)
    for (let x = 0; x < MAP_SIZE; x++) {
      const room = cell(x, y);
      if (!room) continue;
      path([x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]);
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = room === map.here?.room ? HERE : ROOM;
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke(); // closes the hairline between two cells of a room
    }

  // The walls, left open in the middle where there is a way through.
  const thick = Math.max(2, half * 0.09);
  ctx.lineCap = "round";
  const wall = (x: number, y: number, dx: number, dy: number, a: number, b: number, way: boolean) => {
    if (a === b || (!a && !b)) return;
    ctx.strokeStyle = WALL;
    ctx.lineWidth = thick;
    const point = (t: number): [number, number] => [x + dx * t, y + dy * t];
    for (const [from, to] of way
      ? [
          [0, 0.28],
          [0.72, 1],
        ]
      : [[0, 1]]) {
      path(point(from), point(to));
      ctx.stroke();
    }
    if (!way || (a && b)) return;
    // Into a room not seen yet: a short tongue out of the opening.
    const out = a ? 0.34 : -0.34;
    const [mx, my] = point(0.5);
    path([mx, my], [mx + dy * out, my + dx * out]);
    ctx.strokeStyle = AHEAD;
    ctx.lineWidth = Math.max(3, half * 0.2);
    ctx.stroke();
  };
  for (let y = 0; y <= MAP_SIZE; y++)
    for (let x = 0; x <= MAP_SIZE; x++) {
      const ways = x < MAP_SIZE && y < MAP_SIZE ? map.ways[y * MAP_SIZE + x] : 0;
      wall(x, y, 0, 1, cell(x - 1, y), cell(x, y), (ways & 1) !== 0);
      wall(x, y, 1, 0, cell(x, y - 1), cell(x, y), (ways & 2) !== 0);
    }

  const size = Math.max(5, half * 0.32);
  for (const m of map.marks) {
    const [mx, my] = at(m.x, m.y);
    ctx.beginPath();
    if (m.kind === "teleporter") ctx.arc(mx, my, size * 0.8, 0, Math.PI * 2);
    else {
      const d = m.kind === "up" ? -1 : 1;
      ctx.moveTo(mx, my + size * d);
      ctx.lineTo(mx + size, my - size * 0.7 * d);
      ctx.lineTo(mx - size, my - size * 0.7 * d);
      ctx.closePath();
    }
    ctx.strokeStyle = "#0b0d12";
    ctx.lineWidth = thick + 3;
    ctx.stroke();
    ctx.strokeStyle = WALL;
    ctx.lineWidth = thick;
    ctx.stroke();
  }

  if (map.path?.length) {
    path(...map.path);
    ctx.lineJoin = "round";
    ctx.strokeStyle = GOAL;
    ctx.lineWidth = Math.max(3, half * 0.1);
    if (map.path.length > 1) ctx.stroke();
    ctx.beginPath();
    ctx.arc(...at(...map.path.at(-1)!), Math.max(7, half * 0.34), 0, Math.PI * 2);
    ctx.stroke();
  }
  const m = Math.max(4, half * 0.17);
  for (const t of map.things ?? []) {
    const [x, y] = at(t.x, t.y);
    const { colour } = THINGS[t.kind];
    const block = (dx: number, dy: number, bw: number, bh: number, c = colour) => {
      ctx.fillStyle = c;
      ctx.fillRect(x + dx - bw / 2, y + dy - bh / 2, bw, bh);
    };
    if (t.kind === "switch") {
      ctx.beginPath();
      ctx.arc(x, y, m, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.strokeStyle = "#0b0d12";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (t.kind === "lock") {
      for (const [ink, thickness] of [
        ["#0b0d12", thick + 4],
        [colour, thick + 1],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(x - m, y - m);
        ctx.lineTo(x + m, y + m);
        ctx.moveTo(x + m, y - m);
        ctx.lineTo(x - m, y + m);
        ctx.strokeStyle = ink;
        ctx.lineWidth = thickness;
        ctx.stroke();
      }
    } else {
      block(0, 0, m * 2.2 + 4, m * 2.2 + 4, "#0b0d12");
      if (t.kind === "save") {
        // An S of five bars.
        const [w2, bar] = [m * 1.7, m * 0.42];
        for (const row of [-0.85, 0, 0.85]) block(0, row * m, w2, bar);
        block(-w2 / 2 + bar / 2, -m * 0.42, bar, m * 0.85);
        block(w2 / 2 - bar / 2, m * 0.42, bar, m * 0.85);
      } else if (t.kind === "fountain") {
        block(0, 0, m * 2.2, m * 0.8);
        block(0, 0, m * 0.8, m * 2.2);
      } else {
        block(0, 0, m * 2.2, m * 2.2);
        if (t.kind === "opened") block(0, 0, m * 1.2, m * 1.2, "#0b0d12");
      }
    }
  }

  if (map.here) {
    ctx.beginPath();
    ctx.arc(...at(map.here.x, map.here.y), Math.max(4, half * 0.2), 0, Math.PI * 2);
    ctx.fillStyle = DAVID;
    ctx.fill();
    ctx.strokeStyle = "#0b0d12";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

export const mapPanel: PagePanel<LcViews> = {
  id: "map",
  title: "Map",
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".lc.floormap");
    if (!box) {
      box = el("div", "lc floormap");
      box.append(el("div", "off note", "The map opens when David enters the castle."));
      box.append(el("div", "place"), el("canvas"), el("div", "mapkey"));
      const row = el("div", "bar2");
      row.append(guideButton("marks", "Show chests and switches", "Hide chests and switches"));
      box.append(row);
      root.replaceChildren(box);
    }
    const map = views.floorMap ?? null;
    (box.querySelector(".bar2")!.children[0] as ReturnType<typeof guideButton>).set(views.guide ?? QUIET, tools?.act.bind(tools));
    if (drewAlready(box, map, size)) return;
    const part = (s: string) => box!.querySelector<HTMLElement>(s)!;
    part(".off").hidden = !!map;
    for (const k of [".place", "canvas", ".mapkey", ".bar2"]) part(k).hidden = !map;
    if (!map) return;
    part(".place").textContent = roomLabel(map.floor << 8);
    part(".mapkey").textContent = mapKey(map);
    const width = Math.max(140, Math.min(size.width, box.clientWidth || size.width) - 4);
    // What the lines and the button leave; without a layout to measure, their allowance in the Standard look.
    const lines = part(".place").offsetHeight + part(".mapkey").offsetHeight + part(".bar2").offsetHeight;
    const room = lines && box.clientHeight ? box.clientHeight - lines - 3 * 1.1 * size.mm - 2 : size.height - 30 * size.mm;
    drawFloor(box.querySelector("canvas")!, map, width, Math.max(96, Math.min(width * 0.75, room)));
  },
};
