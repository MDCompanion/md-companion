import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { CAMERA_X, CAMERA_LIMIT_LEFT, CAMERA_LIMIT_RIGHT, LEVEL } from "../wideview.ts";
import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { TRAIL, WIDTH, HEIGHT } from "../trail.ts";
import { look } from "./panelstyle.ts";

/** The level's status and terrain when a level is in play, and the game look its watcher sends (gamestyle.ts). */
type View = ((NonNullable<ReturnType<typeof status>> & { terrain?: number[] }) | { level?: undefined; terrain?: undefined }) & {
  gameStyle?: GameStyleView | null;
};

export function status(ram: Uint8Array) {
  const level = u16(ram, LEVEL),
    left = s16(ram, CAMERA_LIMIT_LEFT),
    right = s16(ram, CAMERA_LIMIT_RIGHT),
    x = s16(ram, CAMERA_X);
  const health = ram[0xd4bc],
    lives = u16(ram, 0xd45a),
    timer = u16(ram, 0xd4ca);
  // The intermission has already set the new level number but can still
  // have the title pan (0..704). Do not report that as travel.
  if (!level || level > 18 || left < 0 || right <= left || right === 704 || x < left || x > right || health > 12) return null;
  return { level, lives, health, timer, position: Math.round((100 * (x - left)) / (right - left)) };
}
const style = `
.taz{display:flex;flex-direction:column;gap:.55em;overflow:auto;height:100%;color:#ffecc4;font:calc(var(--mm)*4)/1.3 system-ui;font-variant-numeric:tabular-nums}
.taz strong{color:#ffbf5c;font-size:1.25em}
.taz .line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.25em}
.taz .track{background:#433135;height:.5em;display:block;flex:none}
.taz .track i{display:block;height:100%;background:#f6aa43}
.taz .track.low i{background:#ff7765}
`;
const panel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, v, size) {
    let b = root.querySelector<HTMLElement>(".taz");
    if (!b) {
      b = el("div", "taz");
      root.replaceChildren(b);
    }
    if (drewAlready(b, v?.level && [v.level, v.health, v.timer, v.position, v.lives], size)) return;
    b.replaceChildren();
    if (!v?.level) {
      b.textContent = "Start a level to see this.";
      return;
    }
    function row(label: string, value: string) {
      const a = el("div", "line");
      a.append(el("span", "", label), el("b", "", value));
      b!.append(a);
    }
    function bar(n: number, low = false) {
      const track = el("span", low ? "track low" : "track"),
        fill = el("i");
      fill.style.width = n + "%";
      track.append(fill);
      b!.append(track);
    }
    b.append(el("strong", "", "Level " + v.level));
    row("Health", v.health + " / 12");
    bar((100 * v.health) / 12, v.health <= 4);
    row("Lives", String(v.lives));
    row("Safety timer", v.timer ? String(v.timer) : "Off");
    row("Camera", v.position + "%");
    bar(v.position);
  },
};
const map: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, v, size) {
    if (!v?.terrain) {
      root.replaceChildren(el("div", "taz", "Waiting for terrain"));
      return;
    }
    let c = root.querySelector<HTMLCanvasElement>("canvas");
    if (!c) {
      c = el("canvas", "taz-map");
      root.replaceChildren(c);
    }
    if (drewAlready(c, v.terrain, size)) return;
    const unit = Math.max(1, Math.floor(Math.min(size.width / WIDTH, size.height / HEIGHT)));
    c.width = WIDTH * unit;
    c.height = HEIGHT * unit;
    const ctx = c.getContext("2d")!;
    const colors = ["#101318", "#2c3c4b", "#8d8378", "#f6c886"];
    for (let i = 0; i < v.terrain.length; i++) {
      ctx.fillStyle = colors[v.terrain[i]];
      ctx.fillRect((i % WIDTH) * unit, Math.floor(i / WIDTH) * unit, unit, unit);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#6effe0";
    ctx.strokeRect(30 * unit, 14 * unit, 40 * unit, 28 * unit);
  },
};
export const pagePanels: PagePanels<View> = {
  open() {
    let level = 0,
      terrain: number[] | undefined,
      gameStyle: GameStyleView | null = null;
    return {
      observe(ram) {
        const v = status(ram);
        return v && level === v.level && terrain ? { ...v, terrain, gameStyle } : v ? { ...v, gameStyle } : { gameStyle };
      },
      event(e) {
        gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (e.kind !== TRAIL) return;
        level = Number(e.fields.level);
        terrain = e.data?.length === WIDTH * HEIGHT ? Array.from(e.data) : undefined;
      },
    };
  },

  oneScreenTabs: {},
  style: style + ".taz-map{display:block;max-width:100%;max-height:100%;margin:auto}" + look.css,
  panels: [look.wrap(panel), look.wrap(map)],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  margin: look.wrap(panel),
  quick: { key: "n", label: "Map", panel: "map" },
};
