// The "Last time" panel: the previous session, from the log, in fixed wording.

import type { Recap } from "../../core/session/recap.ts";
import { esc, stat, textOf } from "../html.ts";
import type { Ui } from "../html.ts";
import { leadPlace, quote } from "./leads.ts";
import type { SessionView } from "../../session.ts";

type V = SessionView;

/** The page offers the recap by itself after a break this long (the session's own rule, core/session/recap.ts). */
export const RECAP_AFTER_MS = 60 * 60 * 1000;
function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  return m < 1 ? "under a minute" : m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
}
function fmtAway(ms: number): string {
  const h = ms / 3600000;
  return h < 1.5 ? "about an hour" : h < 36 ? "about " + Math.round(h) + " hours" : Math.round(h / 24) + " days";
}
function fmtWhen(t: number): string {
  const d = new Date(t);
  return (
    d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) +
    ", " +
    d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  );
}
function fmtChange(a: number, b: number, unit: string, digits: number): string {
  const dlt = b - a,
    s = (dlt > 0 ? "+" : dlt < 0 ? "−" : "±") + Math.abs(dlt).toLocaleString(undefined, { maximumFractionDigits: digits });
  return '<span class="' + (dlt > 0 ? "up" : dlt < 0 ? "down" : "") + '">' + s + "</span> <small>" + unit + "</small>";
}
const PLACE_TEXT: Record<string, string> = {
  starport: "at the starport",
  system: "in a star system",
  orbit: "in orbit",
  surface: "on a planet's surface",
  hyperspace: "in hyperspace",
  encounter: "in an encounter",
};
const recapFoot = (ui: Ui) =>
  '<div class="rfoot"><button type="button" class="rwarn" data-rauto aria-pressed="' +
  ui.recapAuto +
  '"><span class="box' +
  (ui.recapAuto ? " on" : "") +
  '"></span>Show this by itself after a break of an hour or more</button><button type="button" data-rclose>Close</button></div>';

export function recapHtml(r: Recap | null, ui: Ui, v: V | null = null): string {
  const say = textOf(v, ui);
  if (!r)
    return (
      '<button type="button" class="rclose" data-rclose aria-label="Close">×</button><h2>Last time</h2><div class="rline dim">No earlier play session in this log yet. A session ends after half an hour without anything happening.</div>' +
      recapFoot(ui)
    );
  const c = r.counts;
  const where =
    (PLACE_TEXT[r.place as string] || "") +
    (r.place === "orbit" && r.planet ? " of planet " + r.planet : "") +
    (r.at ? (r.place ? " " : "") + "at " + r.at.x + ", " + r.at.y : "");
  const tiles = [
    stat(
      "Systems entered",
      c.systemsEntered + (c.distinctSystems !== c.systemsEntered ? " <small>(" + c.distinctSystems + " different)</small>" : ""),
    ),
    stat("Landings", String(c.landings)),
    stat("Planets scanned", String(c.planetsScanned)),
    stat("Messages", String(c.messages)),
  ];
  if (r.balance) tiles.push(stat("Balance", fmtChange(r.balance.start, r.balance.end, "MU", 0)));
  if (r.fuel) tiles.push(stat("Fuel", fmtChange(r.fuel.start, r.fuel.end, "m³", 1)));
  return (
    '<button type="button" class="rclose" data-rclose aria-label="Close">×</button>' +
    "<h2>Last time: " +
    esc(fmtWhen(r.start)) +
    "</h2>" +
    '<div class="rline">' +
    fmtDuration(r.durationMs) +
    " of play" +
    (r.approximate ? " (times approximate: this part of the log has no clock times)" : "") +
    ", " +
    fmtAway(r.awayMs) +
    " ago." +
    (r.stardateStart && r.stardateEnd
      ? ' <span class="dim">Stardate ' + esc(r.stardateStart) + " to " + esc(r.stardateEnd) + ".</span>"
      : "") +
    "</div>" +
    (where ? '<div class="rline">Ended ' + esc(where) + ".</div>" : "") +
    '<div class="stats">' +
    tiles.join("") +
    "</div>" +
    (r.leads.length
      ? "<h3>Newest open leads</h3><ul>" +
        r.leads
          .map(
            (l) =>
              "<li>" +
              (l.system
                ? '<button type="button" data-rlead="' + esc(l.id) + '" title="Show on the galaxy map">' + esc(leadPlace(l)) + "</button>"
                : "<b>" + esc(leadPlace(l)) + "</b>") +
              (l.sentence ? ' <span class="q">' + quote(l, 140, false, say) + "</span>" : "") +
              (l.note ? ' <span style="color:var(--warn)">' + esc(l.note) + "</span>" : "") +
              "</li>",
          )
          .join("") +
        "</ul>"
      : "") +
    (r.lines.length
      ? "<h3>Last lines in the journal</h3><ul>" + r.lines.map((l) => '<li class="q">' + esc(say(l.text)) + "</li>").join("") + "</ul>"
      : "") +
    recapFoot(ui)
  );
}
