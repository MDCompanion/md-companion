import { look } from "./panelstyle.ts";
import type { PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { observer, type View, type Status } from "../artmap.ts";
import { ART_STORE_KEY, recallArtPicture } from "../../shared/artmap.ts";
import { artMapCanvas } from "../../shared/artmappanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";

let current: { key: string; image: HTMLCanvasElement } | null = null;
let waiting = "";
function picture({ key, stored }: View, tools?: PanelTools) {
  if (!key) return null;
  if (current?.key === key) return current.image;
  const bytes = recallArtPicture(key);
  if (bytes) {
    const image = artMapCanvas(bytes);
    if (image) current = { key, image };
    return image;
  }
  if (stored && tools?.store && waiting !== key) {
    waiting = key;
    void tools.store
      .get(ART_STORE_KEY)
      .then((b) => {
        if (waiting !== key) return;
        waiting = "";
        const image = b && artMapCanvas(b);
        if (image) {
          current = { key, image };
          tools.redraw();
        }
      })
      .catch(() => {
        if (waiting === key) waiting = "";
      });
  }
  return null;
}

export function goal(s: Status) {
  if (s.remaining === 0) return s.exits.length ? "Leave by a green exit" : "Find the exit";
  if (s.marks.every((m) => m.kind !== 0)) return "Last mark reached";
  return s.remaining === 1 ? "1 mark left" : s.remaining + " marks left";
}

export function drawMap(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, s: Status) {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#fff";
  ctx.strokeRect(s.cameraX + 0.5, s.cameraY + 0.5, 151, 135);
  for (const p of s.exits) {
    ctx.strokeStyle = "#68ffad";
    ctx.lineWidth = 3;
    ctx.strokeRect(p.x + 1.5, p.y + 1.5, p.w - 3, p.h - 3);
  }
  for (const p of s.marks) {
    const x = p.x + 8,
      y = p.y + 8;
    ctx.beginPath();
    if (p.kind === 0) {
      ctx.moveTo(x - 5, y - 5);
      ctx.lineTo(x + 5, y + 5);
      ctx.moveTo(x - 5, y + 5);
      ctx.lineTo(x + 5, y - 5);
    } else ctx.rect(x - 4, y - 4, 8, 8);
    ctx.strokeStyle = "#100e19";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = p.kind === 0 ? "#ff565b" : "#ffdb61";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#4bf2ff";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#00171b";
  ctx.stroke();
}

const style = `
.pp-surface:has(.cdboard) .pp-nav{height:calc(var(--mm)*13.5)}
.pp-surface:has(.cdboard) .pp-nav button{height:calc(var(--mm)*12);min-width:calc(var(--mm)*12)}
.pp-surface:has(.cdboard) .pp-title{line-height:1.22}
.cdboard{container-type:inline-size;height:100%;overflow:auto;box-sizing:border-box;background:#0c1115;color:#f2f3e9;text-align:center;font:600 calc(var(--mm)*3.8)/1.3 system-ui;font-variant-numeric:tabular-nums}
.cdboard h2{margin:.35em 0;color:#ffe98c;font-size:1.1em}
.cdboard canvas{display:block;max-width:100%;height:auto;image-rendering:pixelated;margin:auto}
.cdboard .key{margin:.45em auto;font-size:calc(var(--mm)*3.3);color:#bed2d8}
.cdboard.status{display:flex;flex-direction:column}
.cdboard .totals{flex:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.35em;margin:.5em}
@container (width < 22em){.cdboard .totals{grid-template-columns:repeat(2,minmax(0,1fr));margin:.15em;gap:.15em}}
.cdboard .legend{display:flex;flex-wrap:wrap;gap:.2em 1.2em;justify-content:center}
.cdboard .legend span{display:flex;align-items:center;gap:.35em;font-size:inherit}
.cdboard .legend span::before{content:"";width:.52em;height:.52em;background:var(--ink)}
.cdboard .legend span:first-child::before{border-radius:50%}
.cdboard .totals div{display:grid;align-content:center;padding:.15em;background:#17252b;border-bottom:.1em solid #58828d}
.cdboard b{display:block;font-size:1.45em;color:#5cedf2}
`;
export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
  observe: async ({ rom, store }) => observer(rom, store),
  style: style + look.css,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  panels: ["map", "status"].map((id) =>
    look.wrap<View>({
      id,
      title: id === "map" ? "Map" : "Status",
      draw(root, v, size, tools) {
        let box = root.querySelector<HTMLElement>(".cdboard." + id);
        if (!box) {
          box = el("div", "cdboard " + id);
          root.replaceChildren(box);
        }
        const s = v.status;
        const image = s && id === "map" ? picture(v, tools) : null;
        if (drewAlready(box, [s, v.key, !!image], size)) return;
        if (!s) {
          box.textContent = "Waiting for one-player action";
          return;
        }
        box.replaceChildren(el("h2", "", "Act " + s.act + "   ·   " + s.time + "   ·   " + goal(s)));
        if (id === "map") {
          if (!image) {
            box.append(el("div", "key", "Loading map…"));
            return;
          }
          const canvas = el("canvas");
          canvas.width = 512;
          canvas.height = 256;
          canvas.style.width = Math.min(size.width, Math.max(128, 2 * (size.height - 22 * size.mm))) + "px";
          drawMap(canvas.getContext("2d")!, image, s);
          const key = el("div", "key legend");
          for (const [label, ink] of [
            ["You", "#4bf2ff"],
            ["View", "#fff"],
            ["Supplies", "#ffdb61"],
            s.remaining ? ["Marks", "#ff565b"] : ["Exits", "#68ffad"],
          ]) {
            const chip = el("span", "", label);
            chip.style.setProperty("--ink", ink);
            key.append(chip);
          }
          box.append(canvas, key);
        } else {
          const grid = el("div", "totals");
          for (const [label, n] of [
            ["Lives", s.lives],
            ["Credits", s.credits],
            ["Specials", s.special],
            ["Rounds", s.ammo],
            ["Shells", s.reserve],
            ["Supplies", s.marks.filter((p) => p.kind !== 0).length],
          ] as const) {
            const tile = el("div", "", label);
            tile.append(el("b", "", String(n)));
            grid.append(tile);
          }
          box.append(grid, el("div", "key", s.remaining ? "Find the marks on Map." : "See Map for exits."));
        }
      },
    }),
  ),
};
