// Dune's Status panel: the mission's spice quota and, for each house on the battlefield, its
// credits, power used against power made, units and buildings, read from work RAM (status.ts).
// The player's house first and outlined; power shown in orange when more is used than made (the
// game then turns the radar off). An ordinary page panel, text of 4 layout units like the Build
// panel's. Browser only; `statusLayout` is plain data, tested in Node.

import type { PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { DuneViews } from "../artmap.ts";
import { el } from "../../shared/dom.ts";

export const STATUS_STYLE = `
  .dune-status { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: 1.3; color: #e8ebf2; }
  .dune-status table { border-collapse: collapse; width: 100%; }
  .dune-status th, .dune-status td { padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); text-align: right; white-space: nowrap; }
  .dune-status th:first-child, .dune-status td:first-child { text-align: left; }
  .dune-status th { color: #9aa3b5; font-weight: 600; }
  .dune-status tr.mine td { border-top: 2px solid #ffd36b; border-bottom: 2px solid #ffd36b; }
  .dune-status .short { color: #ffb38a; }
  .dune-status .note { color: #9aa3b5; }
`;

export interface StatusLayout {
  quota: string;
  rows: { name: string; mine: boolean; credits: string; power: string; short: boolean; units: string; buildings: string }[];
  note: string;
}

export function statusLayout(view: DuneViews): StatusLayout {
  const s = view.status;
  if (!s?.on) return { quota: "", rows: [], note: "Shown on the battlefield." };
  const mine = s.houses.find((h) => h.mine);
  const quota =
    s.quota > 0 ? `Spice quota: ${s.quota} credits${mine ? ` (you have ${mine.credits})` : ""}` : "No spice quota on this mission.";
  return {
    quota,
    rows: s.houses.map((h) => ({
      name: h.name,
      mine: h.mine,
      credits: String(h.credits),
      power: `${h.powerUsed} / ${h.powerMade}`,
      short: h.powerUsed > h.powerMade,
      units: String(h.units),
      buildings: String(h.buildings),
    })),
    note: s.sandworms > 0 ? `Sandworms: ${s.sandworms}` : "",
  };
}

export const statusPanel: PagePanel<DuneViews> = {
  id: "status",
  title: "Status",
  draw(root: HTMLElement, view: DuneViews, _size: PanelSize) {
    const layout = statusLayout(view);
    const key = JSON.stringify(layout);
    if (root.dataset.layout === key && root.firstChild) return;
    root.dataset.layout = key;
    const box = el("div", "dune-status");
    if (layout.quota) box.append(el("div", "", layout.quota));
    if (layout.rows.length) {
      const table = el("table");
      const head = el("tr");
      for (const t of ["House", "Credits", "Power used / made", "Units", "Buildings"]) head.append(el("th", "", t));
      table.append(head);
      for (const r of layout.rows) {
        const tr = el("tr", r.mine ? "mine" : "");
        tr.append(el("td", "", r.mine ? `${r.name} (you)` : r.name), el("td", "", r.credits));
        tr.append(el("td", r.short ? "short" : "", r.power), el("td", "", r.units), el("td", "", r.buildings));
        table.append(tr);
      }
      box.append(table);
    }
    if (layout.note) box.append(el("div", "note", layout.note));
    root.replaceChildren(box);
  },
};
