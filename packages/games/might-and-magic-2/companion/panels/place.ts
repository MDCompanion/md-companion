// The Notes panel of Might and Magic II (panel id "place"): What's here with the skills check, the
// town board, the journal and the quest log.

import type { PanelSize } from "../../../../companion-kit/src/pagepanels.ts";
import { NOTES_LEVELS } from "../../places.ts";
import { QUEST_LEVELS } from "../../quests.ts";
import { JOURNAL_FILTERS } from "../../story.ts";
import type { PageViews, PanelAction } from "../../views.ts";
import { drawHere, drawJournal, drawQuests, drawSkills, drawTown } from "../draw.ts";
import { el } from "../../../shared/dom.ts";
import { canWalk, changed, latest, nextOf, part, setting, walkLine, walking } from "./shared.ts";
import type { PanelAct } from "./shared.ts";

// Which half of the Notes panel shows.
let notesTab: "here" | "town" | "journal" | "quests" = "here";
/** The blacksmith's lists opened or closed by hand. */
const openLists = new Set<string>();

/** A stop at a town's service shows the Town half (the surface follows the game). */
export const showTown = (): void => {
  notesTab = "town";
};

export function drawPlace(root: HTMLElement, v: PageViews, _size: PanelSize, act: PanelAct): void {
  let box = root.querySelector<HTMLElement>(".mm2.place");
  if (!box) {
    const made = el("div", "mm2 list place");
    box = made;
    const now = () => latest.get(made)!;
    const buttons = el("div", "buttons");
    for (const [id, label] of [
      ["here", "Here"],
      ["town", "Town"],
      ["journal", "Journal"],
      ["quests", "Quests"],
    ] as const) {
      const b = el("button", "", label);
      b.dataset.tab = id;
      b.addEventListener("click", () => {
        notesTab = id;
        drawPlace(root, now().v, _size, now().act);
      });
      buttons.append(b);
    }
    // One button for the setting of the half shown: Place notes, the journal's filter, or the quest log's level.
    const level = el("button", "level");
    level.addEventListener("click", () => {
      const { v: views, act: ask } = now();
      if (notesTab === "here" || notesTab === "town") setting(ask, { notes: nextOf(NOTES_LEVELS, views.settings.notes) });
      else if (notesTab === "journal") setting(ask, { journal: nextOf(JOURNAL_FILTERS, views.settings.journal) });
      else setting(ask, { quests: nextOf(QUEST_LEVELS, views.settings.quests) });
    });
    buttons.append(level);
    const here = el("div", "scroll here-part");
    here.append(el("div", "title"), el("div", "here"), el("h2", "", "Skills check"), el("div", "skills"));
    // Tap to walk on the town board: its line and Stop over the list (shown only with the setting on).
    const walkRow = el("div", "walkrow");
    const stop = el("button", "walkbtn on", "Stop");
    stop.addEventListener("click", () => {
      const action: PanelAction = { kind: "stopwalk" };
      now().act(action);
    });
    walkRow.append(el("div", "small walkline"), stop);
    box.append(
      buttons,
      el("div", "small count"),
      walkRow,
      here,
      el("div", "scroll town"),
      el("div", "scroll journal"),
      el("div", "scroll quests"),
    );
    root.replaceChildren(box);
  }
  latest.set(box, { v, act });
  for (const b of box.querySelectorAll<HTMLElement>("button[data-tab]")) b.classList.toggle("on", b.dataset.tab === notesTab);
  part(box, ".level").textContent =
    notesTab === "here" || notesTab === "town"
      ? `Place notes: ${NOTES_LEVELS.find((n) => n.value === v.settings.notes)?.label ?? ""}`
      : notesTab === "journal"
        ? `Show: ${JOURNAL_FILTERS.find((f) => f.value === v.settings.journal)?.label ?? ""}`
        : `Reveal: ${QUEST_LEVELS.find((q) => q.value === v.settings.quests)?.label ?? ""}`;
  part(box, ".here-part").hidden = notesTab !== "here";
  part(box, ".town").hidden = notesTab !== "town";
  part(box, ".journal").hidden = notesTab !== "journal";
  part(box, ".quests").hidden = notesTab !== "quests";
  // The quest log says its own count (draw.ts), as on the PC page.
  part(box, ".count").textContent =
    notesTab === "journal"
      ? `${v.journal.total} lines kept` + (v.journal.search ? `; ${v.journal.matched} hold "${v.journal.search}"` : "")
      : "";
  part(box, ".count").hidden = notesTab !== "journal";
  const here = part(box, ".here");
  if (changed(here, v.here)) part(box, ".title").textContent = drawHere(here, v.here);
  const skills = part(box, ".skills");
  if (changed(skills, v.skills)) drawSkills(skills, v.skills);
  const town = part(box, ".town");
  // "Walk" beside each service found, while the party is in that town and a walk can be asked for.
  const walkable = canWalk(v) && v.town.inside && !walking(v);
  if (changed(town, [v.town, walkable])) {
    const made = box;
    drawTown(
      town,
      v.town,
      openLists,
      walkable ? (x, y) => latest.get(made)!.act({ kind: "walk", area: v.town.area, x, y } satisfies PanelAction) : undefined,
    );
  }
  const walkRow = part(box, ".walkrow");
  const line = walkLine(v, false);
  walkRow.hidden = notesTab !== "town" || !line;
  part(walkRow, ".walkline").textContent = line;
  part(walkRow, ".walkline").className = `small walkline ${v.walk?.state ?? ""}`;
  part(walkRow, "button").hidden = !walking(v);
  const journal = part(box, ".journal");
  if (changed(journal, v.journal)) drawJournal(journal, v.journal);
  const quests = part(box, ".quests");
  if (changed(quests, v.quests)) drawQuests(quests, v.quests);
}
