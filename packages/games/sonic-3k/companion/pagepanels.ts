import type { PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { u16 } from "../../shared/bytes.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { ringPieces } from "../rings.ts";
import { GAME_MODE, MODE_LEVEL, ZONE, OBJECTS, LAYOUT, blockAt } from "../wideview.ts";
import { look } from "./panelstyle.ts";

// skdisasm: Current_zone_and_act, Life_count, Ring_count and Timer.
// Use the upper flags of each block. In Hydrocity even the open water has painted tiles.
const W = 120,
  H = 64;
export function readAct(ram: Uint8Array, rom: Uint8Array | null) {
  if (ram[GAME_MODE] !== MODE_LEVEL || !u16(ram, LAYOUT) || !u16(ram, LAYOUT + 4) || ram[ZONE + 1] > 1 || !u16(ram, OBJECTS.base + 2))
    return null;
  const x = u16(ram, OBJECTS.base + OBJECTS.xAt),
    y = u16(ram, OBJECTS.base + OBJECTS.yAt);
  const left = (x >> 3) - W / 2,
    top = (y >> 3) - H / 2;
  const rows: string[] = [];
  for (let j = 0; j < H; j++) {
    let line = "";
    for (let i = 0; i < W; i++) line += (blockAt(ram, 0, left + i, top + j) ?? 0) & 0xf000 ? "1" : "0";
    rows.push(line);
  }
  const dots = rom
    ? ringPieces({ ram, rom })
        .map((p) => ({ x: p.worldX / 8 - left, y: p.worldY / 8 - top }))
        .filter((p) => p.x >= 0 && p.x < W && p.y >= 0 && p.y < H)
    : [];
  // Title cards checked by bot/cards.ts. Sound Test calls both $16
  // rows Lava Reef, but the second opens Hidden Palace.
  const zone =
    [
      "Angel Island",
      "Hydrocity",
      "Marble Garden",
      "Carnival Night",
      "Flying Battery",
      "IceCap",
      "Launch Base",
      "Mushroom Hill",
      "Sandopolis",
      "Lava Reef",
      "Sky Sanctuary",
      "Death Egg",
    ][ram[ZONE]] ?? "Zone $" + ram[ZONE].toString(16).toUpperCase();
  return {
    place:
      ram[ZONE] === 0x16
        ? ram[ZONE + 1] === 1
          ? "Hidden Palace"
          : "Lava Reef · Act 2"
        : ram[ZONE] === 10
          ? zone
          : zone + " · Act " + (ram[ZONE + 1] + 1),
    lives: ram[0xfe12],
    rings: u16(ram, 0xfe20),
    time: ram[0xfe23] + ":" + String(ram[0xfe24]).padStart(2, "0"),
    rows,
    dots,
    hero: { x: x / 8 - left, y: y / 8 - top },
  };
}
type View = ReturnType<typeof readAct>;
/** The act (null outside one) and the game look its watcher sends (gamestyle.ts). */
export type PanelView = { act: View; gameStyle: GameStyleView | null };
export const pagePanels: PagePanels<PanelView> = {
  oneScreenTabs: {},
  open({ rom }) {
    let gameStyle: GameStyleView | null = null;
    return {
      observe: (ram) => ({ act: readAct(ram, rom), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  style:
    `
 .s3status {height:100%;overflow:auto;color:#eef6ff;font:600 calc(4 * var(--mm))/1.3 system-ui;text-align:center;}
 .s3status h2{font-size:1.15em;margin:.4em 0}
 .s3status .numbers {display:grid;grid-template-columns:repeat(3,1fr);gap:.3em;margin:.45em 0}
 .s3status .numbers div{background:#132852;padding:.3em;border-bottom:.1em solid #478dea}
 .s3status b {display:block;font-size:1.3em;color:#ffda58}
 .s3status .empty b {color:#ff867c}
 .s3status canvas {display:block;margin:.4em auto;max-width:100%;height:auto}
 .s3status .key{font-size:calc(3.3 * var(--mm));color:#adcae9}
 ` + look.css,
  panels: [
    look.wrap({
      id: "status",
      title: "Status",
      draw(root, pv, size) {
        const v = pv.act;
        let box = root.querySelector<HTMLElement>(".s3status");
        if (!box) {
          box = el("div", "s3status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, v, size)) return;
        if (!v) {
          box.textContent = "Start an act to see its map and counters.";
          return;
        }
        const numbers = el("div", "numbers");
        for (const [label, n] of [
          ["Rings", v.rings],
          ["Time", v.time],
          ["Lives", v.lives],
        ] as const) {
          const cell = el("div", n === 0 ? "empty" : "", label);
          cell.append(el("b", "", String(n)));
          numbers.append(cell);
        }
        const canvas = el("canvas");
        const unit = fitSquares(canvas, W, H, { width: size.width, height: Math.max(H, size.height - 36 * size.mm) }, size.mm);
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#06152d";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#356a99";
        v.rows.forEach((line, y) => {
          for (let x = 0; x < W; x++) if (line[x] === "1") ctx.fillRect(x * unit, y * unit, unit, unit);
        });
        const dot = (x: number, y: number, color: string, radius: number) => {
          ctx.beginPath();
          ctx.arc(x * unit, y * unit, Math.max(2, unit * radius), 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = "#051228";
          ctx.lineWidth = Math.max(1, unit * 0.2);
          ctx.stroke();
        };
        for (const p of v.dots) dot(p.x, p.y, "#ffda58", 0.85);
        dot(v.hero.x, v.hero.y, "#ffffff", 1.65);
        // No middle dot: the game font has none, but it has a colon.
        box.replaceChildren(
          el("h2", "", v.place.replace(" · ", " ")),
          numbers,
          canvas,
          el("div", "key", "White: You     Gold: Rings     Blue: Terrain"),
        );
      },
    }),
  ],
};
