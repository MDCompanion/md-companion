// The same party records as the PC column, plus the game's own survey.
import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { u16 } from "../../shared/bytes.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { ATTRIBUTE_NAMES, partyView, DUNGEON_X, DUNGEON_Y, DUNGEON_FACING, PARTY } from "../panels.ts";
import { overhead } from "../wideview.ts";
import { look } from "./panelstyle.ts";

export function survey(ram: Uint8Array) {
  const word = (i: number) => u16(ram, i);
  if (overhead(ram)) {
    // The body is at +8..15. Use only the inner 27 whole cells of the 224-pixel view.
    const left = (word(0x8648) + 7) >> 3,
      top = (word(0x864a) + 7) >> 3;
    const x = ((word(PARTY + 32) + 12) >> 3) - left,
      y = ((word(PARTY + 34) + 12) >> 3) - top;
    if (x < 0 || x >= 27 || y < 0 || y >= 27) return null;
    const cells = Array.from({ length: 27 * 27 }, (_, i) =>
      word(0x7000 + 2 * (((top + Math.floor(i / 27)) & 31) * 64 + ((left + (i % 27)) & 63))) & 0x8000 ? 0 : 16,
    );
    return { width: 27, height: 27, x, y, cells, facing: -1 };
  }
  // The game's automap ($11C62..$11D4C). Bit 4 is discovered floor.
  // The low digit in base three is the north edge, the next is west.
  // East and south are kept on the neighbouring square, even across a seam.
  const width = word(0xe22e),
    height = word(0xe230),
    x = word(DUNGEON_X) >> 3,
    y = word(DUNGEON_Y) >> 3;
  if (word(0xc6ca) !== 0xe234 || x >= width || y >= height || 0xcfde + 2 * width * height > DUNGEON_X) return null;
  const cells = Array.from({ length: width * height }, (_, i) => word(0xcfde + i * 2));
  if (!(cells[y * width + x] & 16) || cells.some((c) => c > 24 || (c & 15) > 8)) return null;
  return { width, height, x, y, cells, facing: word(DUNGEON_FACING) & 3 };
}
export function observe(ram: Uint8Array) {
  const party = partyView(ram);
  return { party, map: party.length ? survey(ram) : null };
}
type Views = ReturnType<typeof observe> & { gameStyle?: GameStyleView | null };
export function drawMap(ctx: CanvasRenderingContext2D, map: NonNullable<Views["map"]>, s: number) {
  const { width: w, height: h, cells, facing, x, y } = map;
  ctx.fillStyle = "#101620";
  ctx.fillRect(0, 0, w * s, h * s);
  for (let i = 0; i < cells.length; i++) {
    if (!(cells[i] & 16)) continue;
    const col = i % w,
      row = Math.floor(i / w),
      px = col * s,
      py = row * s;
    ctx.fillStyle = "#486568";
    ctx.fillRect(px, py, s, s);
    const edge = (kind: number, dx: number, dy: number, vertical: boolean) => {
      if (!kind) return;
      const t = Math.max(1, Math.round(s / 8));
      ctx.fillStyle = kind === 2 ? "#efab50" : "#efe4c7";
      ctx.fillRect(px + dx * (s - t), py + dy * (s - t), vertical ? t : s, vertical ? s : t);
    };
    const here = cells[i] & 15;
    edge(here % 3, 0, 0, false);
    edge(Math.floor(here / 3), 0, 0, true);
    edge((cells[(i + w) % cells.length] & 15) % 3, 0, 1, false);
    edge(Math.floor((cells[row * w + ((col + 1) % w)] & 15) / 3), 1, 0, true);
  }
  ctx.save();
  ctx.translate((x + 0.5) * s, (y + 0.5) * s);
  ctx.fillStyle = "#ffdc62";
  if (facing < 0) ctx.fillRect(-s * 0.44, -s * 0.44, s * 0.88, s * 0.88);
  else {
    ctx.rotate((facing * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(0, -0.46 * s);
    ctx.lineTo(0.39 * s, 0.38 * s);
    ctx.lineTo(0, 0.2 * s);
    ctx.lineTo(-0.39 * s, 0.38 * s);
    ctx.fill();
  }
  ctx.restore();
}
function box(root: HTMLElement) {
  if (!root.firstElementChild) root.append(el("div", "wotes"));
  return root.firstElementChild as HTMLElement;
}
export const pagePanels: PagePanels<Views> = {
  open() {
    let gameStyle: GameStyleView | null = null;
    return {
      observe: (ram) => ({ ...observe(ram), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  oneScreenTabs: { side: "left" },
  quick: { panel: "map", label: "Map", key: "n" },
  style:
    `
.wotes{font:calc(4 * var(--mm)) / 1.28 system-ui;color:#f1e6ce;overflow:auto;height:100%;font-variant-numeric:tabular-nums}
.wotes section{border-bottom:1px solid #475664;padding:.35em 0}
.wotes b{color:#ffdc83}
.wotes small{display:block;font-size:.85em;color:#bbd6dc}
.wotes i{display:block;height:.23em;background:#67c19f;margin:.18em 0}
.wotes i.low{background:#fc886a}
.wotes canvas{display:block;margin:.4em auto}
` + look.css,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  panels: (
    [
      {
        id: "party",
        title: "Party",
        draw(root, { party }, size) {
          const b = box(root);
          if (drewAlready(b, party, size)) return;
          b.replaceChildren();
          if (!party.length) b.textContent = "Choose a party to begin.";
          for (const m of party) {
            const row = el("section"),
              bar = el("i");
            bar.style.width = Math.min(100, (100 * m.hp) / m.hpMax) + "%";
            if (m.hp * 3 <= m.hpMax) bar.className = "low";
            row.append(
              el("b", "", m.name + " · " + m.job + " " + m.level),
              "   HP " + m.hp + "/" + m.hpMax,
              bar,
              el(
                "small",
                "",
                "XP " +
                  m.experience +
                  "    ·    Gold " +
                  m.gold +
                  "    ·    " +
                  m.attributes.map((v, i) => ATTRIBUTE_NAMES[i] + " " + v).join("  "),
              ),
            );
            b.append(row);
          }
        },
      },
      {
        id: "map",
        title: "Map",
        draw(root, { map }, size) {
          const b = box(root);
          if (drewAlready(b, map, size)) return;
          b.replaceChildren();
          if (!map) {
            b.textContent = "No map in this scene.";
            return;
          }
          const canvas = el("canvas"),
            s = fitSquares(canvas, map.width, map.height, { width: size.width, height: size.height - 23 * size.mm }, size.mm, 10);
          b.append(
            el(
              "b",
              "",
              map.facing < 0
                ? "Nearby ground"
                : "Dungeon   ·   " + ["North", "East", "South", "West"][map.facing] + "   ·   " + map.x + ", " + map.y,
            ),
            canvas,
            el(
              "small",
              "",
              map.facing < 0
                ? "Gold marks the leader. Green ground is open terrain."
                : "Gold points ahead. Green marks discovered floor, ivory marks walls and amber marks special edges.",
            ),
          );
          drawMap(canvas.getContext("2d")!, map, s);
        },
      },
    ] satisfies PagePanel<Views>[]
  ).map((p) => look.wrap(p)),
};
