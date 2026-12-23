// What every Starflight panel shares on one page: the browser's storage, the one `ui`, the mounted
// panels and the tools they act and show with, and moving between panels (a place picked in one panel
// shown in another). Browser only; the panels are in deskpanels.ts, mappanel.ts and screen/.

import type { PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import type { SessionView } from "../session.ts";
import { newUi } from "./html.ts";
import type { ArtMapCanvas } from "../../shared/artmappanel.ts";
import type { MapDrawn, MapUnits } from "./map.ts";

export const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
export const keep = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // no storage: the choice lasts as long as the page
  }
};

/** What the player has opened, picked or switched: one for the page. */
export const ui = newUi(read);

export interface Mount {
  root: HTMLElement;
  /** The section the panel fills: the root itself on the PC page, a section under the status line on a surface. */
  el: HTMLElement;
  views: SessionView;
  size: PanelSize;
  tools?: PanelTools;
  fill(): void;
  drawn?: MapDrawn;
  units?: MapUnits;
  /** The game's own surface map (the shared art-map canvas), made with the map panel. */
  art?: ArtMapCanvas;
}
export const mounts = new Map<string, Mount>();
export const live = () => [...mounts.values()].filter((m) => m.el.isConnected);

/** Draws every panel on the page again with the views it has (something picked or opened changed). */
export function refresh(): void {
  for (const m of live()) m.fill();
}
export function act(action: unknown): void {
  live()
    .find((m) => m.tools)
    ?.tools?.act(action);
}
export function show(id: string): void {
  live()
    .find((m) => m.tools)
    ?.tools?.show(id);
  refresh();
}

export const drawnHtml = new WeakMap<Element, string>();
/** Sets an element's HTML only when it changed, so a button is never replaced under a finger. */
export function put(el: Element, html: string): boolean {
  if (drawnHtml.get(el) === html) return false;
  drawnHtml.set(el, html);
  el.innerHTML = html;
  return true;
}
export const $ = <T extends HTMLElement = HTMLElement>(m: Mount, sel: string) => m.el.querySelector<T>(sel)!;

/** What a panel does at its next drawing: fit the galaxy map, open a lead in the list, bring a journal line into sight. */
export const pending: { fit: boolean; lead: string | null; line: number | null } = { fit: false, lead: null, line: null };

/** Makes a place the destination (a star, any point, a lead), and brings it into view on the galaxy map. */
export function planTo(x: number, y: number, kind: "star" | "point" | "lead", lead: string | null = null): void {
  ui.picked = { x, y, star: kind === "star", lead };
  ui.mapView = "galaxy";
  ui.mapManual = true;
  pending.fit = true;
  show("map");
}
export function showOnMap(x: number, y: number): void {
  ui.view.follow = false;
  ui.view.cx = x;
  ui.view.cy = y;
  ui.view.scale = Math.max(ui.view.scale, 4);
  ui.mapView = "galaxy";
  ui.mapManual = true;
}
/** Centres the galaxy map on a lead and shows its pin (from the list, or the recap). */
export function showLeadOnMap(id: string): void {
  const l = live()[0]?.views.campaign.leads.find((x) => x.id === id);
  if (!l || !l.system) return;
  ui.selLead = id;
  showOnMap(l.system.x, l.system.y);
  if (!ui.pinsOn) ui.pinsOn = true;
  ui.tip = { id, pinned: true };
  show("map");
}
export function openLeadInList(id: string): void {
  ui.selLead = id;
  ui.tip = null;
  const l = live()[0]?.views.campaign.leads.find((x) => x.id === id);
  if (l && l.state !== "new" && !ui.showDone) ui.showDone = true;
  pending.lead = id;
  show("leads");
}
