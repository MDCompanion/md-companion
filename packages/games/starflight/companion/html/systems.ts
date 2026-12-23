// The Systems panel: the travel log, newest first (the current one first and open).

import type { TravelPlanet, TravelSystem } from "../../core/session/travel.ts";
import { countText, esc, hereSystem, PSTATE_COLOUR, STAR_COLOURS } from "../html.ts";
import type { Ui } from "../html.ts";
import type { SessionView } from "../../session.ts";
import { richnessNow } from "../../core/ram/decode.ts";
import { ELEMENT_NAMES } from "../../core/ram/trade.ts";

type V = SessionView;

const PSTATE_TEXT: Record<string, string> = { scanned: "scanned", orbited: "orbited", landed: "landed on", unvisited: "not visited" };
const STAR_LETTER: Record<number, string> = { 10: "M", 11: "K", 12: "G", 13: "F", 14: "A", 15: "B or O" };

/** A landing site is a planet-map cell (128 by 64); in degrees as the surface view's grid labels them. */
function cellText(c: { x: number; y: number }): string {
  const lon = Math.round(((c.x + 0.5) / 128) * 360 - 180),
    lat = Math.round(90 - ((c.y + 0.5) / 64) * 180);
  return (
    "about " + (lat === 0 ? "0" : Math.abs(lat) + (lat > 0 ? "N" : "S")) + " " + (lon === 0 ? "0" : Math.abs(lon) + (lon < 0 ? "W" : "E"))
  );
}
/** A scanned planet's four elements, and its richness now (the game's own number, 0-127; read live). */
function mineralRows(v: V, p: TravelPlanet): string {
  if (!p.minerals) return "";
  const m = v.state?.minerals,
    rich = m ? richnessNow(m, p.minerals.place, v.state!.location.class === "surface") : null;
  return (
    "<tr><td>Minerals</td><td>" +
    p.minerals.elements.map((e) => esc(ELEMENT_NAMES[e] ?? "?")).join(", ") +
    "</td></tr>" +
    (rich == null ? "" : "<tr><td>Richness</td><td>" + rich + " of 127</td></tr>")
  );
}
function travelMatches(s: TravelSystem, q: string): boolean {
  const n = q.match(/\d+/g);
  if (!n) return true;
  const sx = String(s.x),
    sy = String(s.y);
  return n.length >= 2 ? sx.startsWith(n[0]) && sy.startsWith(n[1]) : sx.startsWith(n[0]) || sy.startsWith(n[0]);
}
function planetRow(v: V, ui: Ui, sys: TravelSystem, p: TravelPlanet, inPlanet: boolean): string {
  const id = sys.key + "|" + p.key,
    open = ui.openPlanets.has(id),
    can = p.state !== "unvisited";
  const num = p.number != null ? p.number : "?";
  const meta: string[] = [];
  if (p.orbits) meta.push("orbited " + p.orbits + "×");
  if (p.landings) meta.push("landed " + p.landings + "×");
  const labels = Object.keys(p.readouts || {});
  if (labels.length) meta.push(labels.length + (labels.length === 1 ? " scan result" : " scan results"));
  const tag = inPlanet ? (v.state!.location.class === "surface" ? "landed here" : "in orbit now") : "";
  let h =
    '<div class="prow" data-pid="' +
    esc(id) +
    '"><button type="button" class="phead" data-tact="planet" data-id="planet:' +
    esc(id) +
    '"' +
    (can ? ' aria-expanded="' + open + '"' : " disabled") +
    ">" +
    '<span class="pn ' +
    p.state +
    (inPlanet ? " cur" : "") +
    '" style="background:' +
    PSTATE_COLOUR[p.state] +
    '"' +
    (p.number == null ? ' title="Numbered once the system’s full list is in the log"' : "") +
    ">" +
    num +
    "</span>" +
    '<span class="pst" style="color:' +
    PSTATE_COLOUR[p.state] +
    '">' +
    PSTATE_TEXT[p.state] +
    "</span>" +
    '<span class="pmeta">' +
    (tag ? '<span class="tag" style="margin-right:6px">' + tag + "</span>" : "") +
    esc(meta.join(" · ")) +
    "</span>" +
    (can ? '<span class="pchev">' + (open ? "▾" : "▸") + "</span>" : "") +
    "</button>";
  if (can && open) {
    h +=
      '<div class="pbody"><div class="meta">planet at ' +
      p.x +
      ", " +
      p.y +
      (p.orbits ? " · orbited " + p.orbits + "×, first " + esc(p.firstOrbit || "?") : "") +
      (p.landings
        ? " · landings " +
          p.landings +
          (p.lastLanding
            ? ", last " + cellText(p.lastLanding) + (p.lastLanding.stardate ? " (" + esc(p.lastLanding.stardate) + ")" : "")
            : "")
        : "") +
      "</div>" +
      (labels.length
        ? "<table>" +
          labels.map((l) => "<tr><td>" + esc(l) + "</td><td>" + p.readouts[l].map(esc).join(", ") + "</td></tr>").join("") +
          mineralRows(v, p) +
          "</table>"
        : '<div class="dim" style="padding:2px 0">No scan results seen yet.</div>') +
      "</div>";
  }
  return h + "</div>";
}
export function systemsHtml(v: V, ui: Ui): { count: number; totals: string; html: string } {
  const travel = v.campaign.travel,
    systems = travel ? travel.systems : [],
    here = hereSystem(v),
    q = ui.tfilter.trim(),
    state = v.state;
  const t = travel && travel.totals;
  const totals =
    t && t.systems
      ? "<b>" +
        t.systems +
        "</b> " +
        (t.systems === 1 ? "system" : "systems") +
        " visited · <b>" +
        t.planetsVisited +
        "</b> of " +
        t.planetsKnown +
        " known planets visited"
      : "";
  const order = systems.slice().sort((a, b) => (a.key === here ? -1 : b.key === here ? 1 : 0));
  const shown = order.filter((s) => travelMatches(s, q) && (ui.travelShow === "all" || (s.listed && s.visited < s.known)));
  let h: string;
  if (!systems.length)
    h =
      '<div class="empty">Star systems appear here once you are in one: each with its planets, and which you have orbited, scanned and landed on.</div>';
  else if (!shown.length)
    h =
      '<div class="empty">' +
      (q ? "No visited system matches “" + esc(q) + "”." : "Every planet of every system with a full list has been visited.") +
      "</div>";
  else
    h = shown
      .map((s) => {
        const open = ui.openSystems.has(s.key) ? ui.openSystems.get(s.key)! : s.key === here;
        const ref = s.key === here && state ? (state.planet ?? (state.location.class === "surface" ? state.lastPlanet : null)) : null;
        const inKey = ref ? ref.key : null;
        const col = (s.starClass != null && STAR_COLOURS[s.starClass]) || "#ccc";
        const meta = [
          s.visits ? "entered " + s.visits + "×" : "",
          s.firstStardate
            ? s.firstStardate === s.lastStardate
              ? "on " + s.firstStardate
              : "first " + s.firstStardate + ", last " + s.lastStardate
            : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          '<div class="sys' +
          (open ? " open" : "") +
          (s.key === here ? " here" : "") +
          '" data-sys="' +
          esc(s.key) +
          '">' +
          '<div class="shead" data-tact="toggle"><button type="button" class="stog" data-tact="toggle" data-id="sys:' +
          esc(s.key) +
          '" aria-expanded="' +
          open +
          '" aria-label="' +
          (open ? "Close" : "Open") +
          " system " +
          s.x +
          ", " +
          s.y +
          '"><i>▸</i></button>' +
          '<span class="sdot" style="background:' +
          col +
          '" title="' +
          (s.starClass != null && STAR_LETTER[s.starClass] ? "Class " + STAR_LETTER[s.starClass] + " star" : "Star") +
          '"></span>' +
          '<button type="button" class="scoord" data-tact="show" title="Show on the galaxy map">' +
          s.x +
          ", " +
          s.y +
          "</button>" +
          (s.key === here ? '<span class="tag">here now</span>' : "") +
          '<button type="button" class="splan" data-tact="plan" title="Distance, fuel and whether you can get back">Plan</button></div>' +
          '<div class="smeta"><span class="scount">' +
          countText(s) +
          "</span>" +
          (meta ? " · " + esc(meta) : "") +
          "</div>" +
          (s.planets.length
            ? '<div class="sstrip" aria-hidden="true">' +
              s.planets
                .map(
                  (p) =>
                    '<span class="pn ' +
                    p.state +
                    (p.key === inKey ? " cur" : "") +
                    '" style="background:' +
                    PSTATE_COLOUR[p.state] +
                    '" title="' +
                    (p.number != null ? "Planet " + p.number + ": " : "") +
                    PSTATE_TEXT[p.state] +
                    '">' +
                    (p.number != null ? p.number : "?") +
                    "</span>",
                )
                .join("") +
              "</div>"
            : "") +
          (s.listed ? "" : '<div class="snote">The full list of this system’s planets fills in on your next visit.</div>') +
          (open ? '<div class="sbody">' + s.planets.map((p) => planetRow(v, ui, s, p, p.key === inKey)).join("") + "</div>" : "") +
          "</div>"
        );
      })
      .join("");
  return { count: systems.length, totals, html: h };
}
