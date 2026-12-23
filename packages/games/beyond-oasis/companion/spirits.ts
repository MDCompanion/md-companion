import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import type { StatusView } from "../panels.ts";
import { spiritCards } from "../spirits.ts";

/** The line over the cards. No semicolon: the French font draws another letter for it. */
export const SPIRIT_NOTE = "A at source. Hold A till SP flashes, then release. A+B+C dismisses.";

export const SPIRIT_STYLE = `
.oasis.spirits .spirit-card { line-height: 1.12; }
.oasis .spirit-grid { display: flex; flex-direction: column; gap: calc(var(--mm) * .6); }
.oasis .spirit-card { display: flex; flex-direction: column; gap: calc(var(--mm) * .3); border: 1px solid #657184; padding: calc(var(--mm) * .6); }
.oasis .spirit-card.active { border-color: var(--gs-gold, #d6ba6e); }
.oasis .spirit-heading { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.5); align-items: baseline; }
.oasis .spirit-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10ch), 1fr)); gap: calc(var(--mm) * .5) calc(var(--mm) * 1.5); }
.oasis.spirits.wide .spirit-actions { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.oasis .gesture { display: flex; flex-direction: column; gap: calc(var(--mm) * .2); }
.oasis .usage { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1); align-items: baseline; }
`;

export function drawSpirits(box: HTMLElement, status: StatusView, size: PanelSize): void {
  box.classList.toggle("wide", size.width >= 900);
  const top = box.scrollTop;
  const cards = spiritCards(status);
  box.replaceChildren(el("div", "", `SP ${status.sp}/${status.spMax}${status.spirit ? ` · ${status.spirit} out, SP drains` : ""}`));
  if (!cards.length) {
    box.append(el("p", "note", "Spirit commands appear here as you earn their powers."));
    return;
  }
  box.append(el("div", "note", SPIRIT_NOTE));
  const grid = el("div", "spirit-grid");
  for (const card of cards) {
    const block = el("section", `spirit-card${card.active ? " active" : ""}`);
    const heading = el("div", "spirit-heading");
    heading.append(el("b", "", card.name), el("span", "note", `Stone ${card.stone}`), el("span", "", card.source));
    block.append(heading);
    const commands = el("div", "spirit-actions");
    for (const action of card.commands) {
      const row = el("div", "gesture");
      const line = el("div", "usage");
      line.append(el("b", "", action.gesture));
      if (action.cost !== undefined)
        line.append(el("span", action.low ? "warning" : "note", `${action.cost} SP${action.low ? " low" : ""}`));
      row.append(line, el("div", "", action.effect));
      commands.append(row);
    }
    block.append(commands);
    grid.append(block);
  }
  box.append(grid);
  box.scrollTop = top;
}
