// Light Crusader's jump helper and status card beside the game on the PC. Browser only. Read from
// /companion/panels (host.ts) and drawn by the same panels as the second screen and over layer
// (pagepanels.ts).

import { STYLE, pagePanels } from "./pagepanels.ts";
import { OFF } from "../panels.ts";
import type { LcViews } from "../panels.ts";

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

const style = document.createElement("style");
style.textContent = STYLE;
document.head.append(style);

const jumpPanel = pagePanels.panels.find((p) => p.id === "jump")!;
const statusPanel = pagePanels.panels.find((p) => p.id === "status")!;

function draw(views: LcViews): void {
  const column = $("companion");
  const mm = parseFloat(getComputedStyle(column).getPropertyValue("--mm")) || 3.6;
  const width = Math.max(180, column.clientWidth - 24);
  jumpPanel.draw($("jump"), views, { width, height: 78 * mm, mm });
  statusPanel.draw($("status"), views, { width, height: 68 * mm, mm });
}

async function tick(): Promise<void> {
  try {
    draw((await (await fetch("/companion/panels")).json()) as LcViews);
  } catch {
    draw(OFF);
  }
  setTimeout(() => void tick(), 80);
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
