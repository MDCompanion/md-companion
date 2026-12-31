import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext, type DefaultScaleMode } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { inView, observer, type Door, type MapView, type Place, type SwitchLead } from "../panels.ts";

const css = `
.rs { display:flex; flex-direction:column; height:100%; font-size:calc(5.4 * var(--mm)); line-height:1.15; color:#fff; }
.rs .doors { flex:none; height:calc(15 * var(--mm)); box-sizing:border-box; display:flex; align-items:center; gap:.8em; padding:calc(1 * var(--mm)) .3em; white-space:nowrap; }
.rs button { height:100%; padding:0 1em; font:inherit; font-weight:bold; color:#fff; background:#7a1f1a; border:2px solid #ffb9a8; border-radius:.4em; }
.rs button.on { background:#1c4a2c; border-color:#5dff8a; }
.rs b { color:#5dff8a; }
.rs .room { flex:1; min-height:0; }
.rs canvas { display:block; }
.rs .wait { padding:1em; }
`;
/** Pixels of the stage across the page to begin with: about twice what the wide picture shows. */
const ACROSS = 1024;
/** The map's own letters, in layout units: Size 4 on the handheld's second screen. */
const LETTER = 5.2;
/** Every door, until the player asks where they lead. */
const DOOR = "#ffffff";
const OUT = "#5dff8a";
/** The doors of one room are told apart by these. */
const LINES = ["#ffe25b", "#6fe0ff", "#ff9ade", "#ffa04d"];

export const colour = (d: Door, lead: boolean): string => (!lead ? DOOR : d.out ? OUT : LINES[d.nth]);

/** Each door's number and where it stands, for a map drawn `scale` big with letters `letter` high: none where they would run together. */
export function numbers(doors: readonly Door[], scale: number, letter: number): { text: string; x: number; y: number; door: Door }[] {
  if (96 * scale < 1.3 * letter) return [];
  return doors.flatMap((door, i) => [
    { text: String(i + 1), x: door.x + 24, y: door.y + 32, door },
    { text: String(i + 1), x: door.toX, y: door.toY - 24, door },
  ]);
}

function marks(o: ArtOverlayContext, at: Place, doors: Door[], lead: boolean, letter: number): void {
  const { ctx, dpr } = o;
  const box = (x: number, y: number, w: number, h: number): void => {
    const a = o.toCanvas(x, y);
    const b = o.toCanvas(x + w, y + h);
    ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round(b.x - a.x), Math.round(b.y - a.y));
  };
  const dot = (x: number, y: number, r: number, fill: string): void => {
    const p = o.mark(x, y, r * dpr);
    if (!p) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * dpr, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = dpr;
    ctx.stroke();
  };
  const seen = new Set(lead ? inView(doors, at) : []);
  for (const d of doors) {
    ctx.lineWidth = (seen.has(d) || (lead && d.out) ? 2.5 : 1.5) * dpr;
    ctx.strokeStyle = colour(d, lead);
    box(d.x, d.y, 48, 64);
  }
  // The player's feet are at their place; a door's arrival is counted the same way.
  for (const d of seen) {
    const a = o.toCanvas(d.x + 24, d.y + 32);
    const b = o.toCanvas(d.toX, d.toY - 24);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = colour(d, true);
    ctx.lineWidth = 2.5 * dpr;
    ctx.stroke();
    dot(d.toX, d.toY - 24, 5, colour(d, true));
  }
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const n of lead ? numbers(doors, o.scale, letter) : []) {
    const p = o.toCanvas(n.x, n.y);
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = "#000";
    ctx.strokeText(n.text, p.x, p.y);
    ctx.fillStyle = colour(n.door, true);
    ctx.fillText(n.text, p.x, p.y);
  }
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5 * dpr;
  box(at.screenX, at.screenY, 320, 224);
  // Smaller among the doors of the maze.
  dot(at.x, at.y - 24, doors.length ? 6 : letter * 0.4, "#ff4a3d");
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** Made for one picture at one width: the scale it opens at is given once. */
  map: ArtMapCanvas | null;
  width: number;
}
const states = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<MapView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored, doors, lead }, size, tools) {
    let box = root.querySelector<HTMLElement>(".rs");
    if (!box) {
      box = el("div", "rs");
      root.replaceChildren(box);
    }
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the stage…" : "Enter a stage."));
      return;
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, map: null, width: 0 };
    states.set(root, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.map = null;
    };
    if (s.key !== art) {
      const bytes = recallArtPicture(art);
      if (bytes) take(bytes);
      else if (tools?.store && stored && s.loading !== art) {
        s.loading = art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== art || !data || decodeArtMap(data)?.key !== art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!s.picture || s.key !== art) {
      box.replaceChildren(el("div", "wait", "Drawing the stage…"));
      return;
    }
    const maze = doors.length > 0;
    if (!s.map || s.width !== size.width || !box.contains(s.map.canvas)) {
      // The maze is shown whole, a long, low stage whole in rows, any other round the player. A pinch or the wheel changes that until the next stage.
      const opens: DefaultScaleMode = maze ? "fit" : size.width / ACROSS;
      s.map = new ArtMapCanvas(el("canvas"), opens);
      s.width = size.width;
      const room = el("div", "room");
      room.append(s.map.canvas);
      box.replaceChildren();
      box.append(room);
      if (maze) box.append(el("div", "doors"));
    }
    const row = box.querySelector<HTMLElement>(".doors");
    if (row && row.dataset.lead !== String(lead)) {
      row.dataset.lead = String(lead);
      const button = el("button", lead ? "on" : "", lead ? "Hide where doors lead" : "Show where doors lead");
      button.addEventListener("click", () => tools?.act({ lead: !lead } satisfies SwitchLead));
      row.replaceChildren(button);
      if (lead) row.append(el("b", "", "Green: the way out"));
    }
    const height = size.height - (row?.offsetHeight ?? 0);
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, height),
      target: { x: at.x, y: at.y },
      holdMs: 4000,
      fold: true,
      overlay: (o) => marks(o, at, doors, lead, LETTER * size.mm),
    });
  },
};

export const pagePanels: PagePanels<MapView> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map],
  quick: { panel: "map", key: "n", label: "Map" },
};
