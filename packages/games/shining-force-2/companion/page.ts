// The companion's page: receives the host's view and live updates (server-sent events from
// /companion/events, host.ts), picks a layout from the room it has, and draws the panels
// (panels/*.ts). With the game on the same page it also mounts the player beside them; with
// ?panels=1 it is the companion alone, for a window of its own (the game runs in the first one,
// and this page must not ask for the game: that would take it from the page that runs it).
// Browser only.
//
// Layouts, from the size of #companion (and the device):
//   handheld  exactly the handheld's lower screen (about 1280 x 960 and touch, or ?layout=handheld):
//             one panel, large tabs along the bottom; the panel follows the game unless pinned
//   roomy     a whole large screen: the battle or the map, the party, and a third panel side by side
//   wide      the battle or the map beside one more panel
//   tall, single   one panel at a time (a column beside the game)
// The panel follows the game (battle in a battle, maps while exploring, items in a shop, party in
// a church or menu) until the player picks a tab; that tab is then pinned (marked) until it is
// picked again.

import { panelFor, sceneOf } from "../panels.ts";
import type { JournalLine, LiveView, PanelView } from "../panels.ts";
import { emptyView, esc, panelContext, recapDue, recapHtml, recapKey as recapKeyOf, status } from "./ui.ts";
import type { Layout, Panel, PanelContext, Why } from "./ui.ts";
import { panel as battle } from "./panels/battle.ts";
import { panel as party } from "./panels/party.ts";
import { panel as items } from "./panels/items.ts";
import { panel as maps } from "./panels/maps.ts";
import { panel as journal } from "./panels/journal.ts";
import { pixels } from "./pixels.ts";

const PANELS: Panel[] = [battle, maps, party, items, journal];
const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

const remembered = (k: string): string | null => {
  try {
    return localStorage.getItem(`sf2c.${k}`);
  } catch {
    return null;
  }
};
const remember = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(`sf2c.${k}`);
    else localStorage.setItem(`sf2c.${k}`, v);
  } catch {
    // private window: the choice lasts for this visit only
  }
};

let view: PanelView | null = null;
let live: LiveView = { connected: false, scene: "", frame: 0, map: null, position: null, money: null, battle: null };
let lines: JournalLine[] = [];
let layout: Layout | "" = "";
// A pinned tab lasts for this visit only: on the next visit the panel follows the game again.
let pinned: string | null = null;
let following = "maps";
const bodies = new Map<string, HTMLElement>();
const shownIn = new Map<string, string>(); // panel id -> slot

async function setLabel(what: string, index: number, label: string): Promise<boolean> {
  try {
    const res = await fetch("/companion/label", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ what, index, label }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function context(): PanelContext {
  return panelContext(view ?? emptyView(), live, lines, (layout || "single") as Layout, setLabel);
}

/** Builds each panel's section once. */
function build(): void {
  const main = document.querySelector("main")!;
  for (const p of PANELS) {
    const sec = document.createElement("section");
    sec.className = "panel";
    sec.id = `p-${p.id}`;
    sec.innerHTML = `<h3>${esc(p.title)}</h3>`;
    const body = document.createElement("div");
    body.className = "body";
    sec.appendChild(body);
    main.appendChild(sec);
    bodies.set(p.id, body);
  }
}

function draw(p: Panel, why: Why): void {
  const body = bodies.get(p.id)!;
  try {
    p.render(body, context(), why);
  } catch (e) {
    console.error(`panel ${p.id}:`, e);
    body.innerHTML = `<div class="failed">This panel could not be drawn from what was received. The rest of the companion is unaffected.</div>`;
  }
}

/** Which panel the game's screen suggests (scene kinds: scene.ts). */
function suggested(): string {
  return panelFor(sceneOf(live)) ?? "maps";
}

/** The panels on show now, by slot. */
function placement(): { a: string; b: string | null; c: string | null; tabs: string[]; active: string } {
  const big = live.battle ? "battle" : "maps";
  const chosen = pinned ?? following;
  if (layout === "roomy") {
    const rest = PANELS.map((p) => p.id).filter((id) => id !== big && id !== "party");
    const c = rest.includes(chosen) ? chosen : rest.includes(remembered("third") ?? "") ? remembered("third")! : "journal";
    return { a: big, b: "party", c, tabs: rest, active: c };
  }
  if (layout === "wide") {
    const rest = PANELS.map((p) => p.id).filter((id) => id !== big);
    const b = rest.includes(chosen) ? chosen : "party";
    return { a: big, b, c: null, tabs: rest, active: b };
  }
  const all = PANELS.map((p) => p.id);
  return { a: all.includes(chosen) ? chosen : "maps", b: null, c: null, tabs: all, active: all.includes(chosen) ? chosen : "maps" };
}

function arrange(why: Why): void {
  if (!layout) return;
  const place = placement();
  const slots: Record<string, string> = { [place.a]: "a" };
  if (place.b) slots[place.b] = "b";
  if (place.c) slots[place.c] = "c";
  for (const p of PANELS) {
    const sec = $(`p-${p.id}`);
    const slot = slots[p.id] ?? "";
    sec.className = `panel${slot ? ` slot-${slot}` : ""}`;
    const was = shownIn.get(p.id) ?? "";
    shownIn.set(p.id, slot);
    if (slot && (was !== slot || why !== "show")) draw(p, was !== slot ? "show" : why);
  }
  const tabs = $("tabs");
  const ctx = context();
  // The buttons are made once per set of tabs and then only updated in place: replacing a
  // button between a press and its release would lose a tap.
  const ids = place.tabs.join(",");
  if (ids !== tabIds) {
    tabIds = ids;
    tabs.innerHTML = place.tabs
      .map((id) => `<button data-tab="${id}">${esc(PANELS.find((x) => x.id === id)!.title)}<span class="tabcount"></span></button>`)
      .join("");
  }
  for (const b of Array.from(tabs.querySelectorAll("button[data-tab]")) as HTMLElement[]) {
    const id = b.dataset.tab!;
    const p = PANELS.find((x) => x.id === id)!;
    let count = "";
    try {
      count = p.count ? p.count(ctx) : "";
    } catch {
      count = "";
    }
    const on = id === place.active;
    const cls = `${on ? "on" : ""}${on && pinned === id ? " pin" : ""}`;
    if (b.className !== cls) b.className = cls;
    b.setAttribute("aria-pressed", String(on));
    const span = b.querySelector(".tabcount")!;
    if (span.textContent !== count) span.textContent = count;
  }
}
let tabIds = "";

function choose(id: string, byPlayer: boolean): void {
  if (byPlayer) {
    // Picking the pinned tab again lets the panel follow the game once more.
    if (pinned === id && placement().active === id && layout !== "roomy") pinned = null;
    else pinned = id;
    if (layout === "roomy") remember("third", id);
  }
  arrange("show");
}

function pickLayout(): void {
  const c = $("companion");
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (!w || !h) return; // hidden
  const forced = query.get("layout");
  const touch = matchMedia("(pointer: coarse)").matches;
  const handheldSize = Math.abs(w - 1280) <= 40 && Math.abs(h - 960) <= 60;
  const next: Layout =
    forced === "handheld" || forced === "roomy" || forced === "wide" || forced === "tall" || forced === "single"
      ? (forced as Layout)
      : handheldSize && (touch || alone)
        ? "handheld"
        : w >= 1800 && h >= 820
          ? "roomy"
          : w >= 900 && w > h * 1.15
            ? "wide"
            : h >= 640
              ? "tall"
              : "single";
  if (next !== layout) {
    for (const l of ["roomy", "wide", "tall", "single", "handheld"]) document.documentElement.classList.toggle(`l-${l}`, l === next);
    layout = next;
    for (const id of shownIn.keys()) shownIn.set(id, "");
    arrange("show");
  }
}

function header(): void {
  $("dot").className = `dot${live.connected ? " on" : ""}`;
  $("conn").textContent = live.connected ? "" : alone ? "game not running" : "waiting for the game";
  const v = view;
  const { where, scene, money } = status(v, live);
  $("where").textContent = where;
  $("scene").textContent = scene;
  $("money").textContent = money === null ? "" : `${money.toLocaleString()} gold`;
  $("camp").textContent = v && v.playthrough ? `Playthrough: ${v.label}` : "";
  $("recapbtn").hidden = !(v && v.recap);
  // A log with no earlier session must not keep the previous log's recap on screen.
  if (!(v && v.recap)) $("recap").hidden = true;
}

let recapKey = "";
function renderRecap(): void {
  const r = view?.recap;
  const box = $("recap");
  if (!r) {
    box.hidden = true;
    return;
  }
  box.innerHTML = `<button class="rclose" aria-label="Close">×</button>${recapHtml(r, context(), lines)}`;
  box.hidden = false;
}
$("recap").addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest(".rclose")) {
    $("recap").hidden = true;
    remember("recapSeen", recapKey);
  }
});
$("recapbtn").addEventListener("click", () => {
  if (!$("recap").hidden) $("recap").hidden = true;
  else renderRecap();
});
function maybeRecap(): void {
  const key = recapKeyOf(view);
  if (!key || key === recapKey) return;
  recapKey = key;
  if (recapDue(view, remembered("recapSeen"))) renderRecap();
}

$("camp").addEventListener("click", async () => {
  if (!view || !view.playthrough) return;
  const label = prompt("Name this playthrough (leave empty to use its tag):", view.label === view.playthrough ? "" : view.label);
  if (label !== null) await context().setLabel("playthrough", 0, label);
});
$("tabs").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button[data-tab]") as HTMLElement | null;
  if (b) choose(b.dataset.tab!, true);
});

function connect(): void {
  const es = new EventSource("/companion/events");
  es.addEventListener("view", (e) => {
    const was = view?.playthrough;
    view = JSON.parse((e as MessageEvent).data) as PanelView;
    if (was !== view.playthrough) recapKey = "";
    header();
    maybeRecap();
    arrange("view");
  });
  es.addEventListener("lines", (e) => {
    const d = JSON.parse((e as MessageEvent).data) as { reset: boolean; lines: JournalLine[] };
    lines = d.reset ? d.lines : lines.concat(d.lines);
    if (shownIn.get("journal")) draw(journal, "lines");
  });
  es.addEventListener("live", (e) => {
    const before = suggested();
    live = JSON.parse((e as MessageEvent).data) as LiveView;
    header();
    const now = suggested();
    if (now !== before || following !== now) {
      following = now;
      arrange("show");
    }
    for (const p of PANELS) if (shownIn.get(p.id)) draw(p, "live");
  });
  es.onerror = () => {
    live = { ...live, connected: false };
    header();
  };
}

pixels.dpr = window.devicePixelRatio || 1;
pixels.redraw = () => {
  for (const p of PANELS) if (shownIn.get(p.id)) draw(p, "live");
};
build();
new ResizeObserver(pickLayout).observe($("companion"));
pickLayout();
header();
connect();
if (alone) document.title = "Shining Force II companion";
else {
  // The game on this page, the panels beside it (the player's Companion menu places them).
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(el: HTMLElement, game: unknown, place?: { storagePrefix?: string; canChangeGame?: boolean }): void;
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  // place keeps this game's settings under its own prefix (the first game's prefix is empty).
  player.mountPlayer($("gamehost"), chosen.game, chosen.place);
}
