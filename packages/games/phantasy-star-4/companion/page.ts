// The party and the area map beside the game (Phantasy Star III's page loads this file too: its
// views have the same shape). Browser only. Both come from /companion/panels; draw.ts draws them
// (shared with pagepanels.ts).

import { drawParty } from "./draw.ts";
import { QUICK_MAP, STYLE, mapPanel } from "./pagepanels.ts";
import { quickMm } from "../../../companion-kit/src/pagepanels.ts";
import type { AreaView, PanelViews } from "../panels.ts";
import { shopPanel } from "./shop.ts";

type Panels = PanelViews;

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";
/** CSS pixels to a layout unit (`--mm`) in the column: the panel page's sizes, a little smaller for a desk. */
const MM = 3.6;
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: STYLE }));
$("maproot").style.setProperty("--mm", `${MM}px`);

/**
 * The map fills the room under the party rows, drawn by the panel page's map panel
 * (pagepanels.ts): one frame and scale per map however much is seen, each cell a whole number of pixels, the party's
 * arrow long enough to find; + and - or the mouse wheel zoom, a drag moves, Centre follows again.
 */
function drawMap(v: AreaView, goal?: string): void {
  const root = $("maproot");
  mapPanel.draw(root, { area: v, goal }, { width: Math.max(120, root.clientWidth), height: Math.max(120, root.clientHeight), mm: MM });
}

/** The latest panels from the server, for the map over the game (the player's Map button). */
let latest: Panels | null = null;

// The desktop companion normally stacks Party and Map. Only add a switch
// while comparing stock, so the map keeps its zoom and position underneath.
const shopRoot = document.createElement("div");
const switcher = document.createElement("button");
shopRoot.hidden = switcher.hidden = true;
shopRoot.style.cssText = "flex:1;min-height:0;margin:12px;--mm:" + MM + "px";
switcher.style.cssText = "min-height:36px;margin:6px 12px";
function showShop(on: boolean) {
  shopRoot.hidden = !on;
  $("party").hidden = $("maproot").hidden = on;
  switcher.textContent = on ? "Party and map" : "Shop";
}
switcher.onclick = () => showShop(!!shopRoot.hidden);

function drawShop(panels: Panels) {
  if (!panels.shop && switcher.hidden) return;
  if (!switcher.isConnected) {
    $("party").before(switcher, shopRoot);
  }
  if (!!panels.shop === switcher.hidden) {
    switcher.hidden = !panels.shop;
    showShop(!!panels.shop);
  }
  if (!shopRoot.hidden) shopPanel.draw(shopRoot, panels, { width: shopRoot.clientWidth, height: shopRoot.clientHeight, mm: MM });
}

async function tick(): Promise<void> {
  try {
    const panels = (await (await fetch("/companion/panels")).json()) as Panels;
    latest = panels;
    drawShop(panels);
    if (shopRoot.hidden) {
      drawParty($("party"), panels.party, panels.enemies);
      drawMap(panels.area, panels.goal);
    }
  } catch {
    // The server is not answering yet: what is drawn stays.
  }
  setTimeout(() => void tick(), latest?.shop ? 25 : 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(
      el: HTMLElement,
      game: unknown,
      place?: { storagePrefix?: string; canChangeGame?: boolean },
    ): {
      setQuickView(
        view: { label: string; key?: string; draw(root: HTMLElement, size: { width: number; height: number }): void } | null,
      ): void;
    };
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  const handle = player.mountPlayer($("gamehost"), chosen.game, chosen.place);
  // The same map laid over the game at one tap or key (N, or a controller button given it in Controls); the game pauses
  // while it is open. Its own zoom and drag, apart from the column's.
  handle.setQuickView({
    label: QUICK_MAP.label,
    key: QUICK_MAP.key,
    draw(root, size) {
      if (!latest) {
        root.textContent = "Waiting for the game";
        return;
      }
      const mm = quickMm(size.width, size.height);
      root.style.setProperty("--mm", `${mm}px`);
      mapPanel.draw(root, { area: latest.area }, { ...size, mm });
    },
  });
}
void tick();
