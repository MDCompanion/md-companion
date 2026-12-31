// The Map and World panels of Might and Magic II: the automap with tap to pick a square, the pin
// list and tap to walk; the world map beside it.

import type { PanelSize } from "../../../../companion-kit/src/pagepanels.ts";
import { OWN_DRAG_ATTR } from "../../../../companion-kit/src/pagepanels.ts";
import { AUTOMAP_MODES, SIZE, routeTo } from "../../panels.ts";
import type { LayoutView } from "../../layout.ts";
import { STOCK_PINS } from "../../views.ts";
import { wayFor } from "../../walk.ts";
import type { PageViews, PanelAction } from "../../views.ts";
import { drawAutomap, drawWorldMap } from "../draw.ts";
import { el } from "../../../shared/dom.ts";
import { canWalk, nextOf, sayLevel, setting, sizeCanvas, walkLine, walking } from "./shared.ts";
import type { PanelAct } from "./shared.ts";

/** A touch held this long on a square asks for the pin list when it is let go. */
export const HOLD_MS = 500;

/** The colour of each stock pin's dot on the map; any other note keeps the map's own pink. */
const PIN_COLOURS: Record<string, string> = {
  locked: "#e0b15a",
  "come back": "#6fb3e0",
  danger: "#e06060",
  shop: "#7fd08f",
  quest: "#b08ae8",
};

// What the panels remember between drawings on this page (never sent anywhere): the square
// picked on the map and whether the pin list is open.
let target: { area: number; x: number; y: number } | null = null;
let pinsOpen = false;

/** The line under the map for the picked square: where, how far, and its pin or note. */
export function pickedLine(v: PageViews["automap"], picked: { x: number; y: number }, way: { x: number; y: number }[] | null): string {
  const note = v.notes.find((n) => n.x === picked.x && n.y === picked.y);
  const here = v.party && v.party.x === picked.x && v.party.y === picked.y;
  return (
    `Square ${picked.x}, ${picked.y}: ` +
    (here ? "the party is here." : way ? `${way.length} ${way.length === 1 ? "step" : "steps"}.` : "no way known yet.") +
    (note ? ` Pin: ${note.text}.` : "")
  );
}

/** The square of a 16 by 16 map under a point of its canvas; y 0 is the bottom row. Null when outside. */
export function squareAt(
  box: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  if (box.width <= 0 || box.height <= 0) return null;
  const x = Math.floor(((clientX - box.left) / box.width) * SIZE);
  const y = SIZE - 1 - Math.floor(((clientY - box.top) / box.height) * SIZE);
  return x >= 0 && y >= 0 && x < SIZE && y < SIZE ? { x, y } : null;
}

/**
 * The line under the map with Full layout on and no square picked. `usual` is the panel's own line:
 * how to use the automap, or why it shows nothing.
 */
export function layoutLine(layout: LayoutView, automap: boolean, usual: string): string {
  if (layout.why) return `${layout.why} ${usual}`;
  if (!layout.cells.length) return usual;
  const key = "Bright: walked. Dim: not yet.";
  return `${layout.record ? `${layout.record} ` : ""}${key} ${automap ? usual : "Ways and pins need the Automap."}`;
}

interface MapParts {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  title: HTMLElement;
  at: HTMLElement;
  picked: HTMLElement;
  pin: HTMLButtonElement;
  clear: HTMLButtonElement;
  mode: HTMLButtonElement;
  /** Tap to walk: the picked square's "Walk there", Stop while a walk is on, the setting, and the one line that says what it is doing. */
  walk: HTMLButtonElement;
  stop: HTMLButtonElement;
  walkMode: HTMLButtonElement;
  layoutMode: HTMLButtonElement;
  walkLine: HTMLElement;
  pins: HTMLElement;
  pinsTitle: HTMLElement;
  remove: HTMLButtonElement;
  /** The latest views and how to ask: the handlers made once use whatever was drawn last. */
  now: { v: PageViews; size: PanelSize; act: PanelAct } | null;
}

const maps = new WeakMap<HTMLElement, MapParts>();

function buildMap(root: HTMLElement): MapParts {
  const box = el("div", "mm2 map");
  const canvas = el("canvas");
  const side = el("div", "side");
  const title = el("div", "title");
  const at = el("div", "small");
  const picked = el("div", "small grow");
  const buttons = el("div", "buttons");
  const pin = el("button", "", "Pin");
  const clear = el("button", "", "Clear");
  const mode = el("button");
  const walk = el("button", "", "Walk there");
  const stop = el("button", "on", "Stop walking");
  // The settings each take a row of their own: their labels are long. Under a map the last two share one.
  const walkMode = el("button", "wholerow sharedrow");
  const layoutMode = el("button", "wholerow sharedrow");
  mode.className = "wholerow";
  const walkLine = el("div", "small walkline");
  buttons.append(stop, walk, pin, clear, mode, layoutMode, walkMode);
  side.append(title, at, picked, walkLine, buttons);
  const pins = el("div", "pins");
  pins.hidden = true;
  const pinsTitle = el("div", "title");
  pins.append(pinsTitle);
  const parts: MapParts = {
    box,
    canvas,
    title,
    at,
    picked,
    pin,
    clear,
    mode,
    walk,
    stop,
    walkMode,
    layoutMode,
    walkLine,
    pins,
    pinsTitle,
    remove: el("button", "", "Remove pin"),
    now: null,
  };
  const redraw = () => parts.now && drawMap(root, parts.now.v, parts.now.size, parts.now.act);
  const drop = (text: string) => {
    if (parts.now && target) {
      const action: PanelAction = { kind: "note", ...target, text };
      parts.now.act(action);
    }
    pinsOpen = false;
    redraw();
  };
  for (const name of STOCK_PINS) {
    const b = el("button", "", name);
    b.dataset.pin = name;
    b.addEventListener("click", () => drop(name));
    pins.append(b);
  }
  parts.remove.addEventListener("click", () => drop(""));
  const back = el("button", "", "Back");
  back.addEventListener("click", () => {
    pinsOpen = false;
    redraw();
  });
  pins.append(parts.remove, back);
  pin.addEventListener("click", () => {
    pinsOpen = !!target;
    redraw();
  });
  clear.addEventListener("click", () => {
    target = null;
    redraw();
  });
  mode.addEventListener(
    "click",
    () => parts.now && setting(parts.now.act, { automap: nextOf(AUTOMAP_MODES, parts.now.v.settings.automap) }),
  );
  walkMode.addEventListener("click", () => parts.now && setting(parts.now.act, { walk: !parts.now.v.settings.walk }));
  layoutMode.addEventListener("click", () => parts.now && setting(parts.now.act, { layout: !parts.now.v.settings.layout }));
  walk.addEventListener("click", () => {
    if (!parts.now || !target) return;
    const action: PanelAction = { kind: "walk", ...target };
    parts.now.act(action);
    pinsOpen = false;
    redraw();
  });
  stop.addEventListener("click", () => {
    const action: PanelAction = { kind: "stopwalk" };
    parts.now?.act(action);
  });

  // A tap picks a square; a second tap on it, or a hold, asks for the pin list. All on release.
  let down: { x: number; y: number; at: number } | null = null;
  canvas.setAttribute(OWN_DRAG_ATTR, "");
  canvas.addEventListener("pointerdown", (e) => {
    const s = squareAt(canvas.getBoundingClientRect(), e.clientX, e.clientY);
    down = s ? { ...s, at: performance.now() } : null;
  });
  canvas.addEventListener("pointercancel", () => (down = null));
  canvas.addEventListener("pointerup", (e) => {
    const v = parts.now?.v.automap;
    const s = squareAt(canvas.getBoundingClientRect(), e.clientX, e.clientY);
    const started = down;
    down = null;
    if (!v || !v.on || !s || !started || started.x !== s.x || started.y !== s.y) return;
    const again = !!target && target.area === v.area && target.x === s.x && target.y === s.y;
    target = { area: v.area, x: s.x, y: s.y };
    pinsOpen = again || performance.now() - started.at >= HOLD_MS;
    redraw();
  });
  box.append(canvas, side, pins);
  root.replaceChildren(box);
  maps.set(root, parts);
  return parts;
}

export function drawMap(root: HTMLElement, v: PageViews, size: PanelSize, act: PanelAct): void {
  const made = maps.get(root);
  const parts = made && made.box.parentElement === root ? made : buildMap(root);
  parts.now = { v, size, act };
  const map = v.automap;
  let way: { x: number; y: number }[] | null = null;
  if (target && (!map.on || target.area !== map.area)) {
    target = null;
    pinsOpen = false;
  }
  // Beside the map on a wide surface (the Duo's bottom screen), under it on a tall one (the column beside the game).
  const wide = size.width >= size.height * 1.25;
  parts.box.classList.toggle("tall", !wide);
  const edge = Math.floor(
    Math.max(0, wide ? Math.min(size.height, size.width - size.mm * 30) : Math.min(size.width, size.height - size.mm * 46)),
  );
  const layout = v.layout?.cells.length ? v.layout : undefined;
  parts.canvas.hidden = (!map.on && !layout) || edge < SIZE;
  if (!parts.canvas.hidden) {
    sizeCanvas(parts.canvas, edge, edge, SIZE, SIZE);
    // The way shown is the way a walk would take (walk.ts goes round a service's square when it can); a walk under way shows what is left of it.
    const going = walking(v);
    way = going
      ? v.walk.way
      : map.party && target
        ? canWalk(v)
          ? wayFor(map, target)
          : routeTo(map.cells, map.party, target, map.outdoor)
        : null;
    drawAutomap(parts.canvas, map, way, going ? v.walk.target : target, layout);
    // Each stock pin in its own colour over the map's dot.
    const ctx = parts.canvas.getContext("2d")!;
    const cell = parts.canvas.width / SIZE;
    for (const n of map.notes) {
      const colour = PIN_COLOURS[n.text];
      if (!colour) continue;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(n.x * cell + cell * 0.78, (SIZE - 1 - n.y) * cell + cell * 0.24, cell * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
    parts.picked.textContent = target
      ? pickedLine(map, target, way)
      : canWalk(v)
        ? "Tap a square, then Walk there. Tap again or hold for pins."
        : "Tap a square for directions. Tap again or hold for pins.";
  } else {
    parts.picked.textContent = map.why;
  }
  if (!target && v.layout?.on) parts.picked.textContent = layoutLine(v.layout, map.on, parts.picked.textContent ?? "");
  parts.title.textContent = map.on ? map.title : "Automap";
  parts.at.textContent = [
    map.on && map.party ? `x ${map.party.x}, y ${map.party.y}, facing ${map.party.facing}` : "",
    v.calendar.text,
    ...v.calendar.warnings,
  ]
    .filter(Boolean)
    .join(". ");
  // One row of buttons: the pin and Clear for a picked square, the Automap setting otherwise.
  parts.pin.hidden = !target;
  parts.clear.hidden = !target;
  parts.mode.hidden = !!target;
  // Tap to walk: its setting beside the Automap setting; "Walk there" for a picked square with the setting on; Stop while walking.
  const here = !!target && !!map.party && map.party.x === target.x && map.party.y === target.y;
  parts.layoutMode.hidden = !!target;
  parts.layoutMode.textContent = `Full layout: ${v.settings.layout ? "On" : "Off"}`;
  parts.layoutMode.classList.toggle("on", !!v.settings.layout);
  parts.walkMode.hidden = !!target;
  parts.walkMode.textContent = `Tap to walk: ${v.settings.walk ? "On" : "Off"}`;
  parts.walkMode.classList.toggle("on", !!v.settings.walk);
  parts.stop.hidden = !walking(v);
  parts.walk.hidden = !target || !v.walk?.on || walking(v);
  parts.walk.disabled = !canWalk(v) || here || !way;
  parts.walkLine.textContent = walkLine(v, !!target);
  parts.walkLine.className = `small walkline ${v.walk?.state ?? ""}`;
  const automap = AUTOMAP_MODES.find((m) => m.value === v.settings.automap)?.label ?? "";
  sayLevel(parts.mode, "Automap", automap, `Automap: ${v.settings.automap === "with" ? "Skill" : automap}`);
  parts.pins.hidden = !pinsOpen || !target;
  if (!parts.pins.hidden && target) {
    const note = map.notes.find((n) => n.x === target!.x && n.y === target!.y);
    parts.pinsTitle.textContent = `Pin on square ${target.x}, ${target.y}` + (note ? ` (now: ${note.text})` : "");
    parts.remove.disabled = !note;
    for (const b of parts.pins.querySelectorAll<HTMLElement>("button[data-pin]"))
      b.classList.toggle("on", !!note && note.text === b.dataset.pin);
  }
}

export function drawWorldPanel(root: HTMLElement, v: PageViews, size: PanelSize): void {
  let box = root.querySelector<HTMLElement>(".mm2.world");
  if (!box) {
    box = el("div", "mm2 world");
    const side = el("div", "side");
    side.append(
      el("div", "title"),
      el("div", "small why"),
      el("div", "small", "Party: white, red ring. Town: yellow. Castle: pink. Cave: orange."),
    );
    box.append(el("canvas"), side);
    root.replaceChildren(box);
  }
  const canvas = box.querySelector("canvas")!;
  const wide = size.width >= size.height * 1.6;
  box.classList.toggle("tall", !wide);
  // Five sectors across and four down, 16 squares each: 5 to 4.
  const high = Math.floor(
    Math.max(0, wide ? Math.min(size.height, (size.width - size.mm * 28) * 0.8) : Math.min(size.width * 0.8, size.height - size.mm * 22)),
  );
  canvas.hidden = !v.world.on || high < 64;
  if (!canvas.hidden) {
    sizeCanvas(canvas, high * 1.25, high, 5 * SIZE, 4 * SIZE);
    drawWorldMap(canvas, v.world);
  }
  box.querySelector(".title")!.textContent = v.world.on ? v.world.where : "World map";
  box.querySelector(".why")!.textContent = v.world.why;
}
