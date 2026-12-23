// The Goals panel: a quest journal over a game that has none; hints only when asked for.

import type { ObjectiveView } from "../../core/session/objectives.ts";
import { esc, textOf } from "../html.ts";
import type { Ui } from "../html.ts";
import { journalMessageBySeq } from "./journal.ts";
import { leadPlace } from "./leads.ts";
import type { SessionView } from "../../session.ts";

type V = SessionView;

const OBJ_GROUPS: [string, string][] = [
  ["start", "Getting started"],
  ["main", "Main thread"],
  ["side", "Side"],
];
const HINT_NAMES = ["a nudge", "a clearer pointer", "the answer"];

function objRow(v: V, ui: Ui, o: ObjectiveView): string {
  const open = ui.objOpen.has(o.id),
    done = o.state === "done";
  const meta = done ? (o.doneHow === "player" ? "ticked" : "done") : o.hints.length ? o.hints.length + " of " + o.hintCount + " hints" : "";
  let h =
    '<div class="obj' +
    (done ? " done" : "") +
    '" data-oid="' +
    esc(o.id) +
    '"><button type="button" class="ohead" data-oact="toggle" data-id="goal:' +
    esc(o.id) +
    '" aria-expanded="' +
    open +
    '">' +
    '<span class="otick" aria-hidden="true"></span><span class="otitle">' +
    esc(o.title) +
    "</span>" +
    (meta ? '<span class="ometa">' + esc(meta) + "</span>" : "") +
    '<span class="ochev">' +
    (open ? "▾" : "▸") +
    "</span></button>";
  if (!open) return h + "</div>";
  h += '<div class="obody">' + (o.body ? "<p>" + esc(o.body) + "</p>" : "");
  const from = o.learnedFrom.map((seq) => journalMessageBySeq(v, seq)).filter((x) => !!x);
  const say = textOf(v, ui);
  h +=
    "<h4>How you learned this</h4>" +
    (from.length
      ? '<ul class="ofrom">' +
        from
          .map(
            (l) =>
              '<li><span class="q">' +
              esc(l.stardate || "") +
              "</span> " +
              esc(say(l.text.length > 320 ? l.text.slice(0, 320) + "…" : l.text)) +
              ' <button type="button" class="olink" data-oact="journal" data-seq="' +
              l.seq +
              '">in the journal</button></li>',
          )
          .join("") +
        "</ul>"
      : '<div class="dim" style="font-size:0.9em">' +
        (o.group === "start"
          ? "Part of starting out: the manual and the starport tell every captain."
          : "From what the game has shown you" + (o.knownSince ? ", " + esc(o.knownSince) : "") + ".") +
        "</div>");
  const ls = o.leads.map((id) => v.campaign.leads.find((l) => l.id === id)).filter((x) => !!x);
  if (ls.length)
    h +=
      "<h4>Leads</h4>" +
      ls
        .map(
          (l) =>
            '<div class="olead"><span class="lp">' +
            esc(leadPlace(l)) +
            '</span><span class="dim">' +
            esc(l.state) +
            "</span>" +
            (l.system
              ? '<button type="button" data-oact="plan" data-lead="' +
                esc(l.id) +
                '" title="Distance, fuel and whether you can get back">Plan</button>'
              : "") +
            '<button type="button" class="olink" data-oact="lead" data-lead="' +
            esc(l.id) +
            '">in Leads</button></div>',
        )
        .join("");
  for (const x of o.hints)
    h += '<div class="ohint"><div class="k">Hint ' + x.n + ": " + HINT_NAMES[x.n - 1] + "</div>" + esc(x.text) + "</div>";
  const next = o.hints.length + 1;
  if (ui.hintButtons && next <= o.hintCount) {
    if (ui.objConfirm === o.id)
      h +=
        '<div class="oconfirm"><span>Hint ' +
        next +
        " (" +
        HINT_NAMES[next - 1] +
        ") goes beyond what the game has told you.</span>" +
        '<button type="button" data-oact="reveal" data-n="' +
        next +
        '">Show it</button><button type="button" data-oact="cancel">Cancel</button></div>';
    else
      h +=
        '<div class="oacts"><button type="button" data-oact="ask" title="Hints are never shown unless you ask">Hint ' +
        next +
        ": " +
        HINT_NAMES[next - 1] +
        "</button></div>";
  }
  if (done)
    h +=
      '<div class="odone">' +
      (o.doneHow === "player" ? "Ticked by you" : "The game showed this done") +
      (o.doneSince ? ", " + esc(o.doneSince) : "") +
      ".</div>";
  if (done && o.fromMemory) h += '<div class="dim" style="font-size:0.85em">The game\'s own record of your progress shows it.</div>';
  h +=
    '<div class="oacts"><button type="button" data-oact="' +
    (done ? "undone" : "done") +
    '">' +
    (done ? "Not done" : "✓ Mark done") +
    "</button>" +
    (o.tickOnly && !done
      ? '<span class="dim" style="font-size:0.82em;align-self:center">The companion cannot see this step; tick it yourself.</span>'
      : "") +
    "</div></div>";
  return h + "</div>";
}
export function goalsHtml(v: V, ui: Ui): { active: number; tools: string; html: string } {
  const objectives = v.campaign.objectives;
  const active = objectives.filter((o) => o.state === "active"),
    done = objectives.filter((o) => o.state === "done");
  const tools = objectives.length
    ? "<b>" + active.length + "</b> open · <b>" + done.length + "</b> done" + (ui.hintButtons ? "" : " · hint buttons off")
    : "No objectives yet";
  let h = "";
  if (!objectives.length)
    h = '<div class="empty">Objectives appear here once the game has given you something to do: a notice, a message, a place to go.</div>';
  else {
    if (!active.length) h += '<div class="empty">Nothing open right now.</div>';
    for (const [g, name] of OBJ_GROUPS) {
      const list = active.filter((o) => o.group === g);
      if (list.length) h += '<div class="ggroup">' + name + "</div>" + list.map((o) => objRow(v, ui, o)).join("");
    }
    if (done.length) {
      h +=
        '<button type="button" class="gfold" data-oact="fold" aria-expanded="' +
        !ui.objFold +
        '">' +
        (ui.objFold ? "▸" : "▾") +
        " Completed (" +
        done.length +
        ")</button>";
      if (!ui.objFold)
        for (const [g, name] of OBJ_GROUPS) {
          const list = done.filter((o) => o.group === g);
          if (list.length) h += '<div class="ggroup">' + name + "</div>" + list.map((o) => objRow(v, ui, o)).join("");
        }
    }
  }
  return { active: active.length, tools, html: h };
}
