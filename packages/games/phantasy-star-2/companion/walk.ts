import type { PagePanel, PanelTools, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { artMapCanvas, ArtMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { recallArtPicture, rememberArtPicture } from "../../shared/artmap.ts";
import { cellX, cellY, floorName, floorKey, type Journey, type WalkFloor } from "../walk.ts";
import type { PanelViews } from "../panels.ts";

export const WALK_STYLE = `
.ps2-route{height:100%;display:flex;flex-direction:column;gap:var(--mm);font-size:calc(var(--mm)*3.8)}
.ps2-route canvas{display:block;touch-action:none}
.ps2-route nav{display:flex;gap:var(--mm);align-items:center;justify-content:space-between}
.ps2-route button{flex:1;min-height:max(40px,calc(12 * var(--mm)));background:#17264d;color:white;border:2px solid currentColor;font:inherit;cursor:pointer}
.ps2-route button[aria-pressed=true]{background:#d4fff5;color:#081331}
.ps2-route .links{color:#89ffed}
`;
function pathOverlay(f: WalkFloor, j: Journey, o: ArtOverlayContext, mm: number, trail: boolean) {
  const { ctx: c, toCanvas, dpr } = o;
  const unit = mm * dpr;
  c.save();
  const pt = (n: number) => toCanvas(cellX(n), cellY(n));
  if (trail) {
    c.beginPath();
    let start = true;
    for (const n of f.path) {
      if (n < 0) {
        start = true;
        continue;
      }
      const { x, y } = pt(n);
      if (start) c.moveTo(x, y);
      else c.lineTo(x, y);
      start = false;
    }
    c.lineJoin = "round";
    c.lineCap = "round";
    c.lineWidth = Math.max(3, unit * 1.15);
    c.strokeStyle = "#10132b";
    c.stroke();
    c.lineWidth = Math.max(1.5, unit * 0.55);
    c.strokeStyle = "#6affea";
    c.stroke();
  }
  for (const chest of f.chests) {
    const { x, y } = toCanvas(chest.x, chest.y);
    const r = unit * 1.6;
    c.fillStyle = "#271b0e";
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
    c.strokeStyle = chest.opened ? "#aaaaaa" : "#ffd34c";
    c.lineWidth = 0.6 * unit;
    c.strokeRect(x - r, y - r, 2 * r, 2 * r);
    if (!chest.opened) {
      c.fillStyle = "#ffd34c";
      c.fillRect(x - r, y - unit * 0.25, r * 2, unit * 0.5);
    }
  }
  const end = f.path.at(-1);
  if (f.map === j.current && end !== undefined) {
    const { x, y } = pt(end);
    c.beginPath();
    c.arc(x, y, unit * 1.65, 0, 2 * Math.PI);
    c.fillStyle = "white";
    c.fill();
    c.strokeStyle = "#080e24";
    c.lineWidth = unit * 0.55;
    c.stroke();
  }
  j.links.forEach(({ from, to }, i) => {
    if (from.map !== f.map && to.map !== f.map) return;
    const here = from.map === f.map ? from : to;
    const { x, y } = pt(here.cell);
    const r = unit * 2.8,
      cy = y < 3 * r ? y + 2 * r : y - 2 * r;
    c.fillStyle = "#90ffed";
    c.strokeStyle = "#07132b";
    c.lineWidth = unit * 0.5;
    c.fillRect(x - r, cy - r, r * 2, r * 2);
    c.strokeRect(x - r, cy - r, r * 2, r * 2);
    c.beginPath();
    c.moveTo(x, cy + (cy > y ? -r : r));
    c.lineTo(x, y);
    c.strokeStyle = "#90ffed";
    c.stroke();
    c.fillStyle = "#07132b";
    c.font = "bold " + unit * 4 + "px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String.fromCharCode(65 + i), x, cy);
  });
  c.restore();
}

function create() {
  const box = el("div", "ps2-route"),
    head = el("nav"),
    title = el("span"),
    links = el("span", "links"),
    canvas = el("canvas"),
    bar = el("nav");
  const buttons = ["Trail", "Zoom", "Floor", "Map"].map((label) => el("button", "", label));
  head.append(title, links);
  bar.append(...buttons);
  box.append(head, canvas, bar);
  return {
    box,
    head,
    title,
    links,
    canvas,
    bar,
    buttons,
    viewport: new ArtMapCanvas(canvas, "fit"),
    trail: true,
    near: false,
    map: 0,
    current: 0,
    key: "",
    loading: "",
    picture: null as HTMLCanvasElement | null,
    art: null as HTMLCanvasElement | null,
    seen: "",
    revision: -1,
    open: false,
  };
}
type State = ReturnType<typeof create>;
const routes = new WeakMap<HTMLElement, State>();
function route(root: HTMLElement, j: Journey, s: State, size: PanelSize, tools: PanelTools) {
  if (s.current !== j.current) {
    s.current = s.map = j.current;
    s.near = false;
  }
  const f = j.floors.find((a) => a.map === s.map) ?? j.floors.find((a) => a.map === j.current)!;
  const [trail, zoom, other, back] = s.buttons;
  if (!root.contains(s.box)) root.replaceChildren(s.box);
  s.title.textContent = floorName(f.map) + (f.map === j.current ? "" : " / Past");
  const related = j.links.flatMap(({ from, to }, i) => {
    if (from.map !== f.map && to.map !== f.map) return [];
    const out = from.map === f.map;
    return [String.fromCharCode(65 + i) + (out ? " to " : " from ") + ((out ? to : from).map - 0x16) + "F"];
  });
  s.links.textContent = related.join(" / ") || "Your walk";
  const next = j.floors[(j.floors.indexOf(f) + 1) % j.floors.length];
  other.hidden = j.floors.length < 2;
  other.textContent = "See " + (next.map - 0x16) + "F";
  other.onclick = () => {
    s.map = next.map;
    s.near = false;
    tools.redraw();
  };
  trail.setAttribute("aria-pressed", String(s.trail));
  trail.onclick = () => {
    s.trail = !s.trail;
    tools.redraw();
  };
  zoom.textContent = s.near ? "Fit" : "Zoom";
  zoom.onclick = () => {
    s.near = !s.near;
    tools.redraw();
    s.viewport.zoomTo("default");
  };
  back.onclick = () => {
    s.open = false;
    tools.redraw();
  };
  if (s.key !== f.key) {
    s.canvas.hidden = true;
    s.canvas.style.display = "none";
    const bytes = recallArtPicture(f.key);
    if (!bytes) {
      s.links.textContent = "Reading floor";
      if (tools.store && s.loading !== f.key) {
        s.loading = f.key;
        void tools.store
          .get(floorKey(f.map))
          .then((b) => {
            if (b && s.loading === f.key) {
              rememberArtPicture(f.key, b);
              tools.redraw();
            }
          })
          .catch(() => {
            s.links.textContent = "Map unavailable";
          });
      }
      return;
    }
    s.art = artMapCanvas(bytes);
    if (!s.art) return;
    s.key = f.key;
    s.seen = "";
  }
  s.loading = "";
  s.canvas.hidden = false;
  s.canvas.style.display = "";
  if (!s.picture || s.seen !== f.seen) {
    const pic = el("canvas");
    pic.width = f.width * 32;
    pic.height = f.height * 32;
    const c = pic.getContext("2d")!;
    c.fillStyle = "#090e1e";
    c.fillRect(0, 0, pic.width, pic.height);
    c.drawImage(s.art!, 0, 0);
    for (let i = 0; i < f.seen.length; i++) if (f.seen[i] === "0") c.fillRect((i % f.width) * 32, Math.floor(i / f.width) * 32, 32, 32);
    s.picture = pic;
    s.seen = f.seen;
  }
  const h = Math.max(1, Math.floor(size.height - s.head.offsetHeight - s.bar.offsetHeight - 2 * size.mm - 2));
  const cell = f.path.at(-1)!;
  s.viewport.update({
    areaKey: f.key,
    picture: s.picture,
    viewW: size.width,
    viewH: h,
    baseScale: s.near ? Math.min(size.width / 480, h / 336) : "fit",
    target: { x: cellX(cell), y: cellY(cell) },
    overlay: (o) => pathOverlay(f, j, o, size.mm, s.trail),
  });
}

export function withTrail(base: PagePanel<PanelViews>): PagePanel<PanelViews> {
  return {
    ...base,
    tabLabel: (v) => (v.area.map === 0 && v.area.on ? "Motavia" : v.journey ? floorName(v.journey.current) : (base.tabLabel?.(v) ?? null)),
    draw(root, v, size, tools) {
      let state = routes.get(root);
      if (!v.journey || !tools) {
        routes.delete(root);
        root.querySelector(".ps2-walk")?.remove();
        base.draw(root, v, size, tools);
        return;
      }
      const j = v.journey;
      if (!state || state.revision !== j.revision) {
        state = create();
        state.revision = j.revision;
        routes.set(root, state);
      }
      const s = state;
      if (s.open) {
        route(root, j, s, size, tools);
        return;
      }
      base.draw(root, { ...v, areaTitle: floorName(j.current) }, size, tools);
      const head = root.querySelector(".ps4-head");
      if (!head) return;
      const b = head.querySelector<HTMLButtonElement>(".ps2-walk") ?? el("button", "ps2-walk", "Trail");
      b.onclick = () => {
        s.open = true;
        tools.redraw();
      };
      if (!b.parentElement) head.insertBefore(b, head.querySelector(".ps4-options"));
    },
  };
}
