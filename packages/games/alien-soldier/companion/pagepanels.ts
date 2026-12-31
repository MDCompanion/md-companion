import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { knownCode } from "../memory.ts";
import { status, type Status } from "../status.ts";

export interface Views {
  game: Status | null;
}

const css = `
.as { display:flex; flex-direction:column; gap:calc(1.8 * var(--mm)); height:100%; box-sizing:border-box; font-size:calc(6 * var(--mm)); line-height:1.1; color:#e6ecff; }
.as b { color:#fff; font-variant-numeric:tabular-nums; }
.as .line { display:flex; flex-wrap:wrap; justify-content:space-between; gap:.1em .8em; padding:0 .3em; }
.as .weapons { flex:1; display:flex; flex-direction:column; gap:calc(1.4 * var(--mm)); min-height:0; }
.as .weapon { flex:1 0 auto; display:grid; grid-template-columns:4.6em minmax(0,1fr) 3em; column-gap:.5em; align-items:center; padding:.15em .4em; border:2px solid #35428a; border-radius:calc(1.2 * var(--mm)); background:#0c1230; font-size:1.15em; }
.as .weapon.chosen { border-color:#ffb02e; background:#33240a; }
.as .weapon b { text-align:right; }
.as .weapon.low b { color:#ff8a5c; }
.as .bar { height:.62em; background:#26305e; border-radius:.31em; overflow:hidden; }
.as .bar span { display:block; height:100%; background:#6fa4ff; }
.as .low .bar span { background:#ff6a3c; }
.as .boss .bar { flex:1; align-self:center; } .as .boss .bar span { background:#ff9a2e; }
.as .boss { flex-wrap:nowrap; }
.as .burns { color:#ffd23c; }
`;

const bar = (left: number): HTMLElement => {
  const box = el("div", "bar");
  const fill = el("span");
  fill.style.width = left + "%";
  box.append(fill);
  return box;
};
const line = (kind: string, ...parts: HTMLElement[]): HTMLElement => {
  const box = el("div", "line " + kind);
  box.append(...parts);
  return box;
};

const weapons: PagePanel<Views> = {
  id: "weapons",
  title: "Weapons",
  draw(root, { game }, size) {
    let box = root.querySelector<HTMLElement>(".as");
    if (!box) {
      box = el("div", "as");
      root.replaceChildren(box);
    }
    if (drewAlready(box, game, size)) return;
    if (!game) {
      box.replaceChildren(el("div", "", "Start a stage."));
      return;
    }
    const list = el("div", "weapons");
    for (const w of game.weapons) {
      const row = el("div", "weapon" + (w.chosen ? " chosen" : "") + (w.left < 25 ? " low" : ""));
      row.append(el("span", "", w.name), bar(w.left), el("b", "", w.left ? w.left + "%" : "Empty"));
      list.append(row);
    }
    const health = el("span", "", "Health ");
    health.append(el("b", "", `${game.health} of ${game.full}`));
    const dash = game.burns ? el("span", "burns", "Dash burns") : el("span", "", `Dash burns at ${game.full}`);
    const parts = [line("", health, dash), list, line("", el("span", "", game.moving ? "Shoots while moving" : "Stands still to shoot"))];
    if (game.boss !== null) parts.push(line("boss", el("span", "", "Boss"), bar(game.boss), el("b", "", game.boss + "%")));
    box.replaceChildren(...parts);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open({ rom }) {
    const known = rom !== null && knownCode(rom);
    return { observe: (ram) => ({ game: known ? status(ram) : null }) };
  },
  style: css,
  panels: [weapons],
  quick: { panel: "weapons", key: "n", label: "Weapons" },
  follow: ({ game }) => (game ? "weapons" : null),
};
