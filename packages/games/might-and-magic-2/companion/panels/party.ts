// The Party panel of Might and Magic II: the members with their gear, the spell book, the hireling
// roster and the codex.

import type { PanelSize } from "../../../../companion-kit/src/pagepanels.ts";
import { SPELL_LEVELS } from "../../spells.ts";
import { HIRE_LEVELS } from "../../town.ts";
import type { PageViews } from "../../views.ts";
import { drawGear, drawHirelings, drawParty, drawSpells } from "../draw.ts";
import { el } from "../../../shared/dom.ts";
import { buildCodex, drawCodexPane } from "./codex.ts";
import { changed, latest, nextOf, part, setting } from "./shared.ts";
import type { PanelAct } from "./shared.ts";

// Which half of the Party panel shows.
let partyTab: "members" | "spells" | "hirelings" | "codex" = "members";

/** A rest shows the Members half (the surface follows the game). */
export const showMembers = (): void => {
  partyTab = "members";
};

export function drawPartyPanel(root: HTMLElement, v: PageViews, _size: PanelSize, act: PanelAct): void {
  let box = root.querySelector<HTMLElement>(".mm2.members");
  if (!box) {
    const made = el("div", "mm2 list members");
    box = made;
    const scroll = el("div", "scroll members-part");
    const tabs = el("div", "buttons partytabs");
    for (const [id, label] of [
      ["members", "Members"],
      ["spells", "Spells"],
      ["hirelings", "Hirelings"],
    ] as const) {
      const b = el("button", "", label);
      b.dataset.tab = id;
      b.addEventListener("click", () => {
        partyTab = id;
        drawPartyPanel(root, latest.get(made)!.v, _size, latest.get(made)!.act);
      });
      tabs.append(b);
    }
    // The codex (codex.ts) has a tab only while its setting is on; its setting is a button on the Members half.
    const codexTab = el("button", "", "Codex");
    codexTab.dataset.tab = "codex";
    codexTab.addEventListener("click", () => {
      partyTab = "codex";
      drawPartyPanel(root, latest.get(made)!.v, _size, latest.get(made)!.act);
    });
    tabs.append(codexTab);
    // One button for the setting of the half shown: Item compare, the spell book, the hireling roster, or the codex.
    const level = el("button", "partylevel");
    level.addEventListener("click", () => {
      const { v: views, act: ask } = latest.get(made)!;
      if (partyTab === "spells") setting(ask, { spells: nextOf(SPELL_LEVELS, views.settings.spells) });
      else if (partyTab === "hirelings") setting(ask, { hirelings: nextOf(HIRE_LEVELS, views.settings.hirelings) });
      else if (partyTab === "codex") setting(ask, { codex: false, codexEntry: -1 });
      else setting(ask, { compare: !views.settings.compare });
    });
    tabs.append(level);
    // The Codex setting itself, on the Members half (Off, as the original game).
    const codexSet = el("button", "codexset wholerow");
    codexSet.addEventListener("click", () => {
      const turningOn = !latest.get(made)!.v.settings.codex;
      if (turningOn) partyTab = "codex";
      setting(latest.get(made)!.act, { codex: turningOn, codexEntry: -1 });
    });
    tabs.append(codexSet);
    // drawGear sets its host's class, so the host is a plain element inside a named one.
    const gear = el("div", "gear");
    gear.append(el("div"));
    scroll.append(el("div", "small warn ages"), el("div", "party"), gear, el("div", "small compare"));
    box.append(
      tabs,
      scroll,
      el("div", "scroll spells"),
      el("div", "scroll hirelings"),
      buildCodex(made, () => {
        partyTab = "members";
        drawPartyPanel(root, latest.get(made)!.v, _size, latest.get(made)!.act);
      }),
    );
    root.replaceChildren(box);
  }
  const made = box;
  latest.set(box, { v, act });
  // With the Codex setting off there is no Codex half: a tab left from when it was on gives way to Members.
  if (!v.settings.codex && partyTab === "codex") partyTab = "members";
  for (const b of box.querySelectorAll<HTMLElement>("button[data-tab]")) b.classList.toggle("on", b.dataset.tab === partyTab);
  part(box, "button[data-tab=codex]").hidden = !v.settings.codex;
  const codexSet = part(box, ".codexset");
  codexSet.hidden = partyTab !== "members";
  codexSet.textContent = `Codex: ${v.settings.codex ? "On" : "Off"}`;
  codexSet.classList.toggle("on", v.settings.codex);
  part(box, ".codexpane").hidden = partyTab !== "codex";
  part(box, ".partytabs").hidden = partyTab === "codex";
  if (partyTab === "codex") drawCodexPane(box, v, act);
  part(box, ".members-part").hidden = partyTab !== "members";
  part(box, ".spells").hidden = partyTab !== "spells";
  part(box, ".hirelings").hidden = partyTab !== "hirelings";
  const level = part(box, ".partylevel");
  // On the Codex half the tab says it is on; the setting is turned off from the Members half.
  level.hidden = partyTab === "codex";
  level.textContent =
    partyTab === "spells"
      ? `Spell book: ${SPELL_LEVELS.find((l) => l.value === v.settings.spells)?.label ?? ""}`
      : partyTab === "hirelings"
        ? `Hirelings: ${HIRE_LEVELS.find((l) => l.value === v.settings.hirelings)?.label ?? ""}`
        : partyTab === "codex"
          ? "Codex: On"
          : `Item compare: ${v.settings.compare ? "On" : "Off"}`;
  level.classList.toggle(
    "on",
    partyTab === "spells"
      ? v.settings.spells !== "off"
      : partyTab === "hirelings"
        ? v.settings.hirelings !== "off"
        : partyTab === "codex"
          ? true
          : v.settings.compare,
  );
  const spells = part(box, ".spells");
  if (changed(spells, v.spells)) drawSpells(spells, v.spells);
  const hirelings = part(box, ".hirelings");
  if (changed(hirelings, v.hirelings)) drawHirelings(hirelings, v.hirelings);
  part(box, ".ages").textContent = v.calendar.warnings.join(" ");
  const party = part(box, ".party");
  if (changed(party, v.party)) drawParty(party, v.party);
  const gear = part(box, ".gear > div");
  if (changed(gear, v.gear))
    drawGear(gear, part(box, ".compare"), v.gear, (index) =>
      setting(latest.get(made)!.act, { item: latest.get(made)!.v.settings.item === index ? 0 : index }),
    );
}
