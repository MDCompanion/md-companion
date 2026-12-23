import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { METER } from "../gamestyle.ts";
import { status } from "../status.ts";
import type { Status } from "../status.ts";
import { look } from "./panelstyle.ts";

const css = `
.cv { display:grid; align-content:start; gap:.32em; font-size:calc(4.6 * var(--mm)); line-height:1.34; }
.cv h3 { margin:0 0 .15em; color:#e5c691; font-size:1.25em; line-height:1.4; }
.cv .stat { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 .65em; justify-content:space-between; }
.cv b { font-variant-numeric:tabular-nums; }
.cv .meter { --fill:#e16a60; --empty:#58606c; display:grid; grid-template-columns:repeat(20,1fr); gap:3px; height:.56em; }
.cv .meter i { background:var(--fill); }
.cv .meter i.empty { background:transparent; box-shadow:inset 0 0 0 1px var(--empty); }
.cv.narrow { gap:.32em; }
.cv.narrow .stat { flex-direction:column; }
.cv.narrow .meter { gap:1px; }
`;

export function rows(s: Status): [string, string, number?][] {
  return [
    ["Stage", s.stage + "-" + s.area],
    ["Health", s.health + " / 80", Math.ceil(s.health / 4)],
    ["Enemy", s.enemy + " / 20", s.enemy],
    ["Special", s.special],
    ["Jewels", String(s.jewels)],
    ["Lives", String(s.lives)],
    ["Score", String(s.score)],
  ];
}

const panel: PagePanel<Status> = {
  id: "status",
  title: "Status",
  draw(root, view, size) {
    let box = root.querySelector<HTMLElement>(".cv");
    if (!box) {
      box = el("div", "cv");
      root.replaceChildren(box);
    }
    if (drewAlready(box, view, size)) return;
    box.classList.toggle("narrow", size.width / size.mm < 55);
    box.replaceChildren(el("h3", "", view.on ? view.character : "Outside a stage"));
    if (!view.on) return;
    for (const [name, value, bars] of rows(view)) {
      const line = el("div", "stat");
      line.append(el("span", "", name), el("b", "", value));
      box.append(line);
      if (bars !== undefined) {
        const meter = el("div", "meter");
        for (let i = 0; i < 20; i++) meter.append(el("i", i < bars ? "" : "empty"));
        box.append(meter);
      }
    }
  },
};

export const pagePanels: PagePanels<Status> = {
  oneScreenTabs: {},
  open() {
    let style: GameStyleView | null = null;
    let enemy = 0;
    return {
      event(ev) {
        style = gameStyleFromEvent(ev) ?? style;
        if (ev.kind === METER) enemy = Number(ev.fields.enemy);
      },
      observe: (ram) => status(ram, enemy, style),
    };
  },
  style: css + look.css,
  panels: [look.wrap(panel)],
  margin: panel,
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
