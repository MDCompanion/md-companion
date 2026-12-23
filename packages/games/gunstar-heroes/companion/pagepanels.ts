import type { PagePanels, PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { EccoMapObserver, type EccoMapView } from "../../shared/eccomap.ts";
import { paintMap, eccoPagePanels } from "../../shared/eccomappanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { u16, s16 } from "../../shared/bytes.ts";
import { facts } from "../map.ts";
import { ACTIVE, STAGE, playing, diceRoom } from "../wideview.ts";

import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";

// $AD98 reads the low digit then four packed pairs. $AEFA and $AF28
// select the two icons by $6E and $70 and test bits 0 and 1 at $72.
const names = ["", "Force", "Lightning", "Chaser", "Fire"];
// In the meter state $38B36 builds four decimal sprites at $8200.
// Use the digits already composed so launch and defeat captions stay out.
export function bossMeter(r: Uint8Array) {
  if (u16(r, 0x80c2) !== 0x18) return null;
  let result = 0;
  for (let i = 0x8204; i < 0x8220; i += 8) {
    const digit = u16(r, i) - 0x87b5;
    if (digit < 0 || digit > 9) return null;
    result = 10 * result + digit;
  }
  return result;
}
export function equipment(r: Uint8Array) {
  if (!(r[ACTIVE] & 1) || !playing(r)) return null;
  let score = r[0xa464] & 15;
  for (let i = 0xa465; i <= 0xa468; i++) score = score * 100 + (r[i] >> 4) * 10 + (r[i] & 15);
  const first = names[u16(r, 0xa46e) / 4] || "",
    second = names[u16(r, 0xa470) / 4] || "";
  const mode = r[0xa472] & 3;
  const active = [mode & 1 ? first : "", mode & 2 ? second : ""].filter(Boolean).join(" + ");
  return { score, first, second, active, boss: bossMeter(r) };
}
export function status(r: Uint8Array) {
  const index = u16(r, STAGE);
  if (!playing(r) || index % 4 || index > 20) return null;
  return {
    stage: 1 + index / 4,
    vitality: r[ACTIVE] & 1 ? Math.max(0, s16(r, 0xa424)) : 0,
    ...(!(r[ACTIVE] & 1) ? { firstOut: true } : {}),
    ...(r[ACTIVE] & 2 ? { second: Math.max(0, s16(r, 0xa624)) } : {}),
  };
}
type View = {
  square: number | null;
  gear: ReturnType<typeof equipment>;
  gameStyle: GameStyleView | null;
  player: ReturnType<typeof status>;
  map: EccoMapView;
};
const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, { player, gear }, size) {
    const box = root.querySelector<HTMLElement>(".gunstar") ?? el("div", "gunstar ledger");
    if (drewAlready(box, [player, gear], size)) return;
    root.replaceChildren(box);
    if (!player) {
      box.textContent = "Choose a stage";
      return;
    }
    box.replaceChildren(el("strong", "", "Stage " + player.stage));
    const add = (n: number, value: number) => box.append(el("div", "", "Player " + n + " vitality"), el("b", "", String(value)));
    if (!player.firstOut) add(1, player.vitality);
    if (player.second !== undefined) add(2, player.second);
    if (gear) {
      if (gear.boss !== null) box.append(el("strong", "", "Boss " + gear.boss));
      box.append(el("div", "", "Score " + gear.score));
      if (gear.first || gear.second) box.append(el("div", "", "Held " + [gear.first, gear.second].filter(Boolean).join(" / ")));
      if (gear.active) box.append(el("div", "", "Using " + gear.active));
    }
  },
};
// Stage finishes from Deeto’s Genesis walkthrough and the Gunstar Heroes Wiki. These are reference
// entries, so no completion marks are inferred from the stage selector.
export const finishes = ["Pinky Roader", "Seven Force", "Orange", "Black Beat Stepper", "Smash Daisaku", "Core Guard", "Golden Silver"];
const goals: PagePanel<View> = {
  id: "goals",
  title: "Goals",
  draw(root, { player }, size) {
    const box = root.querySelector<HTMLElement>(".ledger") ?? el("div", "gunstar ledger");
    if (drewAlready(box, [player?.stage], size)) return;
    box.replaceChildren(el("strong", "", "Stage bosses"));
    finishes.forEach((boss, i) => {
      box.append(el(player?.stage === i + 1 ? "strong" : "div", "", i + 1 + "  " + boss));
    });
    root.replaceChildren(box);
  },
};
// The board and its challenges share a square counter.
// $40CBE stores the doubled square number and $41BB8 restores it.
// Order from the Dice Maze in Deeto's walkthrough.
export const squares = [
  "Start",
  "1",
  "Item",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "Item",
  "9",
  "10",
  "No gun",
  "11",
  "12",
  "Item",
  "Back",
  "Boss",
];
export function diceSquare(r: Uint8Array) {
  if (!diceRoom(r)) return null;
  const pos = u16(r, 0x8040) / 2;
  return Number.isInteger(pos) && pos < squares.length ? pos : null;
}
function drawBoard(root: HTMLElement, index: number) {
  const box = el("div", "gunstar ledger");
  const grid = el("div", "board");
  squares.forEach((name, i) => {
    const cell = el("div", "", name);
    cell.style.gridColumn = String(i === 0 ? 1 : i <= 8 ? i : i <= 10 ? 8 : 19 - i);
    cell.style.gridRow = String(i === 0 ? 2 : i <= 8 ? 1 : i <= 10 ? i - 7 : 4);
    if (index === i) cell.setAttribute("aria-current", "step");
    grid.append(cell);
  });
  const name = squares[index];
  box.append(
    el("strong", "", "Dice Maze"),
    grid,
    el("div", "", "Here  " + (Number(name) ? "Fight " : "") + name),
    el("small", "", "Numbers are fights. Back returns you to Start."),
  );
  root.replaceChildren(box);
}
const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, { map, player, square }, size) {
    if (square !== null) {
      if (root.dataset.square !== String(square) || !root.querySelector(".board")) drawBoard(root, square);
      root.dataset.square = String(square);
      return;
    }
    const box = root.querySelector<HTMLElement>(".eccomap") ?? el("div", "eccomap");
    if (drewAlready(box, [map, player?.stage, player?.firstOut], size)) return;
    if (!box.parentNode) root.replaceChildren(box);
    if (!map.on) {
      box.textContent = !player
        ? "Choose a stage"
        : player.stage === 2
          ? "No map here. The mine track loops."
          : player.stage === 3
            ? "No map here. The ship moves in separate columns."
            : player.stage === 6
              ? "No map here. The ship flies freely."
              : "Loading map";
      return;
    }
    let canvas = box.querySelector("canvas");
    if (!canvas) {
      canvas = el("canvas");
      box.replaceChildren(canvas, el("div", "note"));
    }
    const key = box.querySelector<HTMLElement>(".note")!;
    key.classList.add("map-key");
    key.textContent = player?.firstOut ? "Key   ➤ P2   □ View" : "Key   ➤ P1   □ View";
    paintMap(box, canvas, map, size);
  },
};
export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  panels: [statusPanel, mapPanel, goals].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  margin: look.wrap(statusPanel),
  quick: { label: "Map", panel: "map", key: "n" },
  style:
    look.css +
    eccoPagePanels(facts).style +
    `.board{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:calc(.45 * var(--mm));font-size:calc(3 * var(--mm));text-align:center}.board>div{display:grid;place-items:center;border:1px solid currentColor;min-height:calc(12 * var(--mm));overflow-wrap:anywhere}.board [aria-current]{background:var(--gs-text,#ffe392);color:var(--gs-back,#152239)}.gunstar{display:grid;gap:calc(1.5 * var(--mm));font-size:calc(5 * var(--mm))}.gunstar strong{color:#ffc74d}.gunstar b{font-size:1.7em;font-variant-numeric:tabular-nums}`,
  async observe() {
    const map = new EccoMapObserver(facts);
    let square: number | null = null;
    let player: View["player"] = null,
      gear: View["gear"] = null,
      gameStyle: GameStyleView | null = null;
    return {
      take(frame, ram, events) {
        if (ram) {
          player = status(ram);
          square = player ? diceSquare(ram) : null;
          gear = player ? equipment(ram) : null;
        }
        for (const event of events) gameStyle = gameStyleFromEvent(event) ?? gameStyle;
        map.take(frame, ram, events);
      },
      views: () => ({ player, square, gear, gameStyle, map: map.views() }),
    };
  },
};
