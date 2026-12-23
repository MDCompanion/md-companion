// Fantastic Dizzy's status card and map beside the game on the PC. Browser only. Read from
// /companion/panels (?panels=1 shows the panels without the game); drawn by the panels of
// pagepanels.ts, the same as the panel page. The panels' buttons post their actions to
// /companion/act; the map reads the area pictures the companion keeps from /companion/kept, as the
// standalone page reads its store.

import type { DizzyViews } from "../companion.ts";
import { STYLE, mapPanel, statusPanel } from "./pagepanels.ts";

const $ = (id: string) => document.getElementById(id)!;
const alone = new URLSearchParams(location.search).get("panels") === "1";
/** CSS pixels to a layout unit (`--mm`) in the column: the panel page's sizes, a little smaller for a desk. */
const MM = 3.6;
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: STYLE }));
$("companion").style.setProperty("--mm", `${MM}px`);

let last: DizzyViews | null = null;
/** The companion's kept records, read from the host (the panels only read). */
const store = {
  get: async (key: string): Promise<Uint8Array | null> => {
    const r = await fetch(`/companion/kept?name=${encodeURIComponent(key)}`);
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  },
  set: async () => {},
  keys: async () => [] as string[],
};
const tools = {
  store,
  act: (action: unknown) => {
    void fetch("/companion/act", { method: "POST", body: JSON.stringify(action) })
      .then((r) => r.json() as Promise<DizzyViews>)
      .then((v) => draw(v))
      .catch(() => {});
  },
  redraw: () => {
    if (last) draw(last);
  },
  show: () => {},
};

function draw(v: DizzyViews): void {
  last = v;
  const s = $("statusroot");
  statusPanel.draw(s, v, { width: Math.max(120, s.clientWidth), height: 10000, mm: MM }, tools);
  const m = $("maproot");
  mapPanel.draw(m, v, { width: Math.max(120, m.clientWidth - 24), height: Math.max(120, m.clientHeight - 20), mm: MM }, tools);
}

async function tick(): Promise<void> {
  try {
    draw((await (await fetch("/companion/panels")).json()) as DizzyViews);
  } catch {
    // The server is not answering yet: what is drawn stays.
  }
  setTimeout(() => void tick(), 250);
}
addEventListener("resize", () => {
  if (last) draw(last);
});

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
