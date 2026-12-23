import type { PagePanels, PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import {
  ART_STORE_KEY,
  ART_SCENE_EVENT,
  artPictureFromEvent,
  recallArtPicture,
  rememberArtPicture,
  decodeArtMap,
  pictureViewFromEvent,
  screenRect,
  type PictureView,
} from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { word, level } from "../wideview.ts";

import { u32 } from "../../shared/bytes.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";

// $3F48 reads four packed decimal pairs, highest address first.
function points(r: Uint8Array) {
  let score = 0;
  for (let i = 0xef87; i >= 0xef81; i -= 2) score = score * 100 + 10 * (r[i] >> 4) + (r[i] & 15);
  return score;
}
// $8534 and $85C6. Slot 17 leaves the shop. Other actions have no purchase price.
export function price(r: Uint8Array) {
  const slot = word(r, 0xeee0);
  if (slot >= 17) return null;
  const pos = slot + word(r, 0xf294);
  if (pos >= word(r, 0xf2a2)) return null;
  const id = word(r, 0x894 + pos * 2);
  return id < 0xc0 ? word(r, 0xf8c8 + 10 * id) : null;
}

export function status(r: Uint8Array) {
  const energy = word(r, 0xef3c);
  return {
    cameraX: word(r, 0xea38),
    cameraY: word(r, 0xea3a),
    level: level(r),
    score: points(r),
    carried: [0, 2, 4, 6].filter((i) => word(r, 0xf22e + i) !== 0xffff).length,
    gold: u32(r, 0xf296),
    price: price(r),
    energy: energy > 32767 ? 0 : energy,
    lives: word(r, 0xf1cc),
    x: word(r, 0xf18c) + 16,
    y: word(r, 0xf18e) + 24,
  };
}
// The repeated $22 blocks at the first climb are specific to the City.
export function cityLadders(r: Uint8Array) {
  const result: { x: number; top: number; bottom: number }[] = [];
  if (level(r) !== 1) return result;
  for (let x = 0; x < 128; x++)
    for (let y = 0; y < 64; ) {
      const top = y;
      while (y < 64 && r[0x685e + 128 * y + x] === 0x22) y++;
      if (y - top >= 3) result.push({ x: x * 32 + 16, top: top * 16, bottom: y * 16 });
      y++;
    }
  return result;
}
type View = ReturnType<typeof status> & {
  gameStyle: GameStyleView | null;
  ladders: ReturnType<typeof cityLadders>;
  shop: boolean;
  hintRevision: number;
  key: string;
  stored: boolean;
  screen: ReturnType<typeof screenRect>;
};
const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, v, size) {
    const box = root.querySelector<HTMLElement>(".temple") ?? el("div", "temple ledger");
    if (drewAlready(box, [v.level, v.energy, v.lives, v.score, v.gold, v.carried, v.shop, v.price], size)) return;
    box.replaceChildren();
    root.replaceChildren(box);
    if (v.shop) {
      box.append(el("strong", "", "Shop"), el("div", "", "Gold " + v.gold));
      if (v.price !== null)
        box.append(
          el("div", "", "Price " + v.price),
          el("b", "", v.price > v.gold ? "Need " + (v.price - v.gold) : "Left " + (v.gold - v.price)),
        );
      return;
    }
    if (!v.level) {
      box.textContent = "Start a level to see this.";
      return;
    }
    const meter = el("progress");
    meter.max = 24;
    meter.value = v.energy;
    box.append(
      el("strong", "", "Level " + v.level),
      el("div", "", "Energy " + v.energy + " / 24"),
      meter,
      el("div", "", "Spare lives " + v.lives),
      el("div", "", "Score " + v.score),
      el("b", "", "Gold " + v.gold),
      el("div", "", "Carried " + v.carried + " / 4"),
    );
  },
};
// Puzzle hints in our words from TheSpelunker's Genesis guide, section III and appendix IV.
export const hints = [
  [
    "Take the gold key up the ladder to the exit.",
    "Return a pot to the stores. Look for a second pot for a bonus.",
    "Save lightning for the guardian.",
  ],
  [
    "Give the thieves time to carry things to you.",
    "Bring the chalices to the ship room to reveal a key.",
    "Mend the mosaic and find the candle. Reset the levers for the cross.",
  ],
  [
    "Use the mace to reach the gold key. Bomb the traps.",
    "Get to the top at full energy for a key.",
    "Pull the right lever early. Take the vessels up with you.",
  ],
  [
    "Use the first switch twice. Search the trap room for the key.",
    "Bring all three tools to the hidden study for the alchemist’s key.",
    "Let the thief fetch the key from the spikes. Use the switch twice for the left door.",
  ],
];
const goals: PagePanel<View> = {
  id: "goals",
  title: "Goals",
  draw(root, v) {
    const box = root.querySelector<HTMLElement>(".godsGoals") ?? el("div", "temple ledger godsGoals");
    const revision = v.level + "/" + v.hintRevision;
    if (box.dataset.revision === revision) return;
    box.dataset.revision = revision;
    box.replaceChildren();
    if (box.parentElement !== root) root.replaceChildren(box);
    if (!v.level) {
      box.textContent = "Start a level to see this.";
      return;
    }

    const tips = hints[v.level - 1];
    const heading = el("strong", "", "Choose a world for a hint");
    const worlds = el("div", "godsWorlds");
    const clues = el("div", "godsClues");
    const replay = el("button", "godsGoalButton", "Show all for replay");
    replay.type = "button";
    replay.setAttribute("aria-expanded", "false");
    const buttons = tips.map((_, index) => {
      const button = el("button", "godsGoalButton", "World " + v.level + "-" + (index + 1));
      button.type = "button";
      button.setAttribute("aria-expanded", "false");
      worlds.append(button);
      return button;
    });

    const reveal = (selection: number | "all" | null) => {
      clues.replaceChildren();
      heading.hidden = worlds.hidden = selection === "all";
      for (const [index, button] of buttons.entries()) {
        button.setAttribute("aria-expanded", String(selection === index));
        if (selection === index || selection === "all")
          clues.append(el("strong", "", button.textContent!), el("div", "godsClue", tips[index]));
      }
      replay.setAttribute("aria-expanded", String(selection === "all"));
      replay.textContent = selection === "all" ? "Hide replay hints" : "Show all for replay";
    };
    buttons.forEach((button, index) => {
      button.onclick = () => reveal(button.getAttribute("aria-expanded") === "true" ? null : index);
    });
    replay.onclick = () => reveal(replay.getAttribute("aria-expanded") === "true" ? null : "all");
    box.append(heading, worlds, replay, clues);
  },
};
const maps = new WeakMap<HTMLElement, { viewport: ArtMapCanvas; pic: HTMLCanvasElement; key: string }>();
let fetching = "";
const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, v, size, tools) {
    if (!v.key) {
      root.textContent = v.level ? "Loading map" : "Start a level to see this.";
      maps.delete(root);
      return;
    }
    let map = maps.get(root);
    if (map?.key !== v.key || !root.querySelector("canvas")) {
      const bytes = recallArtPicture(v.key);
      if (!bytes && v.stored && tools?.store && fetching !== v.key) {
        fetching = v.key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((b) => {
            if (b && decodeArtMap(b)?.key === v.key) {
              rememberArtPicture(v.key, b);
              tools.redraw();
            }
          })
          .catch(() => {})
          .finally(() => {
            if (fetching === v.key) fetching = "";
          });
      }
      const pic = bytes && artMapCanvas(bytes);
      if (!pic) {
        root.textContent = "Loading map";
        return;
      }
      const canvas = el("canvas");
      canvas.style.display = "block";
      const key = el("div", "map-key");
      key.append(el("span", "", "● Hero"), el("span", "", "□ View"));
      if (v.ladders.length) {
        const rung = el("span", "", "H Ladder");
        rung.style.color = "#70edff";
        key.append(rung);
      }
      key.style.cssText = "display:flex;justify-content:space-evenly;align-items:center";
      key.firstElementChild!.setAttribute("style", "color:#ffe082");
      root.replaceChildren(canvas, key);
      map = { key: v.key, pic, viewport: new ArtMapCanvas(canvas, "fit") };
      maps.set(root, map);
    }
    map.viewport.update({
      picture: map.pic,
      areaKey: v.key,
      viewW: size.width,
      viewH: Math.max(1, size.height - Math.ceil(8 * size.mm)),
      pixelAspect: v.screen.pixelAspect,
      target: { x: v.x, y: v.y },
      overlay: ({ ctx, toCanvas, dpr }) => {
        const { x, y, width, height } = v.screen;
        const a = toCanvas(Math.max(0, x), Math.max(0, y)),
          b = toCanvas(Math.min(4096, x + width), Math.min(1024, y + height));
        ctx.lineWidth = 2 * dpr;
        ctx.strokeStyle = "white";
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        for (const ladder of v.ladders) {
          const t = toCanvas(ladder.x, ladder.top),
            b = toCanvas(ladder.x, ladder.bottom);
          ctx.strokeStyle = "#70edff";
          ctx.beginPath();
          for (const side of [-3, 3]) {
            ctx.moveTo(t.x + side * dpr, t.y);
            ctx.lineTo(b.x + side * dpr, b.y);
          }
          for (let h = t.y + 2 * dpr; h < b.y; h += 5 * dpr) {
            ctx.moveTo(t.x - 3 * dpr, h);
            ctx.lineTo(t.x + 3 * dpr, h);
          }
          ctx.stroke();
        }
        const pt = toCanvas(v.x, v.y);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 8 * dpr, 0, 2 * Math.PI);
        ctx.lineWidth = 3 * dpr;
        ctx.strokeStyle = "black";
        ctx.stroke();
        ctx.fillStyle = "#ffe082";
        ctx.fill();
      },
    });
  },
};
export const pagePanels: PagePanels<View> = {
  oneScreenTabs: { top: true },
  quick: { panel: "map", label: "Map", key: "n" },
  panels: [statusPanel, mapPanel, goals].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  margin: look.wrap(statusPanel),
  style:
    look.css +
    `.map-key{height:calc(8 * var(--mm));font-size:calc(4 * var(--mm));color:white}.temple{display:grid;gap:calc(2 * var(--mm));font-size:calc(5 * var(--mm));font-variant-numeric:tabular-nums}.temple strong{color:#ffe082}.temple progress{accent-color:#eeb552;width:100%;max-width:18em}
    .godsWorlds{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9em),1fr));gap:calc(2 * var(--mm))}
    .godsGoalButton{min-height:max(40px,calc(12 * var(--mm)));font:inherit;color:inherit;background:#292b38;border:1px solid #8c8291;border-radius:4px;padding:calc(1 * var(--mm));white-space:normal;cursor:pointer}
    .godsGoalButton[aria-expanded=true]{outline:2px solid currentColor;outline-offset:-3px}
    .godsGoals [hidden]{display:none}.godsClues{display:grid;gap:calc(2 * var(--mm));overflow-wrap:anywhere}`,
  async observe({ store }) {
    let area = "",
      key = "",
      stored = "",
      scene = "";
    let ladders: ReturnType<typeof cityLadders> = [];
    let gameStyle: GameStyleView | null = null,
      shop = false;
    let hintRevision = 0;
    let picture: PictureView | null = null;
    let state = status(new Uint8Array(65536));
    return {
      take(_frame, ram, events) {
        const nextState = ram ? status(ram) : state;
        if (nextState.level !== state.level || events.some((ev) => ev.kind === "jump")) hintRevision++;
        state = nextState;
        for (const ev of events) {
          gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
          if (ev.kind === "gods_shop") shop = ev.fields.on === "1";
          picture = pictureViewFromEvent(ev) ?? picture;
          if (ev.kind === ART_SCENE_EVENT) scene = ev.fields.on === "1" ? ev.fields.key : "";
          const pic = artPictureFromEvent(ev);
          if (!pic) continue;
          area = ev.fields.areaKey;
          ladders = ram ? cityLadders(ram) : [];
          key = pic.key;
          rememberArtPicture(key, pic.bytes);
          void store
            .set(ART_STORE_KEY, pic.bytes)
            .then(() => {
              stored = pic.key;
            })
            .catch(() => {});
        }
      },
      views() {
        const on = scene === "gods-" + state.level;
        const screen = screenRect(state.cameraX, state.cameraY, picture);
        // The bottom four window rows cover the counters, outside the playfield.
        screen.height -= 32;
        return {
          ...state,
          gameStyle,
          ladders,
          shop,
          hintRevision,
          screen,
          level: on ? state.level : 0,
          key: on && area === scene ? key : "",
          stored: !!key && stored === key,
        };
      },
    };
  },
};
