import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { types } from "../buttons.ts";
import { status, type Status } from "../status.ts";

export interface Views {
  game: Status | null;
  /** The player asked to see the repairs and weapons lying in the stage. */
  show: boolean;
}
const KEPT = "finds.json";

const css = `
.rx { display:flex; flex-direction:column; gap:calc(1.6 * var(--mm)); height:100%; box-sizing:border-box; font-size:calc(5.4 * var(--mm)); line-height:1.12; color:#fff; }
.rx .gauges { flex:none; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:calc(1 * var(--mm)) .9em; padding:0 .3em; }
.rx .gauge { display:grid; grid-template-columns:3.6em minmax(0,1fr) 2.7em; column-gap:.4em; align-items:center; white-space:nowrap; }
.rx b { text-align:right; font-variant-numeric:tabular-nums; }
.rx .bar { height:.6em; background:#22314a; border-radius:.3em; overflow:hidden; }
.rx .bar span { display:block; height:100%; background:#ffe95e; }
.rx .power .bar span { background:#42e08a; } .rx .flight .bar span { background:#6fb4ff; }
.rx .low b { color:#ff9a7a; } .rx .low .bar span { background:#ff6a3c; }
.rx .weapons { flex:1; min-height:0; overflow:auto; display:flex; flex-direction:column; gap:calc(1 * var(--mm)); }
.rx .weapon { flex:1 0 auto; max-height:3.2em; display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:.6em; align-items:center; padding:.12em .5em; border:2px solid #3d5c96; border-radius:calc(1.2 * var(--mm)); background:#0d1a33; }
.rx .weapon.chosen { border-color:#ffb02e; background:#3a2608; }
.rx .weapon em { font-style:normal; color:#b9d4ff; }
.rx .weapon.short b { color:#ff9a7a; }
.rx .foot { flex:none; display:flex; align-items:center; justify-content:space-between; gap:.6em; padding:0 .3em; min-height:calc(12 * var(--mm)); }
.rx button { flex:none; min-height:calc(12 * var(--mm)); padding:0 .8em; font:inherit; font-weight:bold; color:#fff; background:#1d3f7a; border:2px solid #9fc4ff; border-radius:.4em; }
.rx button.on { background:#1c4a2c; border-color:#5dff8a; }
.rx .finds { flex:none; display:grid; grid-template-columns:auto minmax(0,1fr); gap:.1em 1em; padding:0 .3em; }
.rx .finds span { color:#ffe25b; }
`;

const gauge = (kind: string, name: string, now: number): HTMLElement => {
  const box = el("div", `gauge ${kind}${now < 25 ? " low" : ""}`);
  const bar = el("div", "bar");
  const fill = el("span");
  fill.style.width = `${now}%`;
  bar.append(fill);
  box.append(el("span", "", name), bar, el("b", "", `${now}%`));
  return box;
};

const weapons: PagePanel<Views> = {
  id: "weapons",
  title: "Weapons",
  draw(root, view, size, tools) {
    let box = root.querySelector<HTMLElement>(".rx");
    if (!box) {
      box = el("div", "rx");
      root.replaceChildren(box);
    }
    if (drewAlready(box, view, size)) return;
    const { game, show } = view;
    if (!game) {
      box.replaceChildren(el("div", "", "Start a stage."));
      return;
    }
    const gauges = el("div", "gauges");
    gauges.append(gauge("", "Health", game.health));
    if (game.bike !== null) gauges.append(gauge("", "Bike", game.bike));
    gauges.append(gauge("power", "Power", game.power), gauge("flight", "Flight", game.flight));
    const list = el("div", "weapons");
    for (const w of game.weapons) {
      const row = el("div", `weapon${w.chosen ? " chosen" : ""}${w.ready ? "" : " short"}`);
      const what = el("span", "", w.name + " ");
      what.append(el("em", "", w.does));
      row.append(what, el("b", "", w.left));
      list.append(row);
    }
    const foot = el("div", "foot");
    const button = el("button", show ? "on" : "", show ? "Hide what lies here" : "Show what lies here");
    button.addEventListener("click", () => tools?.act({ show: !show }));
    foot.append(
      el("span", "", game.joined ? "Weapons can be changed now" : `Get into the ${game.bike === null ? "craft" : "bike"} to change`),
      button,
    );
    const parts = [gauges, list, foot];
    if (show) {
      const finds = el("div", "finds");
      for (const f of game.finds) finds.append(el("div", "", f.what), el("span", "", f.where));
      if (!game.finds.length) finds.append(el("div", "", "No repairs or weapons left in this stage."));
      parts.push(finds);
    }
    box.replaceChildren(...parts);
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open({ rom, kept, keep }) {
    const known = rom !== null && types(rom) !== null;
    let show = kept[KEPT] === true;
    return {
      observe: (ram) => ({ game: known ? status(ram) : null, show }),
      act(action) {
        show = (action as { show?: unknown }).show === true;
        keep(KEPT, show);
      },
    };
  },
  style: css,
  panels: [weapons],
  quick: { panel: "weapons", key: "n", label: "Weapons" },
  follow: ({ game }) => (game ? "weapons" : null),
};
