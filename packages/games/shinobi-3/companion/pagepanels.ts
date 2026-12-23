import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";
import type { PagePanel, PagePanels, PanelLogic } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { follow, type View } from "../status.ts";
const style = `
.shi{display:flex;flex-direction:column;height:100%;gap:.55em;overflow:auto;font:calc(4 * var(--mm))/1.3 system-ui;color:#e6eeff;font-variant-numeric:tabular-nums}
.shi strong{font-size:1.25em;color:#ffcd75}
.shi .row{display:flex;justify-content:space-between;gap:.3em;flex-wrap:wrap;border-bottom:1px solid #3a485d}
.shi .meter{height:.55em;background:#293344;flex:none}
.shi .meter i{display:block;height:100%;background:#7ed3c6}
.shi .key{display:flex;gap:.45em 1.2em;flex-wrap:wrap;align-items:center}
.shi .key span::before{content:"";display:inline-block;width:.6em;height:.6em;margin-right:.35em;box-sizing:border-box}
.shi .here::before{border:.1em solid white;border-radius:50%}
.shi .hurt::before{background:#ff8678}
.shi .camera::before{border:.08em solid #91a3b6}
.shi canvas{width:100%;height:auto;min-height:0;object-fit:contain;flex:0 1 auto}
`;
function box(root: HTMLElement) {
  let b = root.querySelector<HTMLElement>(".shi");
  if (!b) {
    b = el("div", "shi");
    root.replaceChildren(b);
  }
  return b;
}
const panel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, { stats: s }, size) {
    const b = box(root);
    if (drewAlready(b, s, size)) return;
    if (!s) {
      b.textContent = "Waiting for a round";
      return;
    }
    function row(name: string, value: number | string) {
      const r = el("div", "row");
      r.append(el("span", "", name), el("b", "", String(value)));
      return r;
    }
    const bar = el("div", "meter"),
      fill = el("i");
    fill.style.width = (100 * s.health) / s.max + "%";
    if (4 * s.health <= s.max) fill.style.background = "#ff8678";
    bar.append(fill);
    b.replaceChildren(
      el("strong", "", "Round " + s.round),
      row("Health", s.health + " / " + s.max),
      bar,
      row("Lives left", s.lives),
      row("Shuriken", s.stars),
      row("Ninjitsu", s.magic),
    );
  },
};
export function drawTrail(c: CanvasRenderingContext2D, { trail, camera, ground }: View) {
  if (!camera || !trail.length) return;
  c.fillStyle = "#0c1422";
  c.fillRect(0, 0, 640, 448);
  if (ground) {
    const { cells, x, y } = ground;
    for (let i = 0; i < 39 * 24; i++) {
      if (!cells[i + 2]) continue;
      c.fillStyle = cells[i + 2] === 1 ? "#334860" : "#516784";
      c.fillRect(160 + x - camera.x + cells[0] + (i % 39) * 8, 112 + y - camera.y + cells[1] + Math.floor(i / 39) * 8, 8, 8);
    }
  }
  c.strokeStyle = "#91a3b6";
  c.lineWidth = 3;
  c.strokeRect(160, 112, 320, 224);
  const x = (n: number) => n - camera.x + 160,
    y = (n: number) => n - camera.y + 112;
  c.beginPath();
  for (const p of trail) c.lineTo(x(p.x), y(p.y));
  c.lineWidth = 4;
  c.strokeStyle = "#7ed3c6";
  c.stroke();
  c.fillStyle = "#ff8678";
  for (const p of trail) if (p.hit) c.fillRect(x(p.x) - 6, y(p.y) - 6, 12, 12);
  const here = trail.at(-1)!;
  c.beginPath();
  c.arc(x(here.x), y(here.y), 9, 0, Math.PI * 2);
  c.strokeStyle = "#ffffff";
  c.stroke();
}
const trail: PagePanel<View> = {
  id: "trail",
  title: "Trail",
  draw(root, v, size) {
    const b = box(root);
    if (drewAlready(b, [v.trail, v.camera, v.ground], size)) return;
    if (!v.camera) {
      b.textContent = "The movement trail is available in round one, through the lift in round two and on the round four surfboard.";
      return;
    }
    let canvas = b.querySelector("canvas");
    if (!canvas) {
      canvas = el("canvas");
      canvas.width = 640;
      canvas.height = 448;
      const key = el("div", "key");
      key.append(el("span", "here", "You"), el("span", "hurt", "Health lost"), el("span", "camera", "Console view"));
      b.replaceChildren(el("strong", "", "Movement trail"), canvas, key);
    }
    drawTrail(canvas.getContext("2d")!, v);
  },
};

type PanelsView = View & { gameStyle?: GameStyleView | null };
export function open(): PanelLogic<PanelsView> {
  let ground: View["ground"],
    section = -1;
  const read = follow();
  let gameStyle: GameStyleView | null = null;
  return {
    event(ev) {
      if (ev.kind === "shinobi-ground" && ev.data?.length === 2 + 39 * 24) {
        section = Number(ev.fields.section);
        ground = { x: Number(ev.fields.x), y: Number(ev.fields.y), cells: Uint8Array.from(ev.data) };
      } else gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe(ram, frame = 0) {
      const v = read(ram, frame);
      if (
        !v.camera ||
        v.stats?.round !== 1 ||
        ram[0x37a8] !== section ||
        (ground && (Math.abs(ground.x - v.camera.x) > 48 || Math.abs(ground.y - v.camera.y) > 48))
      )
        ground = undefined;
      return { ...v, ground, gameStyle };
    },
  };
}
export const pagePanels: PagePanels<PanelsView> = {
  open,
  style: style + look.css,
  oneScreenTabs: {},
  panels: [panel, trail].map((p) => look.wrap(p)),
  margin: panel,
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
