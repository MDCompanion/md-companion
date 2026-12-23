import type { PagePanels, PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { attachZoom, type MapZoom } from "../../shared/mapzoom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { bearing, errands, rings, openJourney, type Journey } from "../journey.ts";
import { look } from "./panelstyle.ts";

const style = `
.rop{height:100%;overflow:auto;display:flex;flex-direction:column;gap:.55em;font:calc(4 * var(--mm))/1.3 system-ui;color:#f4e7c9;font-variant-numeric:tabular-nums}
.rop>*{flex:none}
.rop .members,.rop .supplies{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,11em),1fr));gap:.5em .8em}
.rop .members .meter{margin:0 0 .15em}
.rop .rings .stock{padding:.25em 0}
.rop b{color:#ffd078}
.rop .stock{display:flex;justify-content:space-between;gap:.25em;flex-wrap:wrap;border-bottom:1px solid #485d56}
.rop .bar{display:flex;gap:.35em;flex-wrap:wrap}
.rop button{font:inherit;color:inherit;background:#193c39;border:1px solid #518276;border-radius:.3em;min-height:calc(12 * var(--mm));min-width:calc(12 * var(--mm));padding:.3em .65em;text-align:left}
.rop button[aria-pressed=true]{color:#91d5be;background:#132427}
.rop canvas{flex:1 1 auto;min-height:calc(18 * var(--mm));height:0;width:100%;touch-action:none}
.rop .meter{display:block;width:100%;height:.28em;background:#2a3940;margin:.25em 0}
.rop .fill{display:block;height:100%;background:#76ceb1}
`;
function box(root: HTMLElement) {
  let b = root.querySelector<HTMLElement>(".rop");
  if (!b) {
    b = el("div", "rop");
    root.replaceChildren(b);
  }
  return b;
}
function line(name: string, n: number, max?: number) {
  const row = el("div", "stock " + name.toLowerCase());
  row.append(el("span", "", name), el("b", "", max === undefined ? String(n) : n + " / " + max));
  if (max) {
    const track = el("span", "meter"),
      fill = el("span", "fill");
    fill.style.width = Math.min(100, (100 * n) / max) + "%";
    track.append(fill);
    row.append(track);
  }
  return row;
}
function status(compact: boolean): PagePanel<Journey> {
  return {
    id: compact ? "dashboard" : "party",
    title: compact ? "Dashboard" : "Party",
    draw(root, v, size) {
      const b = box(root);
      if (drewAlready(b, [v.status, v.members, v.party, v.pin, v.done, v.goal], size)) return;
      b.replaceChildren();
      if (!v.status || !v.party) {
        if (!compact) b.textContent = "Start or load a game to see the party.";
        return;
      }
      const s = v.status;
      if (compact) b.append(line("Health", s.health));
      const supplies = el("div", "supplies");
      supplies.append(line("Food", s.food), line("Water", s.water), line("Gold", s.gold));
      b.append(supplies);
      if (!compact) {
        const members = el("div", "members");
        for (const p of v.members) {
          const card = el("div");
          card.append(
            el("b", "", "Member " + p.slot + "   ·   " + p.xp + " XP"),
            line("Health", p.health, p.maxHealth),
            line("Power", p.power, p.maxPower),
          );
          members.append(card);
        }
        b.append(members);
      }
      b.append(el("div", "", "X " + v.party.x + "   Y " + v.party.y));
      if (v.pin) b.append(el("b", "", "To pin · " + bearing(v.party, v.pin)));
      if (v.goal) b.append(el("b", "", v.goal));
      const next = errands.find((_, i) => !v.done[i]);
      if (next && (!v.goal || v.done.some(Boolean))) b.append(el("div", "", "Checklist · " + next));
    },
  };
}

// The checklist and the rings are two panels, so each fits the second screen with nothing to scroll.
const goals: PagePanel<Journey> = {
  id: "goals",
  title: "Goals",
  draw(root, v, size, tools) {
    const b = box(root);
    if (drewAlready(b, [v.on, v.done, v.goal], size)) return;
    if (!v.on) {
      b.textContent = "Start or load a game to use the checklist.";
      return;
    }
    if (!b.querySelector("button")) {
      b.replaceChildren(
        el("b", "live"),
        el("b", "head", "First steps in Mind"),
        el("div", "note", "Tick these off yourself. The list stays with this copy across saves."),
      );
      errands.forEach((_, i) => {
        const item = el("button", "errand");
        item.onclick = () => tools?.act(i);
        b.append(item);
      });
    }
    b.querySelector<HTMLElement>(".live")!.textContent = v.goal;
    b.querySelectorAll("button").forEach((item, i) => {
      item.textContent = (v.done[i] ? "✓ " : i + 1 + ". ") + errands[i];
      item.setAttribute("aria-pressed", String(v.done[i]));
    });
  },
};

const ringList: PagePanel<Journey> = {
  id: "rings",
  title: "Rings",
  draw(root, v, size) {
    const b = box(root);
    if (drewAlready(b, [v.on, v.rings], size)) return;
    const flags = v.rings;
    if (!v.on || flags === null) {
      b.textContent = v.on ? "Waiting for the party inventory." : "Start or load a game to see the rings.";
      return;
    }
    const list = el("div", "rings");
    for (const [i, [name, lead]] of rings.entries()) {
      const row = el("div", "stock");
      row.append(el("b", "", name), el("span", "", flags & (1 << i) ? "Collected" : lead));
      list.append(row);
    }
    b.replaceChildren(el("b", "head", "Rings held · " + rings.filter((_, i) => flags & (1 << i)).length + " / " + rings.length), list);
  },
};

// A long journey may need less than one pixel per cell. Keep a border
// for the party ring and the return pin even at the furthest two cells.
export function overview(b: NonNullable<Journey["bounds"]>, width: number, height: number) {
  return {
    centre: { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 },
    cell: Math.min(48, Math.max(1, width - 24) / (1 + b.x1 - b.x0), Math.max(1, height - 24) / (1 + b.y1 - b.y0)),
    zoomed: false,
  };
}

export function paint(canvas: HTMLCanvasElement, v: Journey, cell: number, centre: { x: number; y: number }) {
  const ctx = canvas.getContext("2d")!;
  const x = (n: number) => Math.round(canvas.width / 2 + (n - centre.x) * cell),
    y = (n: number) => Math.round(canvas.height / 2 + (n - centre.y) * cell);
  ctx.fillStyle = "#0e1920";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (cell >= 12) {
    ctx.fillStyle = "#192b35";
    for (let i = x(-0.5) % cell; i < canvas.width; i += cell) ctx.fillRect(Math.round(i), 0, 1, canvas.height);
    for (let j = y(-0.5) % cell; j < canvas.height; j += cell) ctx.fillRect(0, Math.round(j), canvas.width, 1);
  }
  ctx.fillStyle = "#42977c";
  for (let i = 0; i < v.cells.length; i += 2)
    ctx.fillRect(x(v.cells[i] - 0.5), y(v.cells[i + 1] - 0.5), Math.max(1, cell - 1), Math.max(1, cell - 1));
  if (v.pin) {
    ctx.fillStyle = "#ffc05e";
    const r = Math.max(5, Math.round(cell * 0.3));
    ctx.fillRect(x(v.pin.x) - r, y(v.pin.y) - r, 2 * r, 2 * r);
  }
  if (v.party) {
    ctx.strokeStyle = "white";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x(v.party.x), y(v.party.y), Math.max(8, cell * 0.5), 0, Math.PI * 2);
    ctx.stroke();
  }
}
function build(b: HTMLElement, act: (a: string) => void) {
  const canvas = el("canvas"),
    note = el("div", "note"),
    stock = el("div", "stock"),
    bar = el("div", "bar"),
    clear = el("button", "", "Clear pin");
  b.replaceChildren(note, stock, bar, canvas);
  let v: Journey, zoom: MapZoom | null | undefined;
  let close = 24;
  const plan = (z: MapZoom | null) => {
    const fit = overview(v.bounds!, canvas.width, canvas.height);
    if (!z) return { ...fit, cell: Math.min(close, fit.cell) };
    return { cell: z.cell, centre: z.centre ?? v.party!, zoomed: true };
  };
  function render() {
    if (!v.party) return;
    const ratio = globalThis.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    const p = plan(zoom ?? null);
    paint(canvas, v, p.cell, p.centre);
  }
  const step = attachZoom(canvas, {
    plan: () => (v.party ? plan : null),
    get: () => zoom ?? null,
    set: (z) => {
      zoom = z;
    },
    render,
    ratio: () => globalThis.devicePixelRatio || 1,
  });
  function button(label: string, fn: () => void) {
    const btn = el("button", "", label);
    btn.onclick = fn;
    bar.append(btn);
  }
  button("−", () => step(false));
  button("+", () => step(true));
  button("Follow", () => {
    zoom = { cell: zoom?.cell ?? close, centre: null };
    render();
  });
  button("Overview", () => {
    zoom = null;
    render();
  });
  button("Pin here", () => act("pin"));
  clear.onclick = () => act("clear");
  bar.append(clear);
  return (next: Journey, size: PanelSize) => {
    v = next;
    close = Math.max(8, Math.min(48, Math.round(size.mm * 5 * (globalThis.devicePixelRatio || 1))));
    if (zoom === undefined) zoom = { cell: close, centre: null };
    clear.hidden = !v.pin;
    const s = v.status;
    stock.replaceChildren();
    if (s)
      for (const label of ["Gold " + s.gold, "Health " + s.health, "Food " + s.food, "Water " + s.water])
        stock.append(el("span", "", label));
    note.textContent = v.party
      ? "X " +
        v.party.x +
        "   Y " +
        v.party.y +
        "  ·  " +
        v.cells.length / 2 +
        " visited" +
        (v.pin ? "  ·  To pin: " + bearing(v.party, v.pin) : "")
      : "Walk to start the trail.";
    render();
  };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof build>>();
const map: PagePanel<Journey> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    const b = box(root);
    if (!v.party) {
      b.textContent = "Start or load a game to see the map.";
      maps.delete(b);
      return;
    }
    let update = maps.get(b);
    if (!update) {
      update = build(b, (a) => tools?.act(a));
      maps.set(b, update);
    } else if (drewAlready(b, [v.party, v.pin, v.cells, v.status], size)) return;
    update(v, size);
  },
};
type RopViews = Journey & { gameStyle?: GameStyleView | null };

export const pagePanels: PagePanels<RopViews> = {
  open(setup) {
    const journey = openJourney(setup);
    let gameStyle: GameStyleView | null = null;
    return {
      ...journey,
      observe: (ram) => ({ ...journey.observe(ram), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  style: style + look.css,
  panels: [map, status(false), goals, ringList].map((p) => look.wrap(p)),
  margin: look.wrap(status(true)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
};
