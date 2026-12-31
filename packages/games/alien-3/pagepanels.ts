import type { PagePanels, PagePanel } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../shared/artmap.ts";
import { artMapCanvas, ArtMapCanvas } from "../shared/artmappanel.ts";
import { CHOICE, KEY, observer, type Views } from "./panels.ts";
import { ENERGY_FULL, KINDS, WEAPONS, type Kind } from "./level.ts";
import { drawMark, type MarkLook } from "../desert-strike/companion/draw.ts";
import { look } from "./companion/panelstyle.ts";

const style = `
.a3{display:flex;flex-direction:column;box-sizing:border-box;height:100%;gap:calc(var(--mm)*2);font-size:calc(var(--mm)*4);color:#c5e7e0}
.a3-head{display:flex;align-items:center;justify-content:space-between;gap:calc(var(--mm)*2)}
.a3-head strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.a3-head button{white-space:nowrap}
.a3 button{font:inherit;color:#abffd0;background:#102a29;border:1px solid #589a86;border-radius:calc(var(--mm)*1.5);padding:0 calc(var(--mm)*3);min-height:calc(var(--mm)*12)}
.a3-map{flex:1;min-height:0;overflow:hidden;background:#03090c}
.a3-map canvas{display:block;image-rendering:pixelated}
.a3-status{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(var(--mm)*62),1fr));align-content:start;overflow:auto}
.a3-status h3{margin:0;font-size:calc(var(--mm)*5);grid-column:1/-1}
.a3-row{display:flex;align-items:center;justify-content:space-between;gap:calc(var(--mm)*2);padding:calc(var(--mm)*2) calc(var(--mm)*3);border-left:calc(var(--mm)*0.7) solid #57cc99;background:#11262a}
.a3-row strong{font-size:calc(var(--mm)*6);font-variant-numeric:tabular-nums;color:#9bffb1}
.a3-row.held{border-left-color:#ffd581}
.a3-row.held strong,.a3-row.low strong{color:#ffd581}
.a3-body{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:calc(var(--mm)*1.5)}
.a3-body.under{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto}
.a3-body.shut{grid-template-columns:minmax(0,1fr)}
.a3-body.shut .a3-key{display:none}
.a3-key{display:grid;grid-auto-rows:minmax(0,calc(var(--mm)*10));gap:calc(var(--mm)*0.4);align-content:start;overflow:hidden;font-size:calc(var(--mm)*3.5)}
.a3-body.under .a3-key{grid-template-columns:repeat(auto-fill,minmax(calc(var(--mm)*42),1fr))}
.a3 .a3-key button{display:flex;align-items:center;gap:calc(var(--mm)*1.5);min-height:0;padding:0 calc(var(--mm)*1.5);text-align:left}
.a3-key button span{flex:1;white-space:nowrap}
.a3-key button b{font-weight:normal;font-variant-numeric:tabular-nums}
.a3-key button.off{color:#5d7773;background:#081414}
.a3-key button.off canvas{opacity:0.3}
.a3-key canvas{width:calc(var(--mm)*3.6);height:calc(var(--mm)*3.6)}
.a3 button.on{border-color:#ffd581}
`;
// Each kind of mark: its name in the Key and how the map draws it (shapes as Desert Strike's).
const MARKS: Record<Kind, { name: string; look: MarkLook }> = {
  prisoner: { name: "Prisoners", look: { shape: "square", colour: "#57cc99", size: 1.2 } },
  exit: { name: "Exit", look: { shape: "diamond", colour: "#ff5a4d", size: 1.4 } },
  rifle: { name: "Rifle ammo", look: { shape: "circle", colour: "#ffd581", size: 1 } },
  flame: { name: "Flame fuel", look: { shape: "circle", colour: "#ff9f1a", size: 1 } },
  launcher: { name: "Grenade rounds", look: { shape: "circle", colour: "#c77dff", size: 1 } },
  grenades: { name: "Hand grenades", look: { shape: "circle", colour: "#6fb7ff", size: 1 } },
  aid: { name: "First aid", look: { shape: "cross", colour: "#ffffff", size: 1.1 } },
  battery: { name: "Tracker battery", look: { shape: "triangle", colour: "#7cf0ff", size: 1 } },
};
/** A panel under this many units wide puts the Key under the map. */
const NARROW = 100;
// The Key's open state is the page's, as in Desert Strike; it starts open.
const ui = { sheet: true };
function swatch(kind: Kind, mm: number) {
  const dpr = globalThis.devicePixelRatio || 1;
  const c = el("canvas");
  c.width = c.height = Math.max(8, Math.round(3.6 * mm * dpr));
  // The swatch keeps the marks' sizes against each other, the largest (1.4) filling it.
  drawMark(c.getContext("2d")!, MARKS[kind].look, c.width / 2, c.width / 2, Math.round(((c.width - 2) * MARKS[kind].look.size) / 1.4));
  return c;
}
const status: PagePanel<Views> = {
  id: "status",
  title: "Status",
  draw(root, v, size) {
    const s = v.status;
    let box = root.querySelector<HTMLElement>(".a3-status");
    if (!box) {
      box = el("div", "a3 a3-status");
      root.replaceChildren(box);
    }
    if (drewAlready(box, s && [s.level, s.left, s.time, s.lives, s.energy, s.weapon, ...s.ammo, v.exit], size)) return;
    box.replaceChildren(el("h3", "", s ? "Level " + s.level : "Start a game."));
    if (!s) return;
    const rows: [string, string, string?][] = [
      ["Prisoners left", String(s.left)],
      ["Time left", s.time],
    ];
    if (v.exit) rows.push(["Exit", s.left ? "Shut" : "Open"]);
    rows.push(
      ["Lives", String(s.lives)],
      ["Energy", Math.round((100 * s.energy) / ENERGY_FULL) + "%", s.energy * 4 < ENERGY_FULL ? "low" : ""],
    );
    for (const [i, name] of WEAPONS.entries()) rows.push([name, String(s.ammo[i]), i === s.weapon ? "held" : ""]);
    for (const [name, value, mark] of rows) {
      const row = el("div", "a3-row" + (mark ? " " + mark : ""));
      row.append(el("span", "", name), el("strong", "", value));
      box.append(row);
    }
  },
};
function createMap() {
  const canvas = el("canvas"),
    area = el("div", "a3-map"),
    box = el("div", "a3"),
    row = el("div", "a3-head");
  const name = el("strong"),
    button = el("button", "fog"),
    keyButton = el("button", "", "Key"),
    sheet = el("div", "a3-key"),
    body = el("div", "a3-body"),
    tools = el("span");
  tools.style.display = "flex";
  tools.style.gap = "calc(var(--mm)*2)";
  tools.append(keyButton, button);
  row.append(name, tools);
  body.append(area, sheet);
  box.append(row, body);
  return {
    canvas,
    area,
    box,
    name,
    button,
    keyButton,
    sheet,
    body,
    sheetDrawn: "",
    controller: new ArtMapCanvas(canvas, "fit"),
    picture: el("canvas"),
    atlas: null as HTMLCanvasElement | null,
    key: "",
    loading: "",
    cells: "",
  };
}
type MapState = ReturnType<typeof createMap>;
const maps = new WeakMap<HTMLElement, MapState>();

// Keep both the zoom and the canvas between reports. During movement
// only paint newly revealed or changed squares.
function paint(s: MapState, v: Views) {
  const c = s.picture;
  const fresh = c.width !== v.columns * 8 || c.height !== v.rows * 8 || !s.cells;
  if (fresh) {
    c.width = v.columns * 8;
    c.height = v.rows * 8;
  }
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#03090c";
  if (fresh) ctx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < v.cells.length; i++) {
    if (!fresh && v.cells[i] === s.cells[i]) continue;
    const x = i % v.columns,
      y = Math.floor(i / v.columns),
      id = v.cells.charCodeAt(i) - 256;
    if (id < 0) {
      if (!fresh) ctx.fillRect(x * 8, y * 8, 8, 8);
      continue;
    }
    ctx.drawImage(s.atlas!, (id & 15) * 16 + (x & 1) * 8, (id >> 4) * 16 + (y & 1) * 8, 8, 8, x * 8, y * 8, 8, 8);
  }
  s.cells = v.cells;
}
const map: PagePanel<Views> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    const pos = v.status;
    if (!pos) {
      root.textContent = "Start a game.";
      return;
    }
    const s = maps.get(root) ?? createMap();
    maps.set(root, s);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    s.name.textContent = "Level " + pos.level;
    s.button.textContent = "Unexplored: " + (v.hidden ? "Hidden" : "Shown");
    s.button.onclick = () => tools?.act(CHOICE);
    s.keyButton.onclick = () => {
      ui.sheet = !ui.sheet;
      tools?.redraw();
    };
    s.keyButton.classList.toggle("on", ui.sheet);
    s.keyButton.setAttribute("aria-pressed", String(ui.sheet));
    s.body.classList.toggle("shut", !ui.sheet);
    s.body.classList.toggle("under", size.width < NARROW * size.mm);
    // One row a kind the level has, with how many are left; a tap turns its marks off or on.
    const rows = KINDS.filter((k) => v.counts[k] > 0);
    const drawn = JSON.stringify([rows.map((k) => v.counts[k]), v.off, size.mm]);
    if (ui.sheet && s.sheetDrawn !== drawn) {
      s.sheetDrawn = drawn;
      s.sheet.replaceChildren(
        ...rows.map((k) => {
          const off = v.off.includes(k),
            b = el("button", off ? "off" : "");
          b.setAttribute("aria-pressed", String(!off));
          b.dataset.kind = k;
          b.append(swatch(k, size.mm), el("span", "", MARKS[k].name), el("b", "", String(v.counts[k])));
          b.onclick = () => tools?.act(KEY + k);
          return b;
        }),
      );
    }
    if (s.key !== v.key) {
      s.key = v.key;
      s.cells = "";
      s.atlas = null;
      s.loading = "";
    }
    if (!s.atlas && v.key) {
      const bytes = recallArtPicture(v.key);
      if (bytes) s.atlas = artMapCanvas(bytes);
      else if (v.stored && tools?.store && s.loading !== v.key) {
        s.loading = v.key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.key === v.key && data && decodeArtMap(data)?.key === v.key) {
              s.atlas = artMapCanvas(data);
              tools.redraw();
            }
          })
          .catch(() => {})
          .finally(() => {
            if (s.loading === v.key) s.loading = "";
          });
      }
    }
    if (!s.atlas || !v.cells) {
      s.area.textContent = "Drawing the map…";
      return;
    }
    if (!s.area.contains(s.canvas)) s.area.replaceChildren(s.canvas);
    if (s.cells !== v.cells) paint(s, v);
    s.controller.update({
      areaKey: v.key,
      picture: s.picture,
      viewW: s.area.clientWidth || size.width,
      viewH: s.area.clientHeight,
      target: pos,
      holdMs: 4000,
      overlay: ({ ctx, toCanvas, dpr }) => {
        // 1.6 layout units times the mark's own size, whatever the zoom.
        const unit = 1.6 * size.mm * dpr;
        for (const [kind, x, y] of v.marks) {
          const q = toCanvas(x, y);
          drawMark(ctx, MARKS[kind].look, Math.round(q.x), Math.round(q.y), Math.max(6, Math.round(MARKS[kind].look.size * unit)));
        }
        const p = toCanvas(pos.x, pos.y);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6 * dpr, 0, 2 * Math.PI);
        ctx.fillStyle = "#ffdf76";
        ctx.fill();
        ctx.lineWidth = 2 * dpr;
        ctx.strokeStyle = "#18130b";
        ctx.stroke();
      },
    });
  },
};
export const pagePanels: PagePanels<Views> = {
  // The tracker's screen is in the wide view's top right corner and the energy bar in the bottom right one.
  oneScreenTabs: { clear: { top: 48, bottom: 41 } },
  style: look.css + style,
  observe: (c) => observer(c.store, c.rom),
  panels: [map, status].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
