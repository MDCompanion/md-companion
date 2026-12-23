// The Log panel: every message the game showed, newest first, one card each, with its date and the
// place it was heard small above it. Coordinates in a message are marked in cyan and a tap shows
// them on the galaxy map. "With places" keeps only the messages that name one.

import { paragraphs } from "../../../shared/sentencecase.ts";
import type { Lead } from "../../core/session/leads.ts";
import { esc, textOf } from "../html.ts";
import { journalMessages, type JournalMessage } from "../html/journal.ts";
import { ui } from "../panelstate.ts";
import { button, screenPanel, type Scene } from "./engine.ts";
import { place } from "./facts.ts";
import { st } from "./state.ts";
import { onTap } from "./taps.ts";

/** How many messages a page draws at most: the newest. */
const SHOWN = 120;

/** The message's text with each lead's coordinates as a cyan button. */
function marked(text: string, leads: Lead[]): string {
  const marks: [number, number, Lead][] = [];
  const upper = text.toUpperCase();
  for (const l of leads) {
    const t = l.text.toUpperCase();
    for (let at = upper.indexOf(t); t && at >= 0; at = upper.indexOf(t, at + t.length))
      if (!marks.some(([a, b]) => at < b && at + t.length > a)) marks.push([at, at + t.length, l]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  let h = "",
    pos = 0;
  for (const [a, b, l] of marks) {
    h += `${esc(text.slice(pos, a))}<button type="button" class="b inline place" data-do="leadMap" data-id="${esc(l.id)}">${esc(text.slice(a, b))}</button>`;
    pos = b;
  }
  return h + esc(text.slice(pos));
}

export function logHtml(s: Scene): string {
  const { v } = s,
    say = textOf(v, ui),
    leads = v.campaign.leads.filter((l) => l.system);
  const named = (g: JournalMessage) => leads.filter((l) => l.seq >= g.first && l.seq <= g.last);
  const all = journalMessages(v).reverse();
  const shown = (st.log === "places" ? all.filter((g) => named(g).length) : all).slice(0, SHOWN);
  const seg = `<div class="row acts tabs">${button("All", "logShow", { show: "all" }, { cls: `grow${st.log === "all" ? " on" : ""}` })}${button("With places", "logShow", { show: "places" }, { cls: `grow${st.log === "places" ? " on" : ""}` })}</div>`;
  if (!shown.length)
    return `${seg}<div class="scroll"><b class="h">${st.log === "places" ? "No message has named a place yet" : "Nothing read yet"}</b><p class="dim">Every message the game shows is kept here, newest first.</p></div>`;
  return (
    seg +
    `<div class="scroll gap tight" data-key="log${st.log}">${shown
      .map((g) => {
        const text = ui.textEasy ? paragraphs(g.lines).map((p) => say(p)) : [say(g.lines.join(" "))];
        const at = named(g);
        return (
          `<div class="card msg" data-key="m${g.first}"><span class="row dim"><span class="grow">${esc(g.stardate ?? "")}</span>${g.galaxy ? `<span>Heard at ${place(g.galaxy)}</span>` : ""}</span>` +
          text.map((p) => `<p>${marked(p, at)}</p>`).join("") +
          "</div>"
        );
      })
      .join("")}</div>`
  );
}

export const logScreen = screenPanel({ id: "journal", title: "Log", html: logHtml });

onTap({
  logShow: (d) => void (st.log = d.show as "all" | "places"),
});
