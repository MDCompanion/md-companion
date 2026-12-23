import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { openCompanion, type Views, type Pair } from "../animals.ts";
import { look } from "./panelstyle.ts";

const style = `
.centy{height:100%;overflow:auto;box-sizing:border-box;padding:calc(2 * var(--mm));line-height:1.4;font-size:calc(4 * var(--mm));color:#e2f1ef}
.centy h3{margin:0 0 calc(1 * var(--mm));font-size:1.15em;color:#f6d38a}
.centy section{border-top:1px solid #557775;margin-top:calc(3 * var(--mm));padding-top:calc(3 * var(--mm))}
.centy b{color:#91ded4}
.centy article+article{margin-top:calc(2.4 * var(--mm))}
`;
function card(pair: Pair, selected = "") {
  const item = el("article");
  item.append(
    el("b", "", selected ? "Keep " + pair.names.find((name) => name !== selected) : pair.names.join(" and ")),
    el("div", "", pair.action),
  );
  return item;
}
const panel: PagePanel<Views> = {
  id: "partners",
  title: "Partners",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".centy");
    if (!box) {
      box = el("div", "centy");
      root.replaceChildren(box);
    }
    if (drewAlready(box, views, size)) return;
    const { current, choices, selected } = views;
    box.replaceChildren();
    if (current) box.append(el("h3", "", "Equipped"), card(current));
    if (choices.length || selected) {
      const section = el("section");
      section.append(el("h3", "", selected ? "With " + selected : "Tried together"), ...choices.map((pair) => card(pair, selected)));
      if (!choices.length) section.append(el("div", "", "No familiar pairing"));
      box.append(section);
    } else if (!current) box.append(el("div", "", "No partner equipped"));
  },
};
export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: style + look.css,
  panels: [look.wrap(panel)],
  displaySettings: [look.display],
};
