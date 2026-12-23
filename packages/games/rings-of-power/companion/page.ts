// Rings of Power's explored map and status line beside the game. Browser only. Read from
// /companion/panels.
//
// One square a cell the party has stood on, x to the right and y down (Up in the game takes 1
// from y, so it is up here too); the party is a ring. Drag to move the view, the wheel or the
// buttons to zoom; Follow keeps the party in the middle until the view is dragged.

interface Status {
  gold: number;
  health: number;
  food: number;
  water: number;
}

interface ExploredView {
  on: boolean;
  cells: number[];
  bounds: { x0: number; y0: number; x1: number; y1: number } | null;
  party: { x: number; y: number } | null;
  status: Status | null;
}

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";
const ZOOMS = [2, 3, 4, 6, 8, 12, 16, 24];
const ZOOM_KEY = "sfp.rings-of-power.map-zoom";

const savedZoom = ZOOMS.indexOf(Number(localStorage.getItem(ZOOM_KEY)));
let zoom = savedZoom >= 0 ? savedZoom : 4;
let follow = true;
/** The world cell at the middle of the canvas. */
let centre = { x: 0, y: 0 };
let last: ExploredView | null = null;

const canvas = $("map") as HTMLCanvasElement;
const wrap = $("wrap");

function setZoom(index: number): void {
  zoom = Math.max(0, Math.min(ZOOMS.length - 1, index));
  localStorage.setItem(ZOOM_KEY, String(ZOOMS[zoom]));
  draw();
}

function setFollow(on: boolean): void {
  follow = on;
  $("follow").setAttribute("aria-pressed", String(on));
  draw();
}

for (const [id, act] of [
  ["out", () => setZoom(zoom - 1)],
  ["in", () => setZoom(zoom + 1)],
  ["follow", () => setFollow(!follow)],
] as const) {
  $(id).addEventListener("click", (ev) => {
    act();
    // Give the keyboard back to the game.
    (ev.currentTarget as HTMLElement).blur();
  });
}

wrap.addEventListener(
  "wheel",
  (ev) => {
    ev.preventDefault();
    setZoom(zoom + (ev.deltaY < 0 ? 1 : -1));
  },
  { passive: false },
);

let drag: { px: number; py: number; cx: number; cy: number } | null = null;
wrap.addEventListener("pointerdown", (ev) => {
  drag = { px: ev.clientX, py: ev.clientY, cx: centre.x, cy: centre.y };
  wrap.setPointerCapture(ev.pointerId);
  wrap.classList.add("dragging");
});
wrap.addEventListener("pointermove", (ev) => {
  if (!drag) return;
  const cell = ZOOMS[zoom];
  const dx = (ev.clientX - drag.px) / cell;
  const dy = (ev.clientY - drag.py) / cell;
  if (follow && Math.abs(dx) + Math.abs(dy) > 0.5) setFollow(false);
  centre = { x: drag.cx - dx, y: drag.cy - dy };
  draw();
});
const endDrag = () => {
  drag = null;
  wrap.classList.remove("dragging");
};
wrap.addEventListener("pointerup", endDrag);
wrap.addEventListener("pointercancel", endDrag);

function drawStatus(s: Status | null): void {
  const host = $("status");
  if (!s) {
    host.textContent = "Start a game to see this.";
    return;
  }
  const n = (v: number) => v.toLocaleString("en");
  host.innerHTML = `<span><b>Gold</b>${n(s.gold)}</span><span><b>Health</b>${n(s.health)}</span><span><b>Food</b>${n(s.food)}</span><span><b>Water</b>${n(s.water)}</span>`;
}

function draw(): void {
  const width = wrap.clientWidth;
  const height = wrap.clientHeight;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, width, height);
  const v = last;
  if (!v || !v.on) return;
  if (follow && v.party) centre = { x: v.party.x + 0.5, y: v.party.y + 0.5 };
  const cell = ZOOMS[zoom];
  const ox = width / 2 - centre.x * cell;
  const oy = height / 2 - centre.y * cell;
  ctx.fillStyle = "#4f8a5b";
  const gap = cell >= 6 ? 1 : 0;
  for (let i = 0; i + 1 < v.cells.length; i += 2) {
    const x = ox + v.cells[i] * cell;
    const y = oy + v.cells[i + 1] * cell;
    if (x < -cell || y < -cell || x > width || y > height) continue;
    ctx.fillRect(Math.round(x), Math.round(y), cell - gap, cell - gap);
  }
  if (v.party) {
    const x = ox + (v.party.x + 0.5) * cell;
    const y = oy + (v.party.y + 0.5) * cell;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(3, cell * 0.7), 0, Math.PI * 2);
    ctx.stroke();
  }
  $("where").textContent =
    `${(v.cells.length / 2).toLocaleString("en")} cells stood on${v.party ? `; the party at ${v.party.x}, ${v.party.y}` : ""}. Drag to move, wheel to zoom.`;
}

new ResizeObserver(() => draw()).observe(wrap);

async function tick(): Promise<void> {
  try {
    const panels = (await (await fetch("/companion/panels")).json()) as { explored: ExploredView };
    last = panels.explored;
    drawStatus(last.status);
    if (!last.on) $("where").textContent = "Start a game to see this.";
    draw();
  } catch {
    $("where").textContent = "Waiting for the game";
  }
  setTimeout(() => void tick(), 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(el: HTMLElement, game: unknown, place?: { storagePrefix?: string; canChangeGame?: boolean }): void;
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  player.mountPlayer($("gamehost"), chosen.game, chosen.place);
}
void tick();
