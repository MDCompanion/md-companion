// The dungeon map beside the game. Browser only. The picture comes from /companion/floor; this file
// draws it.

interface FloorView {
  on: boolean;
  map: number;
  width: number;
  height: number;
  cells: string;
  party: { x: number; y: number; facing: number } | null;
  chests: [number, number][];
  stairs: [number, number][];
}

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

function draw(v: FloorView): void {
  const where = $("where");
  const canvas = $("map") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  if (!v.on || v.width <= 0) {
    where.textContent = "Not on a dungeon floor";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  where.textContent = `Floor ${v.map}`;
  const cell = Math.max(4, Math.min(14, Math.floor(480 / Math.max(v.width, v.height))));
  canvas.width = v.width * cell;
  canvas.height = v.height * cell;
  const colour = ["#16181f", "#3d5c45", "#6d5a46"];
  for (let i = 0; i < v.cells.length; i++) {
    ctx.fillStyle = colour[v.cells.charCodeAt(i) - 48] ?? colour[0];
    ctx.fillRect((i % v.width) * cell, Math.floor(i / v.width) * cell, cell, cell);
  }
  ctx.fillStyle = "#7aa2ff";
  for (const [x, y] of v.stairs) ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
  ctx.fillStyle = "#e8c170";
  for (const [x, y] of v.chests) ctx.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 4);
  if (v.party) {
    const cx = v.party.x * cell + cell / 2;
    const cy = v.party.y * cell + cell / 2;
    const d = cell * 0.35;
    const tip: Record<number, [number, number]> = { 0: [0, -d], 3: [0, d], 6: [-d, 0], 9: [d, 0] };
    const [tx, ty] = tip[v.party.facing] ?? [0, -d];
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(cx + tx, cy + ty);
    ctx.lineTo(cx - ty * 0.6, cy + tx * 0.6);
    ctx.lineTo(cx + ty * 0.6, cy - tx * 0.6);
    ctx.closePath();
    ctx.fill();
  }
}

async function tick(): Promise<void> {
  try {
    draw(await (await fetch("/companion/floor")).json());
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
