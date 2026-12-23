// The Bridge panel: the ship's stations and their commands, pressed on the game's own menu
// (pilot.ts).

import { esc } from "../html.ts";
import type { Ui } from "../html.ts";
import type { SessionView } from "../../session.ts";

type V = SessionView;

/** Short names for the five stations, in the game's order. */
export const STATION_TABS = ["Science", "Nav", "Engineer", "Comms", "Doctor"] as const;

/** The Bridge panel: a row of stations, the chosen station's commands, and one line saying what the pilot is doing. In the starport's corridor its doors instead; in a star system also its planets and the way out. */
export function bridgeHtml(v: V, ui: Ui): string {
  const pilot = v.pilot;
  if (!pilot) return '<div class="bline">The bridge buttons work beside the game: open this panel on the page that is playing.</div>';
  if (!pilot.known) return '<div class="bline">The bridge buttons are for the verified copy of the game only.</div>';
  const working = pilot.state === "working";
  const line = (idle: string) =>
    '<div class="bline ' + pilot.state + '">' + esc(pilot.state !== "idle" && pilot.text ? pilot.text : idle) + "</div>";
  const stop = '<div class="bcmds"><button type="button" class="bstop" data-cmd="stop">Stop</button></div>';
  // The starport's corridor: a tap walks the crew to that door and goes in with Up, at fast forward unless set to Normal speed.
  if (pilot.corridor || (working && pilot.going)) {
    return (
      '<div class="bhead">Starport rooms</div>' +
      (working
        ? stop
        : '<div class="bcmds bdoors">' +
          pilot.doors
            .map(
              (d) =>
                '<button type="button" data-door="' +
                d.id +
                '"' +
                (d.off ? ' disabled title="' + esc(d.off) + '"' : "") +
                ">" +
                esc(d.label) +
                "</button>",
            )
            .join("") +
          '<button type="button" class="brooms" data-rooms="1" title="How the walk to a room runs: at fast forward, or at the game\'s own speed">Go to rooms: ' +
          (ui.roomsFast ? "Fast" : "Normal speed") +
          "</button></div>") +
      line("A tap walks the crew to that room and goes in.")
    );
  }
  const mine = pilot.commands.filter((c) => c.station === ui.station);
  // One reason shared by every command of the station is said once, under the buttons.
  const offs = new Set(mine.map((c) => c.off));
  const shared = offs.size === 1 && mine[0].off && mine[0].off !== "busy" ? mine[0].off : "";
  // Inside a star system: fly to a planet (the game puts the ship in orbit on arrival) or out of the system.
  const planets = pilot.planets;
  const fly =
    !planets.length || working
      ? ""
      : '<div class="bhead">Fly to</div><div class="bcmds bfly">' +
        planets
          .map(
            (p) =>
              '<button type="button" data-planet="' +
              p.index +
              '"' +
              (p.off ? ' disabled title="' + esc(p.off) + '"' : "") +
              ">Planet " +
              p.number +
              "</button>",
          )
          .join("") +
        '<button type="button" data-leave="1"' +
        (pilot.leaveOff ? ' disabled title="' + esc(pilot.leaveOff) + '"' : "") +
        ">Leave system</button></div>";
  return (
    '<div class="bstations" role="tablist">' +
    STATION_TABS.map(
      (name, i) =>
        '<button type="button" role="tab" data-station="' +
        i +
        '" aria-selected="' +
        (i === ui.station) +
        '"' +
        (i === ui.station ? ' class="on"' : "") +
        ">" +
        name +
        "</button>",
    ).join("") +
    "</div>" +
    // While the pilot works its one button is Stop (any button of the pad stops it too).
    (working
      ? stop
      : '<div class="bcmds">' +
        mine
          .map(
            (c) =>
              '<button type="button" data-cmd="' +
              c.id +
              '"' +
              (c.off ? ' disabled title="' + esc(c.off) + '"' : "") +
              ">" +
              esc(c.label) +
              "</button>",
          )
          .join("") +
        "</div>") +
    fly +
    line(shared ? "Not now: " + shared + "." : "Taps press the game's own bridge menu.")
  );
}
