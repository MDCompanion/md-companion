// Shining in the Darkness's automap and party beside the game on the PC. Browser only. Read from
// /companion/panels (host.ts) and drawn by the same panels as the second screen (pagepanels.ts).

import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { STYLE, pagePanels } from "./pagepanels.ts";
import { OFF } from "../panels.ts";
import type { SitdViews } from "../panels.ts";

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

const style = document.createElement("style");
style.textContent = STYLE;
document.head.append(style);

let lastViews: SitdViews = OFF;

const tools: PanelTools = {
  store: null,
  act(action) {
    void fetch("/companion/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(action),
    })
      .then((r) => r.json())
      .then((v) => draw(v as SitdViews))
      .catch(() => {});
  },
  redraw() {
    draw(lastViews);
  },
  show() {},
};

function draw(views: SitdViews): void {
  lastViews = views;
  const column = $("companion");
  const mm = parseFloat(getComputedStyle(column).getPropertyValue("--mm")) || 3.6;
  const width = Math.max(160, column.clientWidth - 24);
  const [map, party] = pagePanels.panels;
  map.draw($("map"), views, { width, height: Math.max(240, width + 24 * mm), mm }, tools);
  party.draw($("party"), views, { width, height: 60 * mm, mm }, tools);
}

async function tick(): Promise<void> {
  try {
    draw((await (await fetch("/companion/panels")).json()) as SitdViews);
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
