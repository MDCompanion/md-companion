// Drawing Shining in the Darkness's panels: the 32x32 labyrinth automap and the party card.
// Browser only; shared by the PC companion column (page.ts) and the no-server panels
// (pagepanels.ts).

import type { AutomapView, Facing, PartyView } from "../panels.ts";

export const MAP_LEGEND =
  "White: party. Blue: exit/open door. Amber: locked door. Green/orange: stairs up/down. Gold: chest (outline: opened). Cyan: fountain. Purple circle: pit. Purple square: other.";

const TIP: Record<Facing, [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

/** Draws the 32x32 labyrinth floor grid onto a canvas context, `cell` pixels per square. */
export function drawAutomap(ctx: CanvasRenderingContext2D, v: AutomapView, cell: number): void {
  const w = v.width * cell;
  const h = v.height * cell;
  ctx.fillStyle = "#0b0d12";
  ctx.fillRect(0, 0, w, h);
  if (!v.on || v.cells.length < v.width * v.height) return;

  for (let y = 0; y < v.height; y++) {
    const py = y * cell;
    for (let x = 0; x < v.width; x++) {
      const code = v.cells[y * v.width + x];
      if (code === " ") continue;
      const px = x * cell;

      if (code === "#") {
        ctx.fillStyle = "#5a6375";
        ctx.fillRect(px, py, cell, cell);
        if (cell >= 4) {
          ctx.fillStyle = "#6f7a90";
          ctx.fillRect(px, py, cell, 1);
          ctx.fillRect(px, py, 1, cell);
        }
        continue;
      }

      // Base floor fill (clearly brighter for visited squares, darker for unvisited).
      ctx.fillStyle = code === "," ? "#3e5f8f" : "#151b28";
      ctx.fillRect(px, py, cell, cell);

      if (code === "." || code === ",") continue;

      const pad = Math.max(1, Math.floor(cell * 0.16));
      const inner = Math.max(1, cell - pad * 2);

      if (code === "d" || code === "l") {
        ctx.fillStyle = code === "l" ? "#e09840" : "#5bb4e5";
        ctx.fillRect(px + pad, py + pad, inner, inner);
      } else if (code === "u" || code === "v") {
        ctx.fillStyle = code === "u" ? "#5fd07a" : "#e57350";
        ctx.fillRect(px + pad, py + pad, inner, inner);
        if (cell >= 6) {
          ctx.fillStyle = "#0b0d12";
          ctx.beginPath();
          const cx = px + cell / 2;
          if (code === "u") {
            ctx.moveTo(cx, py + pad + 1);
            ctx.lineTo(px + cell - pad - 1, py + cell - pad - 1);
            ctx.lineTo(px + pad + 1, py + cell - pad - 1);
          } else {
            ctx.moveTo(cx, py + cell - pad - 1);
            ctx.lineTo(px + cell - pad - 1, py + pad + 1);
            ctx.lineTo(px + pad + 1, py + pad + 1);
          }
          ctx.closePath();
          ctx.fill();
        }
      } else if (code === "c") {
        ctx.fillStyle = "#f0c446";
        ctx.fillRect(px + pad, py + pad, inner, inner);
      } else if (code === "o") {
        ctx.strokeStyle = "#8a7f5c";
        ctx.lineWidth = Math.max(1, Math.floor(cell * 0.12));
        ctx.strokeRect(px + pad + 0.5, py + pad + 0.5, Math.max(1, inner - 1), Math.max(1, inner - 1));
      } else if (code === "f") {
        ctx.fillStyle = "#48d8e8";
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, Math.max(1.5, cell * 0.34), 0, Math.PI * 2);
        ctx.fill();
      } else if (code === "p") {
        ctx.fillStyle = "#9858c8";
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, Math.max(1.5, cell * 0.32), 0, Math.PI * 2);
        ctx.fill();
      } else if (code === "s") {
        ctx.fillStyle = "#9586c4";
        ctx.fillRect(px + pad, py + pad, inner, inner);
      }
    }
  }

  if (v.party) {
    const cx = v.party.x * cell + cell / 2;
    const cy = v.party.y * cell + cell / 2;
    const d = Math.max(2, cell * 0.42);
    const [dx, dy] = TIP[v.party.facing] ?? [0, -1];
    const tx = dx * d;
    const ty = dy * d;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0b0d12";
    ctx.lineWidth = Math.max(1, cell * 0.12);
    ctx.beginPath();
    ctx.moveTo(cx + tx, cy + ty);
    ctx.lineTo(cx - tx - ty * 0.72, cy - ty + tx * 0.72);
    ctx.lineTo(cx - tx + ty * 0.72, cy - ty - tx * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** Draws the goal line, the active party members (name, level, HP, MP, condition) and party gold. */
export function drawParty(host: HTMLElement, party: PartyView): void {
  host.replaceChildren();
  if (!party.on || party.members.length === 0) {
    const off = document.createElement("div");
    off.className = "note";
    off.textContent = "Not in play: the party card fills once an adventure starts.";
    host.append(off);
    return;
  }

  if (party.goal) {
    const goal = document.createElement("div");
    goal.className = "goal";
    goal.textContent = `Next: ${party.goal}`;
    host.append(goal);
  }

  for (const m of party.members) {
    const card = document.createElement("div");
    card.className = "member";

    const head = document.createElement("div");
    head.className = "head";
    const name = document.createElement("b");
    name.textContent = m.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    const bad = m.condition !== "Good";
    meta.textContent = bad ? `Lv ${m.level}  ${m.condition}` : `Lv ${m.level}`;
    if (bad) meta.classList.add(m.condition === "Dead" ? "down" : "warn");
    head.append(name, meta);
    card.append(head);

    const bars = document.createElement("div");
    bars.className = "bars";
    bars.append(makeBar("HP", m.hp, m.hpMax, m.hp === 0 ? "down" : m.hp * 4 <= m.hpMax ? "warn" : "hp"));
    if (m.mpMax > 0 || m.mp > 0) bars.append(makeBar("MP", m.mp, m.mpMax, "mp"));
    card.append(bars);

    host.append(card);
  }

  const gold = document.createElement("div");
  gold.className = "gold";
  gold.textContent = `Gold: ${party.gold}`;
  host.append(gold);
}

function makeBar(label: string, now: number, max: number, cls: string): HTMLElement {
  const row = document.createElement("div");
  row.className = `barrow ${cls}`;
  const tag = document.createElement("span");
  tag.className = "label";
  tag.textContent = label;
  const track = document.createElement("span");
  track.className = "bar";
  const fill = document.createElement("i");
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((100 * now) / max))) : 0;
  fill.style.width = `${pct}%`;
  const text = document.createElement("em");
  text.textContent = `${now} / ${max}`;
  track.append(fill, text);
  row.append(tag, track);
  return row;
}
