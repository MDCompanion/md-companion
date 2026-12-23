// Moving between panels: a place picked anywhere is shown on the galaxy map.

import type { Point } from "../../core/session/planner.ts";
import { ui } from "../panelstate.ts";
import type { Mount } from "../panelstate.ts";
import { st } from "./state.ts";

/** Makes a place the destination, without leaving the panel. */
export function pick(m: Mount, to: Point, lead: string | null = null): void {
  ui.picked = { x: to.x, y: to.y, star: m.views.stars.some((s) => s.x === to.x && s.y === to.y), lead };
  st.map = "galaxy";
  st.show = true;
}

/** Makes a place the destination and turns to the map with it and the ship in sight. */
export function pickPlace(m: Mount, to: Point, lead: string | null = null): void {
  pick(m, to, lead);
  m.tools?.show("map");
}
