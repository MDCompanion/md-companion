// The journal follows the current save. The complete guide is a separate, optional reference.

import type { PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { PanelViews } from "../panels.ts";
import type { QuestState, QuestView } from "../quests.ts";
import type { PS4More } from "../screen.ts";
import { esc, paint, rootOf, UNKNOWN } from "./look.ts";

const CSS = "";
const money = (n: number): string => (n ? `${n.toLocaleString("en-US")} meseta` : "No reward");

/** One line a job: its name and what it pays. */
const row = (q: QuestView, colour = ""): string =>
  `<div class="q-job line apart ${colour}"><span>${esc(q.name)}</span><span class="nowrap">${money(q.reward)}</span></div>`;
const part = (title: string, colour: string, rows: string[], note = ""): string =>
  rows.length
    ? `<div class="line apart q-head ${colour}"><span>${title}</span>${note ? `<span class="dim">${note}</span>` : ""}</div>${rows.join("")}`
    : "";

/** The jobs to act on first, each under way with its next step; those still to come under what opens them. */
function jobs(all: readonly QuestView[]): string {
  const of = (state: QuestState) => all.filter((q) => q.state === state);
  const later = of("later");
  return [
    ...of("taken").map(
      (q) =>
        `<div class="box q-job q-now"><span class="line apart"><span class="t5 gold">${esc(q.name)}</span><span class="nowrap">${money(q.reward)}</span></span><span>${esc(q.next)}</span></div>`,
    ),
    part(
      "Ask at the guild",
      "green",
      of("open").map((q) => row(q)),
      "in Aiedo",
    ),
    ...[...new Set(later.map((q) => q.next))].map((when) =>
      part(
        esc(when),
        "",
        later.filter((q) => q.next === when).map((q) => row(q, "dim")),
      ),
    ),
    part(
      "Finished",
      "green",
      of("paid").map((q) => row(q, "dim")),
    ),
    part(
      "No longer offered",
      "",
      of("gone").map((q) => row(q, "dim")),
    ),
  ].join("");
}

export function hasQuests(views: PanelViews): boolean {
  return !!(views.more?.journal?.length || views.more?.quests.length);
}

export function questsHtml(more: PS4More, _size: PanelSize): string {
  const journal =
    more.journal
      ?.map(
        (q) =>
          `<div class="box q-job"><span class="t5 ${q.status === "Finished" ? "green" : "gold"}">${esc(q.name)}</span><span>${q.status}</span></div>`,
      )
      .join("") ?? "";
  if (!journal && !more.quests.length) return "";
  const before = more.before.map((g) => `<span class="q-before dim"><span class="tick"></span><span>${esc(g)}</span></span>`).join("");
  return `<div class="quests">
  ${more.goal ? `<div class="box on q-goal"><span class="star t5"></span><span class="t5">${esc(more.goal)}</span></div>` : ""}
  ${before ? `<div class="q-done">${before}</div>` : ""}
  ${journal || `<div class="q-guild t5 gold">Hunters' Guild jobs</div>${jobs(more.quests)}`}</div>`;
}

export const ps4QuestsPanel: PagePanel<PanelViews> = {
  id: "quests",
  title: "Quests",
  draw(host, views, size) {
    const root = rootOf(host, "p4-quests", size, CSS);
    const more = views.more;
    paint(root, more ? `<div class="scroll">${questsHtml(more, size)}</div>` : UNKNOWN);
  },
};
