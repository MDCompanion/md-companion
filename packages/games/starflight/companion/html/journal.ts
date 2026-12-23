// The Journal panel: lines grouped into the messages they belong to; only lines the game displayed.

import type { Point } from "../../core/session/planner.ts";
import type { SessionView, StoredEvent } from "../../session.ts";
import { paragraphs } from "../../../shared/sentencecase.ts";
import { esc, textOf } from "../html.ts";
import type { Ui } from "../html.ts";

type V = SessionView;

type Line = StoredEvent & { text: string; message: number; stardate: string | null; galaxy: Point | null; source: string; seq: number };
const SOURCE_LABEL: Record<string, string> = { notice: "notice", message: "message", unknown: "" };
const journalOf = (v: V) => v.campaign.journal as unknown as Line[];

/** A message: its run of lines with the same message number and stardate, in the log's order. */
export interface JournalMessage {
  message: number;
  stardate: string | null;
  galaxy: Point | null;
  source: string;
  lines: string[];
  first: number;
  last: number;
}

/** The journal's lines grouped into the messages they belong to, oldest first. */
export function journalMessages(v: V): JournalMessage[] {
  const groups: JournalMessage[] = [];
  for (const l of journalOf(v)) {
    const g = groups[groups.length - 1];
    if (g && g.message === l.message && g.stardate === l.stardate && l.message !== 0) {
      g.lines.push(l.text);
      g.last = l.seq;
    } else
      groups.push({
        message: l.message,
        stardate: l.stardate,
        galaxy: l.galaxy,
        source: l.source,
        lines: [l.text],
        first: l.seq,
        last: l.seq,
      });
  }
  return groups;
}

export function journalHtml(v: V, ui: Ui): { count: string; html: string } {
  const journal = journalOf(v),
    q = ui.jfilter.trim().toUpperCase();
  const groups = journalMessages(v);
  const shown = q ? groups.filter((g) => g.lines.join(" ").toUpperCase().includes(q)) : groups;
  const count = journal.length + " lines" + (q ? " · " + shown.length + " matches" : "");
  const say = textOf(v, ui);
  if (!shown.length)
    return { count, html: '<div class="empty">' + (q ? "No matches." : "Message lines appear here as the game shows them.") + "</div>" };
  return {
    count,
    html: shown
      .slice(-300)
      .map(
        (g) =>
          '<div class="msg" data-first="' +
          g.first +
          '" data-last="' +
          g.last +
          '"><div class="meta">' +
          esc(g.stardate || "") +
          (g.galaxy ? " · " + g.galaxy.x + ", " + g.galaxy.y : "") +
          (SOURCE_LABEL[g.source] ? '<span class="tag">' + SOURCE_LABEL[g.source] + "</span>" : "") +
          "</div>" +
          (ui.textEasy
            ? paragraphs(g.lines)
                .map((para) => esc(say(para)))
                .join("<br>")
            : esc(say(g.lines.join(" ")))) +
          "</div>",
      )
      .join(""),
  };
}

/** The whole message a journal line belongs to (its run of lines with the same message and stardate). */
export function journalMessageBySeq(v: V, seq: number): { seq: number; stardate: string | null; text: string } | null {
  const journal = journalOf(v),
    i = journal.findIndex((l) => l.seq === seq);
  if (i < 0) return null;
  const same = (l: Line) => l.message === journal[i].message && l.stardate === journal[i].stardate && l.message !== 0;
  let a = i,
    b = i;
  while (a > 0 && same(journal[a - 1])) a--;
  while (b + 1 < journal.length && same(journal[b + 1])) b++;
  return {
    seq,
    stardate: journal[i].stardate,
    text: journal
      .slice(a, b + 1)
      .map((l) => l.text)
      .join(" "),
  };
}
