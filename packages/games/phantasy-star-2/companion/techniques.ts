import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { PanelViews } from "../panels.ts";

export const TECH_STYLE = `
.ps2-tech{display:grid;align-content:start;gap:calc(var(--mm)*3);overflow:auto;height:100%;font-size:calc(var(--mm)*4.4);line-height:1.4;overflow-wrap:anywhere}
.ps2-tech .spell,.ps2-tech .patient{display:flex;align-items:center;justify-content:space-between;gap:var(--mm);flex-wrap:wrap}
.ps2-tech .spell{font-size:1.2em;color:#ffdc72}
.ps2-tech .price{padding-block:calc(var(--mm)*2);border-block:2px solid currentColor}
.ps2-tech .gain{color:#80ffce}
.ps2-tech .warning{color:#ffbb8a}
`;
export const techniquePanel: PagePanel<PanelViews> = {
  id: "technique",
  title: "Technique",
  draw(root, { technique: t }, size) {
    if (!t) {
      root.replaceChildren();
      return;
    }
    const box = root.querySelector<HTMLElement>(".ps2-tech") ?? el("div", "ps2-tech");
    if (drewAlready(box, t, size)) return;
    const title = el("div", "spell");
    title.append(el("span", "", t.name), el("span", "", t.cost + " TP"));
    const cost = el("div", "price");
    cost.append(
      el("div", "", t.caster + "  " + t.tp + " TP"),
      t.casts ? el("div", "", t.tp - t.cost + " TP left after one use") : el("div", "warning", "Need " + (t.cost - t.tp) + " more TP"),
    );
    if (t.casts > 1) cost.append(el("div", "", t.casts + " casts available"));
    box.replaceChildren(title, el("div", t.danger ? "warning" : "", t.effect), cost);
    for (const a of t.targets) {
      const row = el("div", "patient");
      row.append(
        el("span", "", a.name + "  " + a.hp + "/" + a.max),
        el("span", a.result.startsWith("+") || a.result === "Cure poison" ? "gain" : "", a.result),
      );
      box.append(row);
    }
    if (box.parentElement !== root) root.replaceChildren(box);
  },
};
