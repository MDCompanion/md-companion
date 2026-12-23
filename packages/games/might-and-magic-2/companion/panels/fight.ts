// The Fight panel of Might and Magic II: the battle and the bestiary.

import type { PanelSize } from "../../../../companion-kit/src/pagepanels.ts";
import { FOE_LEVELS } from "../../foes.ts";
import type { PageViews } from "../../views.ts";
import { drawBattle, drawBestiary } from "../draw.ts";
import { el } from "../../../shared/dom.ts";
import { changed, latest, nextOf, part, setting } from "./shared.ts";
import type { PanelAct } from "./shared.ts";

// Which half of the Fight panel shows.
let fightTab: "battle" | "bestiary" = "battle";
const openCards = new Set<number>();

/** A fight starting shows its Battle half (the surface follows the game). */
export const showBattle = (): void => {
  fightTab = "battle";
};

export function drawFight(root: HTMLElement, v: PageViews, size: PanelSize, act: PanelAct): void {
  let box = root.querySelector<HTMLElement>(".mm2.fight");
  if (!box) {
    const made = el("div", "mm2 list fight");
    box = made;
    const buttons = el("div", "buttons");
    const now = () => latest.get(made)!;
    for (const [id, label] of [
      ["battle", "Battle"],
      ["bestiary", "Bestiary"],
    ] as const) {
      const b = el("button", "", label);
      b.dataset.tab = id;
      b.addEventListener("click", () => {
        fightTab = id;
        drawFight(root, now().v, size, now().act);
      });
      buttons.append(b);
    }
    const level = el("button", "level");
    level.addEventListener("click", () => setting(now().act, { foes: nextOf(FOE_LEVELS, now().v.settings.foes) }));
    buttons.append(level);
    box.append(buttons, el("div", "small count"), el("div", "scroll battle"), el("div", "scroll bestiary"));
    root.replaceChildren(box);
  }
  latest.set(box, { v, act });
  for (const b of box.querySelectorAll<HTMLElement>("button[data-tab]")) b.classList.toggle("on", b.dataset.tab === fightTab);
  part(box, ".level").textContent = `Foe details: ${FOE_LEVELS.find((f) => f.value === v.settings.foes)?.label ?? ""}`;
  const battle = part(box, ".battle");
  const bestiary = part(box, ".bestiary");
  battle.hidden = fightTab !== "battle";
  bestiary.hidden = fightTab !== "bestiary";
  part(box, ".count").textContent = v.bestiary.on ? `${v.bestiary.metCount} of ${v.bestiary.total} kinds met` : "";
  if (changed(battle, v.battle)) drawBattle(battle, v.battle);
  if (changed(bestiary, v.bestiary)) drawBestiary(bestiary, v.bestiary, openCards);
}
