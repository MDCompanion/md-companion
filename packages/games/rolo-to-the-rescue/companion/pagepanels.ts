import type { PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { el } from "../../shared/dom.ts";
import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { look } from "./panelstyle.ts";
import { CAMERA_X, CAMERA_Y, LAYOUT, LAYOUT_COLUMNS, LAYOUT_ROWS } from "../wideview.ts";

// $1C6C is the play loop and $1E20 its pause screen. The three
// pointers are the same slots that the pause selector checks at $1FCE.
export function status(ram: Uint8Array) {
  const mode = u32(ram, 0xc444);
  if ((mode !== 0x1c6c && mode !== 0x1e20) || mode !== u32(ram, 0xc466) || ram[0xc51d] > 99) return null;
  const score = u32(ram, 0xc52e),
    next = u32(ram, 0xc528);
  if (!next) return null;
  return {
    lives: ram[0xc51d],
    score,
    next,
    remaining: Math.max(0, next - score),
    friends: [0x6402, 0x6406, 0x640a].filter((i) => u32(ram, i) !== 0).length,
  };
}
// The game tests bit 14 before checking a block's collision profile
// ($86DA). These marks include slopes and branches, not their exact shape.
// Stay within the console's view and the completed columns of the ring.
export function ground(ram: Uint8Array) {
  const at = u16(ram, 0xc4e2);
  if (u16(ram, 0xc4e0) !== 65535 || at > 0xffec) return null;
  const left = u16(ram, CAMERA_X) >> 4,
    top = u16(ram, CAMERA_Y) >> 4;
  const x = (u16(ram, at + 12) >> 4) - left,
    y = ((u16(ram, at + 16) - 1) >> 4) - top;
  if (x < 0 || x > 20 || y < 0 || y > 14) return null;
  const rows = Array.from({ length: 15 }, (_, j) => {
    let row = 0;
    for (let i = 0; i < 21; i++) {
      const cell = ((top + j) & (LAYOUT_ROWS - 1)) * LAYOUT_COLUMNS + ((left + i) & 63);
      if (u16(ram, LAYOUT + cell * 2) & 0x4000) row |= 1 << i;
    }
    return row;
  });
  return { x, y, rows };
}
function observe(ram: Uint8Array) {
  const info = status(ram);
  return { info, map: info ? ground(ram) : null };
}
type RoloView = ReturnType<typeof observe> & { gameStyle?: GameStyleView | null };
export function statusRows(info: NonNullable<ReturnType<typeof status>>) {
  return [
    ["Lives", info.lives],
    ["Friends", info.friends],
    ["Score", info.score],
    ["Next life", info.next],
    ["Points to go", info.remaining],
  ] as const;
}
function box(root: HTMLElement) {
  if (!root.firstElementChild) root.append(el("div", "rolo"));
  return root.firstElementChild as HTMLElement;
}
export const pagePanels: PagePanels<RoloView> = {
  oneScreenTabs: { top: true, inset: 68 },
  open() {
    let gameStyle: GameStyleView | null = null;
    return {
      observe: (ram) => ({ ...observe(ram), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  quick: { panel: "map", label: "Map", key: "n" },
  style:
    `
.rolo{font:calc(var(--mm)*4.6)/1.35 system-ui;color:#e9f3df;height:100%;overflow:auto;font-variant-numeric:tabular-nums}
.rolo div{display:flex;justify-content:space-between;gap:1em;padding:.32em 0;border-bottom:1px solid #385451}
.rolo b{color:#ffdc77}
.rolo canvas{display:block;margin:.25em auto}
.rolo small{font-size:.8em;color:#b0d8d5}
` + look.css,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  panels: [
    look.wrap({
      id: "status",
      title: "Status",
      draw(root, { info }, size) {
        const b = box(root);
        if (drewAlready(b, info, size)) return;
        b.replaceChildren();
        if (!info) {
          b.textContent = "Enter a level to see status.";
          return;
        }
        for (const [label, value] of statusRows(info)) {
          const row = el("div", "", label);
          row.append(el("b", "", value.toLocaleString("en-US")));
          b.append(row);
        }
      },
    }),
    look.wrap({
      id: "map",
      title: "Map",
      draw(root, { map }, size) {
        const b = box(root);
        if (drewAlready(b, map, size)) return;
        b.replaceChildren();
        if (!map) {
          b.textContent = "No terrain in this scene.";
          return;
        }
        // The game look's heading and two-line note are taller: more room under the map for them.
        const themed = (root.closest<HTMLElement>(".pp-surface") ?? root).dataset.gsScale,
          c = el("canvas"),
          s = fitSquares(c, 21, 15, { width: size.width, height: size.height - size.mm * (themed ? 21 : 19) }, size.mm, 10);
        b.append(
          el("b", "", "Nearby platforms"),
          c,
          el("small", "", "Gold marks the player. Green shows terrain blocks, including slopes and branches."),
        );
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#132932";
        ctx.fillRect(0, 0, c.width, c.height);
        for (const [y, row] of map.rows.entries())
          for (let x = 0; x < 21; x++)
            if (row & (1 << x)) {
              ctx.fillStyle = "#467964";
              ctx.fillRect(x * s, y * s, s, s);
              ctx.fillStyle = "#9ed59a";
              ctx.fillRect(x * s, y * s, s, Math.ceil(s / 6));
            }
        ctx.fillStyle = "#ffcf59";
        ctx.fillRect(map.x * s, map.y * s, s, s);
      },
    }),
  ],
};
