// What the Might and Magic II panels share: how a panel asks for something, the settings button's
// action, the values every panel keeps between drawings, and the tap-to-walk state lines.

import type { PageViews, PanelAction, Settings } from "../../views.ts";

/** How a panel asks the game's logic for something (PanelTools.act; nothing where the page gives no tools). */
export type PanelAct = (action: unknown) => void;

/** The value after `now` in a setting's list, going round. */
export function nextOf<T>(list: { value: T }[], now: T): T {
  const i = list.findIndex((o) => o.value === now);
  return list[(i + 1) % list.length].value;
}

/** True while a walk the player asked for is under way. */
export const walking = (v: PageViews): boolean => v.walk?.state === "walking";
/** True when a walk can be asked for here and now: the setting on, in a town, the automap showing. */
export const canWalk = (v: PageViews): boolean => !!v.walk && v.walk.on && !v.walk.refused;
/** Tap to walk's one line: the walk's own (going, arrived, why it stopped), or why none can be asked for when a square is picked. */
export function walkLine(v: PageViews, picked: boolean): string {
  if (!v.walk || !v.walk.on) return "";
  if (v.walk.state !== "idle" && v.walk.text) return v.walk.text;
  return picked ? v.walk.refused : "";
}

export const setting = (act: PanelAct, settings: Partial<Settings>) => {
  const action: PanelAction = { kind: "set", settings };
  act(action);
};

/** A canvas of `css` by `cssHigh` CSS pixels whose own pixels are a whole multiple of `units` across. */
export function sizeCanvas(canvas: HTMLCanvasElement, css: number, cssHigh: number, units: number, unitsHigh: number): void {
  const scale = Math.max(1, Math.floor((css * (globalThis.devicePixelRatio || 1)) / units));
  if (canvas.width !== units * scale) canvas.width = units * scale;
  if (canvas.height !== unitsHigh * scale) canvas.height = unitsHigh * scale;
  canvas.style.width = `${css}px`;
  canvas.style.height = `${cssHigh}px`;
}

// The views last drawn in a panel and how it asks, for buttons made once: a button that was made
// again on every drawing (one a second, with the heartbeat) could lose a touch that began on the
// old one. For the same reason a list is drawn again only when what it shows has changed, which
// also keeps its scroll position and any open card.
export const latest = new WeakMap<HTMLElement, { v: PageViews; act: PanelAct }>();
const drawn = new WeakMap<HTMLElement, string>();
export function changed(host: HTMLElement, value: unknown): boolean {
  const key = JSON.stringify(value);
  if (drawn.get(host) === key) return false;
  drawn.set(host, key);
  return true;
}
export const part = (box: HTMLElement, selector: string) => box.querySelector<HTMLElement>(selector)!;
