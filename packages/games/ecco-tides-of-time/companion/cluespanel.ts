// Ecco: The Tides of Time's Clues panel: the messages the game has shown Ecco in this level, newest
// first, to read again. It tells nothing the game has not told: a message is listed from the frame
// the game starts to show it (glyphs.ts), and its words are read from the player's own cartridge
// (guide.ts). The bar at each clue's side is the colour of its square on the map. Under the list,
// one line says what is kept of this level for this playthrough, with a button that forgets it
// (pressed twice, so a stray touch loses nothing). Browser only.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { rememberedLine } from "./guide.ts";
import type { TidesViews } from "./guide.ts";

export const NO_CLUES = "Nothing heard in this level yet. What the game tells Ecco here is kept to read again.";
export const NO_CLUES_HERE = "Clues appear as Ecco swims through a level.";
export const FORGET_LABEL = "Forget this level";
export const CONFIRM_FORGET_LABEL = "Press again to forget";

export const CLUES_STYLE = `
  .eccoclues { display: flex; flex-direction: column; gap: calc(var(--mm) * 3); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .eccoclues .clue { flex: none; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); padding-left: calc(var(--mm) * 2); border-left: calc(var(--mm) * 0.8) solid #c9a2ff; }
  .eccoclues .note { flex: none; color: #9aa3b5; }
  .eccoclues .kept { flex: none; display: flex; flex-direction: column; align-items: flex-start; gap: calc(var(--mm) * 2); margin-top: auto; padding-top: calc(var(--mm) * 2); border-top: 1px solid #333a4a; color: #9aa3b5; }
  .eccoclues .kept button { min-height: calc(var(--mm) * 10); padding: 0 calc(var(--mm) * 2.5); font: inherit; text-transform: inherit; cursor: pointer; color: #dfe4ec; background: #1b202b; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); }
`;

function part(className: string, text = ""): HTMLElement {
  const el = document.createElement("div");
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

/** The line that says what is kept, and the button that forgets it; null when nothing is kept. */
function keptPart(line: string, forget: () => void): HTMLElement | null {
  if (!line) return null;
  const box = part("kept");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = FORGET_LABEL;
  let asked = false;
  button.onclick = () => {
    if (asked) forget();
    else button.textContent = CONFIRM_FORGET_LABEL;
    asked = !asked;
  };
  box.append(part("line", line), button);
  return box;
}

export const cluesPanel: PagePanel<TidesViews> = {
  id: "clues",
  title: "Clues",
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".eccoclues");
    if (!box) {
      box = part("eccoclues");
      root.replaceChildren(box);
    }
    // Listed while the game's own message covers the picture too (the map is off then).
    const clues = views.guide.clues;
    const line = rememberedLine(views.guide);
    if (drewAlready(box, [views.map.on, clues, line], size)) return;
    const kept = keptPart(line, () => tools?.act({ type: "ecco2-forget" }));
    const list = clues.length
      ? clues.map((clue) => {
          const row = part("clue");
          row.append(...clue.pages.map((page) => part("page", page)));
          return row;
        })
      : [part("note", views.map.on ? NO_CLUES : NO_CLUES_HERE)];
    box.replaceChildren(...list, ...(kept ? [kept] : []));
  },
};
