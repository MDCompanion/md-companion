// Aladdin's status panel: lamp health, lives, apples, gems and continues, and the level. The page
// host feeds status.ts's aladdinView (work RAM only); this only draws, again only when the view
// changed.
//
// Laid out for the second screen: body text 5 layout units (`--mm`), headings 5.5; one column of
// rows, which fits the narrow column beside the game too.

import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { aladdinView } from "../status.ts";
import type { AladdinView } from "../status.ts";
import { el } from "../../shared/dom.ts";
import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";

export interface AladdinPanelView extends AladdinView {
  gameStyle?: GameStyleView | null;
}

const STYLE = `
  .al { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; overflow: hidden; line-height: calc(var(--mm) * 6.4); font-size: calc(var(--mm) * 5); }
  .al h3 { margin: 0; font-size: calc(var(--mm) * 5.5); line-height: calc(var(--mm) * 7); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .al .lamp { letter-spacing: calc(var(--mm) * 0.3); color: #e8c65a; font-size: calc(var(--mm) * 5.5); white-space: nowrap; overflow: hidden; }
  .al .lamp i { font-style: normal; color: #4a4330; }
  .al .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); align-content: start; font-variant-numeric: tabular-nums; }
  .al .rows span { color: #9aa3b5; white-space: nowrap; }
  .al .rows b { font-weight: 600; color: #e6e9ef; white-space: nowrap; }
  .al .rows b.bad { color: #e08a8a; }
  .al .note { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #9aa3b5; }
`;

/** The rows the panel shows: label, value, and "bad" when it is the last of something. */
export function statusRows(v: AladdinView): [string, string, string?][] {
  return [
    ["Health", `${v.health} of ${v.largest}`, v.health <= 1 ? "bad" : undefined],
    ["Lives", `${v.lives}`, v.lives <= 1 ? "bad" : undefined],
    ["Apples", `${v.apples}`, v.apples === 0 ? "bad" : undefined],
    ["Gems", `${v.gems}`],
    ["Continues", `${v.continues}`],
  ];
}

const statusPanel: PagePanel<AladdinPanelView> = {
  id: "status",
  title: "Status",
  draw(root, view, size) {
    let box = root.querySelector<HTMLElement>(".al");
    if (!box) {
      box = el("div", "al");
      box.append(el("h3"), el("div", "lamp"), el("div", "rows"), el("div", "note"));
      root.replaceChildren(box);
    }
    if (drewAlready(box, view, size)) return;
    const h3 = box.querySelector<HTMLElement>("h3")!;
    const lamp = box.querySelector<HTMLElement>(".lamp")!;
    const rows = box.querySelector<HTMLElement>(".rows")!;
    const note = box.querySelector<HTMLElement>(".note")!;
    rows.replaceChildren();
    lamp.replaceChildren();
    if (!view.on) {
      h3.textContent = "Not in a level";
      note.textContent = "The status shows while a level is played.";
      return;
    }
    h3.textContent = view.level;
    // The lamp's smoke as the game draws it, one mark a point of health.
    for (let n = 0; n < view.largest; n++) lamp.append(n < view.health ? "●" : el("i", "", "●"));
    for (const [label, value, cls] of statusRows(view)) rows.append(el("span", "", label), el("b", cls ?? "", value));
    note.textContent = "";
  },
};

export const pagePanels: PagePanels<AladdinPanelView> = {
  // The apples' count goes to the bottom-right corner of a wide picture; the top-right is free.
  oneScreenTabs: { top: true },
  open() {
    let gameStyle: GameStyleView | null = null;
    return {
      observe: (ram) => ({ ...aladdinView(ram), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  style: STYLE + look.css,
  panels: [look.wrap(statusPanel)],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  // The bar left of the picture where the view keeps the console's size (the carpet ride, the bonus stages).
  margin: look.wrap(statusPanel),
};
