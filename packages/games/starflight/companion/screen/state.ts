// What the player has opened or picked on the second-screen panels: one for the page, shared by
// every panel, so a place picked in Mission is the one the Map shows.

import type { SessionView } from "../../session.ts";

export type MapView = "galaxy" | "system" | "planet" | "surface";

export const st = {
  /** The map's view the player chose, or null to follow the game. */
  map: null as MapView | null,
  /** The planet picked in the system on show (its record in the game's table). */
  planet: null as number | null,
  /** The galaxy map's camera: its middle, device pixels to a map unit (0: as much as the fuel reaches), and whether it keeps to the ship. */
  camera: { x: 125, y: 110, zoom: 0, follow: true },
  /** Set when a place was picked from another panel: the map moves to show it and the ship. */
  show: false,
  /** Elements switched off on the surface map (their numbers). */
  oreOff: new Set<number>(),
  /** The surface map shows the whole planet, not the ground near the vehicle. */
  whole: false,
  ship: null as "ship" | "hold" | "crew" | null,
  fightOrders: false,
  mission: "next" as "next" | "leads" | "route",
  goal: null as string | null,
  lead: null as string | null,
  doneLeads: false,
  /** The goal whose message is opened on Mission's Next page. */
  said: null as string | null,
  /** The hint asked for and not yet confirmed. */
  hint: null as string | null,
  planets: "systems" as "systems" | "ore",
  system: null as string | null,
  log: "all" as "all" | "places",
  /** One line of answer to the last tap. */
  say: "",
};

/** The map's views there is something to show for now, the one that suits the moment first. */
export function mapViews(v: SessionView): MapView[] {
  const s = v.state,
    l = s?.location,
    out: MapView[] = [];
  if (l?.class === "surface" && v.surfaceMap) out.push("surface");
  if (l && (l.class === "surface" || l.inOrbit) && (s.planet || s.lastPlanet)) out.push("planet");
  if (l?.class === "system" && l.systemObjects.length) out.push("system");
  return [...out, "galaxy"];
}
/** The view the map shows now. */
export function mapView(v: SessionView): MapView {
  const views = mapViews(v);
  return st.map && views.includes(st.map) ? st.map : views[0];
}

let scene = "";
let pilotSaid = "";
/** A new place in the game, or a jump in time: what the player had turned to there is let go. */
export function noteScene(v: SessionView): void {
  const l = v.state?.location;
  // What the pilot last did or why it stopped is said once, until the next tap.
  const said = v.pilot && v.pilot.state !== "working" && v.pilot.state !== "idle" ? v.pilot.text : "";
  if (said !== pilotSaid) st.say = pilotSaid = said;
  const now = `${l?.class}|${!!l?.inOrbit}|${l?.screen?.startsWith("starport") ? l.screen : ""}|${!!v.state?.combat}|${v.status.jumps ?? 0}`;
  if (now === scene) return;
  const first = !scene;
  scene = now;
  if (first) return;
  st.map = null;
  st.planet = null;
  st.ship = null;
  st.fightOrders = false;
  st.camera.follow = true;
  st.say = "";
}

/** Another playthrough has come on show: nothing of the last one stays open. */
export function forgetOpened(): void {
  st.goal = st.lead = st.hint = st.system = null;
}
