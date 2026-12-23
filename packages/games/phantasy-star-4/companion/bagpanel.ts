// Phantasy Star IV's Items panel: the things carried, alike ones together, with what each does, and
// for gear who can wear it. The game's own list gives only names.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import type { PanelViews } from "../panels.ts";
import type { PS4More } from "../screen.ts";
import type { BagGroup, BagLine } from "../sheets.ts";
import { esc, face, paint, rootOf, UNKNOWN } from "./look.ts";

const CSS = `
.p4-bag .b-line { display: grid; grid-template-columns: 10.2em 1fr; gap: 0 calc(var(--u) * 1.5); align-items: center; padding: calc(var(--u) * 0.9) calc(var(--u) * 0.6); border-bottom: 1px solid var(--dark); }
.p4-bag .b-faces { display: flex; gap: calc(var(--u) * 0.4); margin-top: calc(var(--u) * 0.4); }
.p4-bag .b-faces .face.no { opacity: 0.2; }
.p4-bag.narrow .b-line { grid-template-columns: 1fr; }
`;
const GROUPS: [BagGroup, string, string][] = [
  ["use", "Use", "Nothing to use in the bag."],
  ["gear", "Gear", "No spare gear in the bag."],
  ["key", "Story", "No story things in the bag."],
];
let shown: BagGroup = "use";

function row(more: PS4More, l: BagLine): string {
  const wear = l.wearers
    ? l.wearers.length
      ? `<span class="b-faces">${l.wearers.map((id) => face(more, id, 1)).join("")}</span>`
      : `<span class="dim">Nobody here can wear it</span>`
    : "";
  return `<div class="b-line"><span class="line apart"><span class="nowrap">${esc(l.name)}</span>${l.count > 1 ? `<span class="gold nowrap">x${l.count}</span>` : ""}</span><span>${esc(l.text)}${wear}</span></div>`;
}

function html(more: PS4More): string {
  const bag = more.bag;
  const [, , none] = GROUPS.find(([g]) => g === shown)!;
  const lines = bag.lines.filter((l) => l.group === shown);
  const tabs = GROUPS.map(([g, title]) => {
    const n = bag.lines.filter((l) => l.group === g).reduce((sum, l) => sum + l.count, 0);
    return `<button type="button" class="box tab${g === shown ? " on gold" : ""}" data-group="${g}" aria-pressed="${g === shown}">${title} ${n}</button>`;
  }).join("");
  const room = bag.size - bag.used;
  return `<div class="line apart"><span><span class="t5 gold">${bag.meseta.toLocaleString("en-US")}</span> meseta</span><span class="${room ? "" : "red"}">${room ? `Room for ${room} more` : "The bag is full"}</span></div>
  <div class="tabs">${tabs}</div>
  <div class="scroll">${lines.length ? lines.map((l) => row(more, l)).join("") : `<p class="dim">${none}</p>`}</div>`;
}

export const ps4BagPanel: PagePanel<PanelViews> = {
  id: "bag",
  title: "Items",
  draw(host, views, size, tools) {
    const root = rootOf(host, "p4-bag", size, CSS);
    if (!root.dataset.taps) {
      root.dataset.taps = "1";
      root.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-group]");
        if (!b) return;
        shown = b.dataset.group as BagGroup;
        tools?.redraw();
      });
    }
    paint(root, views.more ? html(views.more) : UNKNOWN);
  },
};
