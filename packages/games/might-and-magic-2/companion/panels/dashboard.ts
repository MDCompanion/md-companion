// The dashboard beside the game's picture on one wide screen (drawn by
// packages/standalone/margin.ts): the place, the day and year, each member's hit points and what
// ails them, the party's gold and the least food any member carries, and the first old-age warning.
// Display only: the bar takes no touches.

import type { PanelSize } from "../../../../companion-kit/src/pagepanels.ts";
import type { PageViews } from "../../views.ts";
import { el } from "../../../shared/dom.ts";
import { hpClass } from "../draw.ts";
import { changed } from "./shared.ts";

export function drawDashboard(root: HTMLElement, v: PageViews, size: PanelSize): void {
  let b = root.querySelector<HTMLElement>(":scope > .mm2.dash");
  if (!b) {
    b = el("div", "mm2 list dash");
    root.replaceChildren(b);
  }
  const party = v.party ?? [];
  if (!changed(b, [v.automap?.title, v.calendar, party, size])) return;
  if (!party.length) {
    b.replaceChildren();
    return;
  }
  const food = Math.min(...party.map((m) => m.food));
  const hungry = party.every((m) => m.food === food) ? "each" : `least (${party.find((m) => m.food === food)!.name})`;
  b.replaceChildren(
    el("div", "title", v.automap?.title || "Might and Magic"),
    el("div", "dim", v.calendar.text),
    ...party.map((m) => {
      const bad = m.condition && m.condition !== "Good";
      const row = el("div", "member");
      row.append(
        el("b", "", m.name),
        el("span", `nums ${hpClass(m.hp, m.hpMax, m.condition)}`, `${m.hp}/${m.hpMax}${bad ? ` ${m.condition}` : ""}`),
      );
      return row;
    }),
    el("div", "nums", `Gold ${party.reduce((s, m) => s + m.gold, 0)}`),
    el("div", `nums ${food === 0 ? "down" : ""}`, `Food ${food} ${hungry}`),
    ...(v.calendar.warnings[0] ? [el("div", "warn", v.calendar.warnings[0])] : []),
  );
}
