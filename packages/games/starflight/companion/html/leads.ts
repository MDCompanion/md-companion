// The Leads panel with the route and the trip picker, and a lead pin's tip on the galaxy map.

import { course, planTrip, verdict } from "../../core/session/planner.ts";
import type { Lead } from "../../core/session/leads.ts";
import {
  countText,
  courseText,
  esc,
  homeLabel,
  m3,
  newUi,
  placeName,
  planInputs,
  planRule,
  shipAt,
  textOf,
  travelSystem,
  verdictText,
} from "../html.ts";
import type { Ui } from "../html.ts";
import type { SessionView } from "../../session.ts";

type V = SessionView;

const BY_LABEL: Record<string, string> = {
  entered: "system entered",
  landed: "landed there",
  passed: "flew over it",
  here: "heard there",
  player: "",
};
export function leadDistance(v: V, l: Lead): number | null {
  const g = shipAt(v);
  return l.system && g ? Math.hypot(l.system.x - g.x, l.system.y - g.y) : null;
}
export function leadPlace(l: Lead): string {
  const parts: string[] = [];
  if (l.system) parts.push(l.system.x + ", " + l.system.y);
  if (l.planet) parts.push("planet " + l.planet);
  if (l.site) parts.push(l.site.text);
  return parts.join(" · ") || l.text;
}
export function leadHeard(l: Lead): string {
  return (
    (l.origin === "manual" ? "added by hand" : "heard") +
    (l.stardate ? " " + l.stardate : "") +
    (l.heardAt ? " at " + l.heardAt.x + ", " + l.heardAt.y : "")
  );
}
/**
 * The sentence (or, opened, the whole message) with the coordinates marked. Only text the game
 * showed, put on screen by `say` (textOf). The marks are found whatever the case.
 */
export function quote(l: Lead, max: number, whole = false, say: (s: string) => string = (s) => s): string {
  let s = say(whole && l.message ? l.message : l.sentence);
  const upper = () => s.toUpperCase();
  if (max && s.length > max) {
    const at = Math.max(0, upper().indexOf(l.text.toUpperCase()) - Math.floor(max / 3));
    s = (at > 0 ? "…" : "") + s.slice(at, at + max) + (at + max < s.length ? "…" : "");
  }
  // Marked stretches of s, by place (sentence case keeps every letter where it was).
  const marks: [number, number][] = [];
  for (const t of [l.text, l.site && l.site.text]) {
    if (!t) continue;
    const u = upper(),
      T = t.toUpperCase();
    for (let at = u.indexOf(T); at >= 0; at = u.indexOf(T, at + T.length))
      if (!marks.some(([a, b]) => at < b && at + T.length > a)) marks.push([at, at + T.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  let h = "",
    pos = 0;
  for (const [a, b] of marks) {
    h += esc(s.slice(pos, a)) + "<mark>" + esc(s.slice(a, b)) + "</mark>";
    pos = b;
  }
  return h + esc(s.slice(pos));
}
export function sortedLeads(v: V): Lead[] {
  const rank: Record<string, number> = { new: 0, visited: 1, dismissed: 2 };
  return v.campaign.leads
    .map((l) => ({ l, d: leadDistance(v, l) }))
    .sort(
      (a, b) =>
        rank[a.l.state] - rank[b.l.state] || Number(a.d == null) - Number(b.d == null) || (a.d || 0) - (b.d || 0) || b.l.seq - a.l.seq,
    )
    .map((x) => x.l);
}
export function leadsHtml(v: V, ui: Ui): { open: number; done: number; html: string } {
  const leads = v.campaign.leads,
    open = leads.filter((l) => l.state === "new").length,
    done = leads.length - open;
  const shown = sortedLeads(v).filter((l) => ui.showDone || l.state === "new" || l.id === ui.selLead);
  if (!shown.length) {
    return {
      open,
      done,
      html:
        '<div class="empty">' +
        (leads.length
          ? "No open leads. Tick “Show finished” to see the " + done + " visited or dismissed."
          : "Coordinates mentioned in the game's messages appear here, nearest first." +
            (ui.keys ? " You can also add one by hand." : "")) +
        "</div>",
    };
  }
  const live = !!v.state?.location.galaxy;
  const say = textOf(v, ui);
  const html = shown
    .map((l) => {
      const d = leadDistance(v, l),
        fin = l.state !== "new";
      const by = l.stateBy && BY_LABEL[l.stateBy] ? " (" + BY_LABEL[l.stateBy] + ")" : "";
      const editing = ui.editingNote === l.id,
        whole = ui.openMessages.has(l.id);
      return (
        '<div class="lead' +
        (fin ? " done" : "") +
        (l.id === ui.selLead ? " sel" : "") +
        '" data-id="' +
        esc(l.id) +
        '">' +
        '<div class="lhead"><button type="button" class="lcoord" data-act="show"' +
        (l.system ? ' title="Show on the galaxy map"' : " disabled") +
        ">" +
        esc(leadPlace(l)) +
        "</button>" +
        '<span class="lstate ' +
        l.state +
        '">' +
        l.state +
        esc(by) +
        "</span>" +
        (d != null
          ? '<span class="ldist" title="' + (live ? "From the ship" : "From the last known position") + '">' + d.toFixed(1) + " away</span>"
          : "") +
        "</div>" +
        '<div class="lmeta">' +
        esc(leadHeard(l)) +
        (l.stateStardate && fin ? " · " + l.state + " " + esc(l.stateStardate) : "") +
        "</div>" +
        (l.sentence
          ? '<div class="lquote">' +
            quote(l, 0, whole, say) +
            (l.message && l.message !== l.sentence
              ? ' <button type="button" class="lmore" data-act="more">' + (whole ? "less" : "whole message") + "</button>"
              : "") +
            "</div>"
          : "") +
        (l.note && !editing ? '<div class="lnote">' + esc(l.note) + "</div>" : "") +
        (editing
          ? '<form class="lnoteedit" data-act="savenote"><input name="note" maxlength="200" value="' +
            esc(l.note) +
            '" aria-label="Note" placeholder="A short note"><button type="submit">Save</button><button type="button" data-act="cancelnote">Cancel</button></form>'
          : '<div class="lacts">' +
            (l.state === "dismissed"
              ? '<button type="button" data-act="restore">Restore</button>'
              : '<button type="button" data-act="' +
                (l.state === "visited" ? "untick" : "tick") +
                '">' +
                (l.state === "visited" ? "Not visited" : "✓ Visited") +
                "</button>" +
                '<button type="button" data-act="dismiss">Dismiss</button>') +
            (ui.keys ? '<button type="button" data-act="note">' + (l.note ? "Edit note" : "Note") + "</button>" : "") +
            (l.system ? '<button type="button" data-act="plan" title="Distance, fuel and whether you can get back">Plan</button>' : "") +
            "</div>") +
        "</div>"
      );
    })
    .join("");
  return { open, done, html };
}

/** The route, at the top of Leads: stops with running totals, then home. Empty with no playthrough. */
export function routeHtml(v: V, ui: Ui): string {
  const plan = v.campaign.plan;
  if (!plan) return "";
  const p = planInputs(v),
    stops = plan.stops,
    home = plan.home;
  let h =
    '<div class="rthead"><b>Route</b><span class="dim">' +
    (stops.length ? stops.length + (stops.length === 1 ? " stop, then home" : " stops, then home") : "no stops yet") +
    "</span>" +
    (stops.length ? '<button type="button" data-ract="clear">Clear route</button>' : "") +
    "</div>";
  const trip = p ? planTrip(p.g, p.fuel, stops, home, p.R) : null;
  const legText = (l: { distance: number; fuel: number; left: number; ok: boolean } | null | undefined) =>
    l ? l.distance.toFixed(1) + " units · " + m3(l.fuel) + " m³ · " + (l.ok ? m3(l.left) + " left" : m3(l.left) + " short") : "";
  h += '<ol class="rstops">';
  stops.forEach((s, i) => {
    const l = trip && trip.legs[i];
    h +=
      '<li class="' +
      (l && !l.ok ? "short" : "") +
      '"><span class="rn">' +
      (i + 1) +
      '</span><span class="rp">' +
      placeName(s) +
      '</span><span class="rl">' +
      legText(l) +
      "</span>" +
      '<button type="button" data-ract="remove" data-at="' +
      i +
      '" data-x="' +
      s.x +
      '" data-y="' +
      s.y +
      '" aria-label="Remove stop ' +
      (i + 1) +
      '" title="Remove this stop">×</button></li>';
  });
  const hl = trip && trip.legs[stops.length];
  h +=
    '<li class="' +
    (hl && !hl.ok ? "short" : "") +
    '"><span class="rn">⌂</span><span class="rp">Home ' +
    placeName(home) +
    '</span><span class="rl">' +
    (hl && hl.distance > 0 ? legText(hl) : esc(homeLabel(home))) +
    "</span>" +
    (home.source === "player"
      ? '<button type="button" data-ract="homereset" title="Home is the starting starport again" aria-label="Reset home">↺</button>'
      : "") +
    "</li></ol>";
  if (trip && stops.length) {
    h +=
      '<div class="rsum pv ' +
      (trip.ok ? "return" : trip.firstShort === stops.length ? "oneway" : "out") +
      '">' +
      (trip.ok
        ? "Enough for the whole route and home, with about " + m3(trip.left) + " m³ left"
        : trip.firstShort === stops.length
          ? "Enough for the stops, not to get home (about " + m3(trip.left) + " m³ short)"
          : "The fuel runs out on the way to stop " + (trip.firstShort + 1) + " (about " + m3(trip.left) + " m³ short in all)") +
      "</div>";
  } else if (!stops.length)
    h += '<div class="rnote">Pick a star or a point on the galaxy map, or “Plan” on a lead, then “Add to route”.</div>';
  const R = planRule(v);
  h +=
    '<div class="rnote">' +
    R.perUnit.toFixed(2) +
    " m³ per map unit, " +
    (R.source === "log"
      ? "from your own trips (" + R.learned!.trips + ", " + Math.round(R.learned!.distance) + " map units)"
      : R.source === "measured"
        ? "measured for class " + R.engineClass + " engines"
        : "the class 1 rate (engines not known yet)") +
    "; estimates include a margin of 3.5% and 1.5 map units a leg. Refuelling is not counted.</div>";
  h +=
    '<button type="button" class="rwarn" data-ract="warn" aria-pressed="' +
    ui.homeWarnOn +
    '"><span class="box' +
    (ui.homeWarnOn ? " on" : "") +
    '"></span>Tell me in hyperspace when the fuel no longer covers the way home</button>';
  return h;
}

/** The destination box on the galaxy map: distance, fuel, verdict, course, and the two buttons. Empty with none picked. */
export function pickHtml(v: V, ui: Ui): string {
  const picked = ui.picked;
  if (!picked || ui.mapView !== "galaxy") return "";
  const p = planInputs(v),
    plan = v.campaign.plan;
  const lead = picked.lead ? v.campaign.leads.find((l) => l.id === picked.lead) : null;
  const x = p ? verdict(p.g, p.fuel, picked, p.home, p.R) : null,
    c = p ? course(p.g, picked) : null;
  const vis = picked.star ? v.campaign.visits.find((s) => s.x === picked.x && s.y === picked.y) : null;
  let h =
    '<button type="button" class="pclose" data-pk="close" aria-label="Clear the destination">×</button>' +
    '<div class="ptitle">' +
    (picked.star ? "Star" : lead ? "Lead" : "Point") +
    " at " +
    placeName(picked) +
    (x ? " · " + x.distance.toFixed(1) + " units" : "") +
    "</div>";
  if (x) {
    h +=
      '<div class="pnum">fuel ' +
      m3(x.fuelThere) +
      " m³ there" +
      (x.fuelBack ? ", " + m3(x.fuelBack) + " more home" : "") +
      "</div>" +
      '<div class="pv ' +
      x.kind +
      '">' +
      verdictText(x) +
      "</div>";
  } else h += '<div class="dim">Distances appear once the ship\'s position and fuel are known.</div>';
  const ts = picked.star ? travelSystem(v, picked.x, picked.y) : null;
  const known = [
    picked.star ? (vis ? "visited " + vis.count + "×" : ts ? "been here" : "not visited") : "",
    ts ? countText(ts) : "",
  ].filter(Boolean);
  // The course is left out on the second screen (style.ts), so it carries its own separator.
  if (c || known.length)
    h +=
      '<div class="dim">' +
      (c ? '<span class="pcourse">' + courseText(c) + (known.length ? " · " : "") + "</span>" : "") +
      known.join(" · ") +
      "</div>";
  // What the player knows there: the open leads that point at it, and the goals those leads belong to.
  const here = v.campaign.leads.filter((l) => l.system && l.system.x === picked.x && l.system.y === picked.y && l.state === "new");
  if (here.length) {
    const ids = new Set(here.map((l) => l.id));
    const goals = (v.campaign.objectives || []).filter((o) => o.state === "active" && o.leads.some((id) => ids.has(id)));
    h +=
      '<div class="phere">' +
      here.length +
      (here.length === 1 ? " open lead here" : " open leads here") +
      (goals.length ? " · goal: " + goals.map((o) => esc(o.title)).join(", ") : "") +
      "</div>";
  }
  const isHome = plan && plan.home.x === picked.x && plan.home.y === picked.y;
  // "Fly here" where the page can press the game's buttons (pilot.ts): an action the player asks for each time.
  const pilot = v.pilot?.known ? v.pilot : null;
  const flying = !!pilot && pilot.state === "working" && !!pilot.target;
  const fly = !pilot
    ? ""
    : flying
      ? '<button type="button" class="pstop" data-pk="stop">Stop</button>'
      : '<button type="button" class="pfly" data-pk="fly"' +
        (pilot.flyOff ? ' disabled title="' + esc(pilot.flyOff) + '"' : "") +
        ">Fly here</button>";
  if (plan || fly)
    h +=
      '<div class="pacts">' +
      fly +
      (plan
        ? '<button type="button" data-pk="route">Add to route</button>' +
          (isHome ? "" : '<button type="button" data-pk="home">Make home</button>')
        : "") +
      "</div>";
  if (pilot && pilot.text && pilot.state !== "idle") h += '<div class="pline ' + pilot.state + '">' + esc(pilot.text) + "</div>";
  return h;
}

/** A lead pin's tip on the galaxy map. */
export function tipHtml(v: V, l: Lead, pinned: boolean, ui: Ui = newUi()): string {
  const d = leadDistance(v, l);
  return (
    "<b>" +
    esc(leadPlace(l)) +
    "</b>" +
    (d != null ? ' <span class="dim">· distance ' + d.toFixed(1) + "</span>" : "") +
    (l.sentence ? "<div>" + quote(l, 220, false, textOf(v, ui)) + "</div>" : "") +
    (l.note ? '<div style="color:var(--warn)">' + esc(l.note) + "</div>" : "") +
    '<div class="dim">' +
    esc(leadHeard(l)) +
    "</div>" +
    (pinned ? '<button type="button" data-tipopen>Show in Leads</button> <button type="button" data-tipplan>Plan a trip</button>' : "")
  );
}
