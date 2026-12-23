// Dune's Build panel: the build options of the player's buildings as large buttons (build.ts).
// While a building's menu is open, every item of it (the game's own list) is a button with its
// name and cost, the highlighted one outlined, and the game's own line for it above; a tap moves
// the highlight there with the direction buttons and presses A, through the pad. With no menu open,
// each construction yard's options (worked out as the game does) are buttons too: a tap opens that
// yard's menu with tap to select and chooses the item the same way. Other
// factories get one button that opens their menu. No buttons for units: a unit is commanded by
// tapping it, then where it goes.
//
// An ordinary page panel, so it goes wherever the player's settings put panels: beside the game,
// in its own window, on the second screen, or over the game on one screen. Buttons 12 layout units
// (`--mm`) high, text 4. Browser only.

import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ITEM_EXIT, ITEM_FIX, ITEM_STOP } from "../build.ts";
import type { BuildAction, MenuItem, PlayerBuilding } from "../build.ts";
import type { DuneViews } from "../artmap.ts";
import { el } from "../../shared/dom.ts";

export const BUILD_STYLE = `
  .dune-build { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); color: #dfe4ec; }
  .dune-build h3 { margin: calc(var(--mm) * 1) 0 0; font-size: calc(var(--mm) * 4.4); font-weight: 600; }
  .dune-build .line { color: #c5cad6; min-height: calc(var(--mm) * 5); }
  .dune-build .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, max(calc(var(--mm) * 30), calc(10ch + var(--mm) * 4 + 4px))), 1fr)); gap: calc(var(--mm) * 1.5); }
  .dune-build button { min-height: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; text-align: left; padding: calc(var(--mm) * 1) calc(var(--mm) * 2); cursor: pointer; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0 calc(var(--mm) * 2); min-width: 0; overflow-wrap: anywhere; }
  .dune-build button.lit { border-color: #ffd36b; }
  .dune-build button.menu { background: #151922; color: #b9c0cf; }
  .dune-build button .cost { color: #ffd36b; white-space: nowrap; margin-left: auto; }
  .dune-build .note { color: #9aa3b5; }
  .dune-build .note.refused { color: #ffb38a; }
`;

function button(name: string, cost: number, act: () => void, className = ""): HTMLButtonElement {
  const b = el("button", className);
  b.type = "button";
  b.append(el("span", "", name));
  if (cost >= 0) b.append(el("span", "cost", String(cost)));
  b.addEventListener("click", act);
  return b;
}

/** The panel's contents as plain data (tested in Node): headings, buttons and the actions they send. */
export interface BuildLayout {
  sections: {
    heading: string;
    line: string;
    buttons: { name: string; cost: number; lit: boolean; menu: boolean; action: BuildAction }[];
  }[];
  note: string;
  refused: boolean;
}

const menuItemAction = (i: MenuItem): BuildAction => ({
  choose: {
    place: i.place,
    code: i.kind === "exit" ? ITEM_EXIT : i.kind === "fix" ? ITEM_FIX : i.kind === "stop" ? ITEM_STOP : i.type,
    name: i.name,
  },
});

const openAction = (f: PlayerBuilding, type: number, name: string): BuildAction => ({
  open: { building: f.number, x: f.x, y: f.y, type, name },
});

export function buildLayout(view: DuneViews): BuildLayout {
  const b = view.build;
  const sections: BuildLayout["sections"] = [];
  let note = b.note;
  const refused = note !== "" && !/^Chose |menu is open\.$/.test(note);
  if (!b.known) return { sections, note: "Build buttons need the US cartridge.", refused: false };
  if (b.menu.open) {
    sections.push({
      heading: `${b.menu.buildingName}'s menu`,
      line: b.menu.line,
      buttons: b.menu.items.map((i) => ({
        name: i.name,
        cost: i.cost,
        lit: i.place === b.menu.highlight,
        menu: i.kind !== "build",
        action: menuItemAction(i),
      })),
    });
  } else {
    for (const f of b.factories) {
      const builds = (f.options ?? []).filter((i) => i.kind === "build");
      sections.push({
        heading: f.busy ? `${f.name} (building)` : f.name,
        line: "",
        buttons: f.options
          ? builds.map((i) => ({ name: i.name, cost: i.cost, lit: false, menu: false, action: openAction(f, i.type, i.name) }))
          : [{ name: `Open its menu`, cost: -1, lit: false, menu: true, action: openAction(f, -1, f.name) }],
      });
    }
  }
  if (!note) {
    note = b.busy
      ? "Working… don't press anything."
      : b.menu.open
        ? "Tap an item to choose it."
        : sections.length
          ? "Tap an item: its building's menu opens and the item is chosen."
          : view.map.on
            ? "None of your buildings can build."
            : "Open a building's menu to build.";
  }
  return { sections, note, refused };
}

export const buildPanel: PagePanel<DuneViews> = {
  id: "build",
  title: "Build",
  draw(root: HTMLElement, view: DuneViews, _size: PanelSize, tools?: PanelTools) {
    const layout = buildLayout(view);
    // Redrawn only when the contents change, so a press is never lost under a fresh button.
    const key = JSON.stringify(layout);
    if (root.dataset.layout === key && root.firstChild) return;
    root.dataset.layout = key;
    const box = el("div", "dune-build");
    for (const s of layout.sections) {
      box.append(el("h3", "", s.heading));
      if (s.line) box.append(el("div", "line", s.line));
      const grid = el("div", "grid");
      for (const b of s.buttons)
        grid.append(button(b.name, b.cost, () => tools?.act(b.action), `${b.lit ? "lit " : ""}${b.menu ? "menu" : ""}`.trim()));
      box.append(grid);
    }
    const note = el("div", layout.refused ? "note refused" : "note", layout.note);
    box.append(note);
    root.replaceChildren(box);
  },
};
