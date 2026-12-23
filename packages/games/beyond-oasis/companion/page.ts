// Beyond Oasis's status and room map beside the game on the PC. Browser only. Read from
// /companion/panels (host.ts) and drawn by the same panels as the second screen (pagepanels.ts).

import { STYLE, pagePanels } from "./pagepanels.ts";
import { OFF } from "../panels.ts";
import type { OasisViews } from "../panels.ts";

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

const style = document.createElement("style");
style.textContent = pagePanels.style ?? STYLE;
document.head.append(style);

let preferred = "items";
let latest = OFF;
for (const button of document.querySelectorAll<HTMLButtonElement>("nav [data-tab]")) {
  button.onclick = () => {
    preferred = button.dataset.tab!;
    draw(latest);
  };
}
function draw(views: OasisViews): void {
  const column = $("companion");
  const mm = parseFloat(getComputedStyle(column).getPropertyValue("--mm")) || 3.6;
  const width = column.clientWidth - 24;
  latest = views;
  const active = views.inventory?.menu ? "items" : preferred;
  for (const button of document.querySelectorAll<HTMLButtonElement>("nav [data-tab]")) {
    button.setAttribute("aria-pressed", String(button.dataset.tab === active));
    button.disabled = !!views.inventory?.menu && button.dataset.tab !== "items";
  }
  const status = pagePanels.panels.find((p) => p.id === active)!;
  const map = pagePanels.panels.find((p) => p.id === "map")!;
  status.draw($("status"), views, { width, height: 60 * mm, mm });
  map.draw($("map"), views, { width, height: Math.max(200, column.clientHeight - $("map").offsetTop), mm });
}

async function tick(): Promise<void> {
  try {
    draw((await (await fetch("/companion/panels")).json()) as OasisViews);
  } catch {
    draw(OFF);
  }
  setTimeout(() => void tick(), 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(el: HTMLElement, game: unknown, place?: { storagePrefix?: string; canChangeGame?: boolean }): void;
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  player.mountPlayer($("gamehost"), chosen.game, chosen.place);
}
void tick();
