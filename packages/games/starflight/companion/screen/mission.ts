// The Mission panel: what to do next. Page Next is the goal that matters now, opened, with the leads
// that point to it and a hint only when asked for; the other open goals are one row each. Page Leads
// is every place the game's messages named, nearest first; a tap opens the whole message. Page Route
// is the stops planned, the fuel each leg leaves, and whether it gets the ship home.

import type { ObjectiveView } from "../../core/session/objectives.ts";
import type { Lead } from "../../core/session/leads.ts";
import { planTrip } from "../../core/session/planner.ts";
import { esc, planInputs, planRule, textOf } from "../html.ts";
import { journalMessageBySeq } from "../html/journal.ts";
import { leadDistance, sortedLeads } from "../html/leads.ts";
import { act, keep, ui } from "../panelstate.ts";
import { openRecap } from "../recapcard.ts";
import { button, screenPanel, type Scene } from "./engine.ts";
import { leadName, many, place } from "./facts.ts";
import { pickPlace } from "./go.ts";
import { st } from "./state.ts";
import { onTap } from "./taps.ts";

type Page = "next" | "leads" | "route";
const HINT_NAMES = ["a nudge", "a clearer pointer", "the answer"];
const GROUP_RANK: Record<string, number> = { start: 0, main: 1, side: 2 };

const tabs = (s: Scene, now: Page): string => {
  const c = s.v.campaign,
    open = c.leads.filter((l) => l.state === "new").length,
    stops = c.plan?.stops.length ?? 0;
  const names: Record<Page, string> = { next: "Next", leads: open ? `Leads ${open}` : "Leads", route: stops ? `Route ${stops}` : "Route" };
  return `<div class="row acts tabs">${(["next", "leads", "route"] as const)
    .map(
      (p) =>
        `<button type="button" class="b grow${p === now ? " on" : ""}" data-do="missionPage" data-page="${p}" aria-pressed="${p === now}">${names[p]}</button>`,
    )
    .join("")}</div>`;
};

/** The open goals, the one picked (or the first of the main thread) first. */
export function openGoals(v: Scene["v"]): ObjectiveView[] {
  const active = v.campaign.objectives
    .filter((o) => o.state === "active")
    .sort((a, b) => (GROUP_RANK[a.group] ?? 3) - (GROUP_RANK[b.group] ?? 3));
  const picked = active.find((o) => o.id === st.goal);
  return picked ? [picked, ...active.filter((o) => o !== picked)] : active;
}

const away = (s: Scene, l: Lead, word = false): string => {
  const d = leadDistance(s.v, l);
  return d == null ? "" : `<b class="h num">${d.toFixed(0)}</b>${word ? `<span class="dim">away</span>` : ""}`;
};

function goalCard(s: Scene, o: ObjectiveView): { body: string; foot: string } {
  const { v } = s,
    say = textOf(v, ui);
  const leads = o.leads.map((id) => v.campaign.leads.find((l) => l.id === id)).filter((l): l is Lead => !!l && l.state === "new");
  const from = o.learnedFrom.map((seq) => journalMessageBySeq(v, seq)).find((x) => !!x);
  const next = o.hints.length + 1,
    done = button(o.tickOnly ? "Tick done" : "Mark done", "goalDone", { id: o.id });
  // Hint and Mark done stay whole at the foot; the goal scrolls above them.
  const foot =
    ui.hintButtons && next <= o.hintCount && st.hint === o.id
      ? `<div class="card foot"><b class="lead">Hint ${next}, ${HINT_NAMES[next - 1]}, goes beyond what the game has told you.</b><div class="row acts">${button("Show it", "hint", { id: o.id, n: next }, { cls: "go" })}${button("Cancel", "noHint", { back: 1 })}</div></div>`
      : `<div class="row acts foot">${from ? button(st.said === o.id ? "Hide message" : "Message", "goalSaid", { id: o.id }, { cls: st.said === o.id ? "on" : "" }) : ""}${ui.hintButtons && next <= o.hintCount ? button(`Hint ${next}`, "askHint", { id: o.id }) : ""}${done}</div>`;
  const opened = st.said === o.id;
  const body =
    `<div class="card goal"><b class="h place">${esc(o.title)}</b>${o.body ? `<p>${esc(o.body)}</p>` : ""}` +
    (from
      ? opened
        ? `<p class="dim">${esc(from.stardate ?? "")}</p><p>${esc(say(from.text))}</p>`
        : ""
      : `<p class="dim">${o.group === "start" ? "Every new captain is told this." : "From what the game has shown you."}</p>`) +
    `</div>` +
    leads
      .map(
        (l) =>
          `<button type="button" class="card row" data-do="leadMap" data-id="${esc(l.id)}"><b class="h lead grow cut">${esc(leadName(l))}</b>${away(s, l, true)}</button>`,
      )
      .join("") +
    o.hints.map((x) => `<div class="card"><span class="dim">Hint ${x.n}</span><b class="h">${esc(x.text)}</b></div>`).join("");
  return { body, foot };
}

function nextHtml(s: Scene): string {
  const { v } = s,
    c = v.campaign;
  const done = c.objectives.filter((o) => o.state === "done").length;
  const foot = `<div class="row acts">${button("Last time", "lastTime")}<span class="grow dim">${done ? `${many(done, "goal")} done` : ""}</span></div>`;
  if (!c.objectivesOn || !ui.objShow)
    return `<div class="scroll gap"><p class="dim">${c.objectivesOn ? "Goals are switched off in the options." : "No goals for this copy of the game."}</p>${foot}</div>`;
  const open = openGoals(v);
  if (!open.length)
    return `<div class="scroll"><b class="h">${c.objectives.length ? "Nothing open right now" : "No goals yet"}</b><p class="dim">Goals appear once the game gives you something to do: a notice, a message, a place to go.</p>${foot}</div>`;
  const [first, ...rest] = open,
    card = goalCard(s, first);
  return (
    `<div class="scroll gap" data-key="next${esc(first.id)}">${card.body}` +
    (rest.length
      ? `<div class="label">Also open</div>${rest
          .map(
            (o) =>
              `<button type="button" class="card row" data-do="openGoal2" data-id="${esc(o.id)}"><b class="grow">${esc(o.title)}</b></button>`,
          )
          .join("")}`
      : "") +
    `${foot}</div>${card.foot}`
  );
}

function leadsHtml(s: Scene): string {
  const { v } = s,
    say = textOf(v, ui),
    all = sortedLeads(v),
    finished = all.filter((l) => l.state !== "new").length;
  const open = all.find((l) => l.id === st.lead);
  if (open) {
    const text = say(open.message || open.sentence);
    return (
      `<div class="scroll gap" data-key="lead${esc(open.id)}"><div class="row"><b class="h lead grow">${esc(leadName(open))}</b>${away(s, open, true)}</div>` +
      `<span class="dim">Heard ${esc(open.stardate ?? "")}${open.heardAt ? ` at <span class="place">${place(open.heardAt)}</span>` : ""}${open.state !== "new" ? `, ${open.state}` : ""}</span>` +
      `<div class="card"><p>${esc(text)}</p></div></div>` +
      `<div class="row acts">${open.system ? button("Show on map", "leadMap", { id: open.id }, { cls: "go" }) : ""}${open.system ? button("To route", "leadRoute", { id: open.id }) : ""}</div>` +
      `<div class="row acts">${
        open.state === "new"
          ? button("Visited", "leadMark", { id: open.id, state: "visited" }) +
            button("Dismiss", "leadMark", { id: open.id, state: "dismissed" })
          : button("Open again", "leadMark", { id: open.id, state: "new" })
      }${button("Back", "leadBack")}</div>`
    );
  }
  const shown = all.filter((l) => st.doneLeads || l.state === "new");
  const toggle = finished
    ? button(st.doneLeads ? "Hide finished" : `Finished ${finished}`, "doneLeads", {}, { cls: st.doneLeads ? "on" : "" })
    : "";
  if (!shown.length)
    return `<div class="scroll"><b class="h">No open leads</b><p class="dim">Coordinates named in the game's messages appear here, nearest first.</p></div>${toggle ? `<div class="row acts">${toggle}</div>` : ""}`;
  return (
    `<div class="label row"><span class="grow">Nearest first</span><span>Away</span></div><div class="scroll gap tight" data-key="leads">${shown
      .map(
        (l) =>
          `<button type="button" class="card${l.state === "new" ? "" : " faint"}" data-do="openLead2" data-id="${esc(l.id)}"><span class="row"><b class="h lead grow cut">${esc(leadName(l))}</b>${away(s, l)}</span>` +
          (l.sentence ? `<span class="dim two">${esc(say(l.sentence))}</span>` : "") +
          "</button>",
      )
      .join("")}</div>` + (toggle ? `<div class="row acts">${toggle}</div>` : "")
  );
}

function routeHtml(s: Scene): string {
  const { v } = s,
    plan = v.campaign.plan;
  const warn = button(`Fuel warning: ${ui.homeWarnOn ? "on" : "off"}`, "homeWarn", {}, { cls: ui.homeWarnOn ? "on" : "" });
  if (!plan) return `<div class="scroll"><p class="dim">A route needs a game under way.</p></div>`;
  const p = planInputs(v),
    trip = p ? planTrip(p.g, p.fuel, plan.stops, plan.home, p.R) : null;
  const leg = (i: number) => {
    const l = trip?.legs[i];
    return l
      ? `<b class="h num">${l.distance.toFixed(0)}</b><b class="h num ${l.ok ? (l.left < 3 ? "lead" : "ok") : "bad"}">${l.ok ? l.left.toFixed(1) : `-${Math.abs(l.left).toFixed(1)}`}</b>`
      : "";
  };
  const stops = plan.stops.map(
    (x, i) =>
      `<div class="card row"><b class="h dim">${i + 1}</b><b class="h place grow">${place(x)}</b>${leg(i)}${button("Remove", "removeStop", { at: i, x: x.x, y: x.y })}</div>`,
  );
  const home = `<div class="card row"><b class="h ok">Home</b><b class="h place grow">${place(plan.home)}</b>${leg(plan.stops.length)}${plan.home.source === "player" ? button("Reset", "homeReset") : ""}</div>`;
  const verdict = !trip
    ? ""
    : !plan.stops.length
      ? `<p class="dim">Pick a star on the map, then Route, to add a stop.</p>`
      : trip.ok
        ? `<b class="h ok">Enough fuel for the route and home: ${trip.left.toFixed(1)} left</b>`
        : trip.firstShort === plan.stops.length
          ? `<b class="h lead">Enough for the stops, not for home: ${Math.abs(trip.left).toFixed(1)} short</b>`
          : `<b class="h bad">The fuel runs out before stop ${trip.firstShort + 1}</b>`;
  const rule = planRule(v);
  return (
    `<div class="label row"><span class="grow">${plan.stops.length ? many(plan.stops.length, "stop") + ", then home" : "No stops yet"}</span><span class="num">Away</span><span class="num">Left</span></div>` +
    `<div class="scroll gap tight" data-key="route">${stops.join("")}${home}${verdict}<p class="dim">${rule.perUnit.toFixed(2)} fuel a map unit, ${rule.source === "log" ? "from your own trips" : "for these engines"}, with a margin.</p></div>` +
    `<div class="row acts">${plan.stops.length ? button("Clear route", "clearRoute") : ""}${warn}</div>`
  );
}

export function missionHtml(s: Scene): string {
  const page: Page = st.mission;
  return tabs(s, page) + { next: nextHtml, leads: leadsHtml, route: routeHtml }[page](s);
}

export const missionScreen = screenPanel({ id: "goals", title: "Mission", html: missionHtml });

const leadOf = (id: string | undefined, m: { views: Scene["v"] }) => m.views.campaign.leads.find((l) => l.id === id);

onTap({
  missionPage: (d) => {
    st.mission = d.page as Page;
    st.lead = null;
    st.hint = null;
  },
  openGoal2: (d) => {
    st.goal = d.id!;
    st.hint = null;
  },
  askHint: (d) => void (st.hint = d.id!),
  goalSaid: (d) => void (st.said = st.said === d.id ? null : d.id!),
  noHint: () => void (st.hint = null),
  hint: (d) => {
    st.hint = null;
    act({ on: "objectives", body: { do: "hint", id: d.id, n: Number(d.n) } });
  },
  goalDone: (d) => {
    act({ on: "objectives", body: { do: "mark", id: d.id, done: true } });
    st.goal = null;
    st.say = "Marked done.";
  },
  lastTime: (_d, m) => openRecap(m.views),
  openLead2: (d) => void (st.lead = d.id!),
  leadBack: () => void (st.lead = null),
  leadMap: (d, m) => {
    const l = leadOf(d.id, m);
    if (l?.system) pickPlace(m, l.system, l.id);
    else st.say = "That lead names no star.";
  },
  leadRoute: (d, m) => {
    const l = leadOf(d.id, m);
    if (!l?.system) return;
    act({ on: "plan", body: { do: "add", x: l.system.x, y: l.system.y } });
    st.say = `${place(l.system)} added to the route.`;
  },
  leadMark: (d) => {
    act({ on: "leads", body: { do: "mark", lead: d.id, state: d.state } });
    if (d.state !== "new") st.lead = null;
  },
  doneLeads: () => void (st.doneLeads = !st.doneLeads),
  removeStop: (d) => act({ on: "plan", body: { do: "remove", at: Number(d.at), x: Number(d.x), y: Number(d.y) } }),
  clearRoute: () => act({ on: "plan", body: { do: "clear" } }),
  homeReset: () => act({ on: "plan", body: { do: "home", reset: true } }),
  homeWarn: () => {
    ui.homeWarnOn = !ui.homeWarnOn;
    keep("sfc.homeWarn", ui.homeWarnOn ? "1" : "0");
  },
});
