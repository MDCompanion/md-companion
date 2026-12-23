import type { PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { ART_STORE_KEY, base64ToBytes, decodeArtMap, recallArtPicture } from "../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../shared/artmappanel.ts";
import { observer, type Views } from "./panels.ts";

const style = `
.lv-cards,.lv-map{box-sizing:border-box;width:100%;height:100%;display:flex;gap:calc(var(--mm)*1.2);padding:var(--mm);color:#eef3fb}
.lv-card{flex:1 1 0;min-width:calc(var(--mm)*12);min-height:calc(var(--mm)*12);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3%;font:inherit;line-height:1.4;color:inherit;cursor:pointer;padding:0;background:#1c2330;border:2px solid #39455a;border-radius:calc(var(--mm)*2)}
.lv-card.lv-has-keys{gap:1%}
.lv-card[aria-pressed=true]{background:#203843;border-color:#73ead8}
.lv-card strong{font-size:1.2em;line-height:1.4}
.lv-state{font-weight:bold;color:#73ead8}
.lv-life{display:flex;width:82%;max-width:calc(var(--mm)*32);gap:5%}
.lv-life span{flex:1;aspect-ratio:1;clip-path:polygon(50% 20%,66% 4%,88% 4%,100% 20%,100% 47%,50% 96%,0 47%,0 20%,12% 4%,34% 4%)}
.lv-bag{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--mm);width:84%;max-width:calc(var(--mm)*37)}
.lv-slot{background:#0d111a;border:1px solid #526075;border-radius:var(--mm);aspect-ratio:1;display:grid;place-items:center;overflow:hidden}
.lv-slot canvas{width:90%;image-rendering:pixelated}
.lv-keys{display:flex;flex-wrap:wrap;justify-content:center;gap:0.15em 0.5em;width:92%;line-height:1.15}
.lv-key-label{font-weight:700}
.lv-map{flex-direction:column;text-align:center;line-height:1.4}
.lv-field{flex:1;min-height:0;position:relative;background:#080b11}
.lv-field canvas{position:absolute;inset:0}
.lv-key{display:flex;flex-wrap:wrap;justify-content:center;gap:0.6em;font-weight:600}
`;

const keyLabels = ["Red key", "Blue key", "Yellow key"] as const;
const keyColours = ["#ff8585", "#80bbff", "#ffe078"] as const;

export function keyLabel(id: number): string | null {
  return id >= 6 && id <= 8 ? keyLabels[id - 6] : null;
}

function slot(id: number, image: string) {
  const box = el("span", "lv-slot");
  if (!id) return box;
  const bytes = image && base64ToBytes(image);
  if (!bytes) {
    box.textContent = "●";
    return box;
  }
  const canvas = el("canvas");
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  const data = ctx.createImageData(16, 16);
  for (let i = 0; i < 256; i++) {
    data.data.set(bytes.subarray(i * 3, i * 3 + 3), i * 4);
    data.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  box.append(canvas);
  return box;
}

const vikings: PagePanel<Views> = {
  id: "vikings",
  title: "Vikings",
  draw(root, v, size, tools) {
    if (!v.party.length) {
      root.textContent = "Waiting for the Vikings…";
      return;
    }
    let row = root.querySelector<HTMLElement>(".lv-cards");
    if (!row) {
      row = el("div", "lv-cards");
      root.replaceChildren(row);
    }
    row.style.fontSize = Math.min(size.mm * 5.4, size.width / 15, size.height / 12) + "px";
    v.party.forEach((hero, i) => {
      let button = row.children[i] as HTMLButtonElement;
      if (!button) {
        button = el("button", "lv-card");
        button.onclick = () => tools?.act(i);
        row.append(button);
      }
      const images = v.icons.slice(i * 4, i * 4 + 4);
      const state = JSON.stringify([hero.health, hero.active, hero.items, images]);
      if (button.dataset.state === state) return;
      button.dataset.state = state;
      button.setAttribute("aria-pressed", String(hero.active));
      button.disabled = !hero.health || hero.active;
      const life = el("span", "lv-life");
      life.setAttribute("aria-label", hero.health / 2 + " health");
      for (let j = 0; j < 3; j++) {
        const heart = el("span");
        const fill = Math.max(0, Math.min(2, hero.health - 2 * j)) * 50;
        heart.style.background = `linear-gradient(90deg,#ff697b ${fill}%,#475269 ${fill}%)`;
        life.append(heart);
      }
      const bag = el("span", "lv-bag");
      for (const [j, id] of hero.items.entries()) bag.append(slot(id, images[j]));
      const carried: number[] = [];
      for (const id of hero.items) if (keyLabel(id) && !carried.includes(id)) carried.push(id);
      button.classList.toggle("lv-has-keys", carried.length > 0);
      const parts: HTMLElement[] = [el("strong", "", hero.name), life, bag];
      if (carried.length) {
        const keys = el("span", "lv-keys");
        for (const id of carried) {
          const tag = el("span", "lv-key-label", keyLabel(id)!);
          tag.style.color = keyColours[id - 6];
          keys.append(tag);
        }
        parts.push(keys);
      }
      parts.push(el("span", hero.active ? "lv-state" : "", !hero.health ? "Out" : hero.active ? "Active" : "Select"));
      button.replaceChildren(...parts);
    });
  },
};

const colours = { Exit: "#8cf793", Switch: "#bbadff" };
function createMap() {
  const canvas = el("canvas"),
    field = el("div", "lv-field"),
    box = el("div", "lv-map"),
    legend = el("div", "lv-key");
  box.append(field, legend);
  return {
    canvas,
    field,
    box,
    legend,
    controller: new ArtMapCanvas(canvas, "fit"),
    key: "",
    loading: "",
    picture: null as HTMLCanvasElement | null,
  };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof createMap>>();
const map: PagePanel<Views> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    if (!v.key) {
      root.textContent = v.party.length ? "Drawing the map…" : "Start a level to see this.";
      return;
    }
    const s = maps.get(root) ?? createMap();
    maps.set(root, s);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    if (s.key !== v.key) {
      s.key = v.key;
      s.picture = null;
      s.legend.replaceChildren();
      for (const kind of new Set(v.markers.map((p) => p.kind))) {
        const entry = el("span", "", (kind === "Exit" ? "→" : kind[0]) + " " + kind);
        entry.style.color = kind === "Key" || kind === "Lock" ? "#eef3fb" : colours[kind];
        s.legend.append(entry);
      }
    }
    s.legend.style.fontSize = Math.min(5 * size.mm, size.width / 25) + "px";
    if (!s.picture) {
      const bytes = recallArtPicture(v.key);
      if (bytes) s.picture = artMapCanvas(bytes);
      else if (v.stored && tools?.store && s.loading !== v.key) {
        s.loading = v.key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.key === v.key && data && decodeArtMap(data)?.key === v.key) {
              s.picture = artMapCanvas(data);
              tools.redraw();
            }
          })
          .catch(() => {})
          .finally(() => {
            if (s.loading === v.key) s.loading = "";
          });
      }
    }
    if (!s.picture) {
      s.field.textContent = "Drawing the map…";
      return;
    }
    if (!s.field.contains(s.canvas)) s.field.replaceChildren(s.canvas);
    const active = v.party.find((p) => p.active);
    s.controller.update({
      areaKey: v.key,
      picture: s.picture,
      viewW: s.field.clientWidth,
      viewH: s.field.clientHeight,
      target: active ?? null,
      holdMs: 4000,
      overlay: ({ ctx, toCanvas, dpr }) => {
        const radius = Math.max(7, Math.min(size.mm * 3.2, size.width / 26)) * dpr;
        function mark(x: number, y: number, text: string, colour: string, hero = false) {
          const p = toCanvas(x, y);
          ctx.beginPath();
          if (hero) ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
          else ctx.rect(p.x - radius * 0.75, p.y - radius * 0.75, radius * 1.5, radius * 1.5);
          ctx.fillStyle = colour;
          ctx.fill();
          ctx.strokeStyle = "#111623";
          ctx.lineWidth = 2 * dpr;
          ctx.stroke();
          ctx.font = "bold " + radius * 1.15 + "px sans-serif";
          ctx.fillStyle = "#101421";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, p.x, p.y);
        }
        for (const p of v.markers) {
          const colour = "colour" in p ? keyColours[p.colour] : colours[p.kind];
          mark(p.x, p.y, p.kind === "Exit" ? "→" : p.kind[0], colour);
        }
        for (const p of v.party) if (!p.active) mark(p.x, p.y, p.name[0], "#f1f5ff", true);
        if (active) mark(active.x, active.y, active.name[0], "#73ead8", true);
      },
    });
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  style,
  panels: [vikings, map],
  observe: async (c) => observer(c.store),
};
