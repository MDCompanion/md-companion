// Contra: Hard Corps Status panel: draws the views from status.ts. Browser only.

import type { PagePanels, PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import type { PlayerStatus, StatusView } from "./status.ts";

function card(p: PlayerStatus): HTMLElement {
  const box = el("section", `chc-player chc-p${p.player}`);
  const head = el("div", "chc-head");
  head.append(el("span", "chc-tag", `${p.player}P`), el("b", "chc-name", p.character));
  box.append(head);

  const lives = el("div", "chc-row", "Lives");
  lives.append(el("b", "", String(p.lives)));
  box.append(lives);

  const weapons = el("div", "chc-weapons");
  for (const w of p.weapons) {
    const chip = el("span", w.held ? "chc-chip held" : "chc-chip", w.box);
    if (w.held) chip.title = "In hand";
    weapons.append(chip);
  }
  const row = el("div", "chc-row chc-wrow", "Weapons");
  const bombs = el("div", "chc-row", "Bombs");
  const count = el("b", p.bombs.held ? "chc-chip held" : "", String(p.bombs.count));
  if (p.bombs.held) count.title = "In hand";
  bombs.append(count);
  box.append(row, weapons, bombs);
  return box;
}

export function panel(open: (setup: PanelSetup) => PanelLogic<StatusView>): PagePanels<StatusView> {
  return {
    oneScreenTabs: { top: true },
    open,
    panels: [
      {
        id: "status",
        title: "Status",
        draw(root, view, size) {
          let box = root.querySelector<HTMLElement>(".chc-status");
          if (!box) {
            box = el("div", "chc-status");
            root.replaceChildren(box);
          }
          if (drewAlready(box, view, size)) return;
          if (view.scene !== "play") {
            box.replaceChildren(el("div", "chc-note", view.note));
            return;
          }
          const players = el("div", "chc-players");
          for (const p of view.players) players.append(card(p));
          const cont = el("div", "chc-row chc-cont", "Continues left");
          cont.append(el("b", "", String(view.continues)));
          box.replaceChildren(players, cont);
        },
      },
    ],
    style:
      ".chc-status{overflow:auto;height:100%;font-size:calc(5.2 * var(--mm));line-height:1.5;font-variant-numeric:tabular-nums}" +
      ".chc-players{display:flex;flex-wrap:wrap;gap:calc(2 * var(--mm))}" +
      ".chc-player{flex:1 1 calc(60 * var(--mm));border:calc(0.6 * var(--mm)) solid currentColor;border-radius:calc(1.5 * var(--mm));padding:calc(1.5 * var(--mm)) calc(2.5 * var(--mm))}" +
      ".chc-p1{border-color:#e04040}.chc-p2{border-color:#4080ff}" +
      ".chc-head{display:flex;align-items:baseline;gap:.5em;font-size:calc(6 * var(--mm))}" +
      ".chc-tag{font-weight:bold}.chc-p1 .chc-tag{color:#ff6060}.chc-p2 .chc-tag{color:#70a0ff}" +
      ".chc-row{display:flex;justify-content:space-between;gap:1em}" +
      ".chc-weapons{display:flex;flex-wrap:wrap;gap:.4em}" +
      ".chc-chip{padding:0 .45em;border:.1em solid currentColor;border-radius:.3em;opacity:.7}" +
      ".chc-chip.held{opacity:1;font-weight:bold;background:#ffd040;color:#201000;border-color:#ffd040}" +
      ".chc-cont{margin-top:calc(2 * var(--mm))}.chc-note{opacity:.85}",
  };
}
