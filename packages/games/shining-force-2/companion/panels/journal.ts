// The log: what people have said, newest at the bottom, with the speaker's face beside the first
// line of each turn to speak and the place as a heading. The story only, or with the battle
// messages too; a search marks what it finds. The last 150 lines are drawn ("Earlier" adds more),
// and the list stays at the bottom while the reader is there.

import { art, pixels } from "../pixels.ts";
import { esc } from "../ui.ts";
import type { Panel, PanelContext } from "../ui.ts";
import type { JournalLine } from "../../panels.ts";
import { battleName } from "../../romdata.ts";
import { dressed, paint } from "./style.ts";

/** Lines drawn at first, and added by each "Earlier". */
export const PAGE = 150;

/** A matcher for a search (case-insensitive, the text taken literally), or null for none. */
export function matcher(query: string | null | undefined): RegExp | null {
  const q = String(query ?? "").trim();
  return q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi") : null;
}

/** Line breaks are the game's box width: on the panel the line runs on. */
const flat = (text: unknown) => String(text ?? "").replace(/\s*\n\s*/g, " ");

/** The lines to show, in order: battle messages only when asked for, and what the search finds. */
export function filterLines(lines: readonly JournalLine[], battle: boolean, rx: RegExp | null): JournalLine[] {
  return (lines ?? []).filter((l) => (battle || l.kind !== "battle") && (!rx || flat(l.text).search(rx) >= 0));
}

/** Escaped text with each match of the search in <mark>. */
export function highlight(text: unknown, rx: RegExp | null): string {
  const t = flat(text);
  if (!rx) return esc(t);
  let out = "";
  let at = 0;
  for (const m of t.matchAll(rx)) {
    const end = m.index + m[0].length;
    out += `${esc(t.slice(at, m.index))}<mark>${esc(t.slice(m.index, end))}</mark>`;
    at = end;
  }
  return out + esc(t.slice(at));
}

/** The lines as turns to speak: a new one when the speaker, the place or the battle changes. */
export function turnsOf(lines: readonly JournalLine[]): { heading: boolean; speaker: number | null; lines: JournalLine[] }[] {
  const out: { heading: boolean; speaker: number | null; lines: JournalLine[] }[] = [];
  let last: JournalLine | null = null;
  for (const l of lines) {
    const heading = !last || last.map !== l.map || (last.battle ?? null) !== (l.battle ?? null);
    if (heading || last?.speaker !== l.speaker) out.push({ heading, speaker: l.speaker ?? null, lines: [l] });
    else out[out.length - 1].lines.push(l);
    last = l;
  }
  return out;
}

const STYLE = `
#p-journal .jr-tools { display: flex; gap: calc(var(--u) * 1.5); flex: none; }
#p-journal .jr-tools input { flex: 1; min-width: 0; min-height: calc(var(--u) * 12); font: inherit; background: rgba(0, 0, 0, 0.3); color: var(--text); border: 2px solid var(--line); padding: 0 calc(var(--u) * 2); }
#p-journal .jr-place { margin: calc(var(--u) * 2) 0 calc(var(--u) * 1); padding-bottom: calc(var(--u) * 0.6); border-bottom: 1px solid var(--line); }
#p-journal .jr-turn { display: grid; grid-template-columns: calc(var(--u) * 13) minmax(0, 1fr); gap: calc(var(--u) * 2); margin-bottom: calc(var(--u) * 2); line-height: 1.2; overflow-wrap: anywhere; }
#p-journal .jr-turn.told { grid-template-columns: minmax(0, 1fr); }
#p-journal mark { background: #7a5c10; color: #fff; }
#p-journal .more { width: 100%; }
`;

interface State {
  root: HTMLElement;
  list: HTMLElement;
  battle: boolean;
  rx: RegExp | null;
  limit: number;
  stick: boolean;
  ctx: PanelContext;
  /** The pictures there were when it was last drawn. */
  serial: number;
}
const states = new WeakMap<HTMLElement, State>();

function listHtml(st: State): string {
  const { ctx } = st;
  if (!ctx.lines.some((l) => st.battle || l.kind !== "battle")) return `<p class="note">What people say is kept here to read again.</p>`;
  const kept = filterLines(ctx.lines, st.battle, st.rx);
  if (!kept.length) return `<p class="note">No lines found.</p>`;
  const start = Math.max(0, kept.length - st.limit);
  return (
    (start ? `<button type="button" class="fr more">Earlier</button>` : "") +
    turnsOf(kept.slice(start))
      .map(({ heading, speaker, lines }) => {
        const first = lines[0];
        const place = heading
          ? `<div class="jr-place gold">${esc(first.battle === null ? ctx.mapLabel(first.map) : battleName(first.battle))}</div>`
          : "";
        const text = lines.map((l) => `<div>${highlight(l.text, st.rx)}</div>`).join("");
        return speaker === null
          ? `${place}<div class="jr-turn told">${text ? `<div>${text}</div>` : ""}</div>`
          : `${place}<div class="jr-turn">${art(`p${speaker}`, 17)}<div><div class="gold t3">${esc(ctx.speaker(speaker))}</div>${text}</div></div>`;
      })
      .join("")
  );
}

function update(st: State): void {
  const from = st.list.scrollHeight - st.list.scrollTop;
  paint(st.list, listHtml(st));
  if (st.stick) st.list.scrollTop = st.list.scrollHeight;
  else st.list.scrollTop = st.list.scrollHeight - from;
}

function build(body: HTMLElement, ctx: PanelContext): State {
  const root = document.createElement("div");
  root.className = "sf";
  root.innerHTML = `<div class="jr-tools"><input type="search" placeholder="Search" aria-label="Search the log"><button type="button" class="fr jr-battle" aria-pressed="false">Battles</button><a class="exp fr" href="/companion/journal.md" download>Save</a></div><div class="scroll jr-list"></div>`;
  body.replaceChildren(root);
  const st: State = {
    root,
    list: root.querySelector(".jr-list") as HTMLElement,
    battle: false,
    rx: null,
    limit: PAGE,
    stick: true,
    ctx,
    serial: -1,
  };
  const search = root.querySelector("input") as HTMLInputElement;
  search.addEventListener("input", () => {
    st.rx = matcher(search.value);
    st.stick = true;
    update(st);
  });
  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    if (b.classList.contains("more")) {
      st.limit += PAGE;
      st.stick = false;
    } else {
      st.battle = !st.battle;
      b.setAttribute("aria-pressed", String(st.battle));
    }
    update(st);
  });
  st.list.addEventListener("scroll", () => {
    st.stick = st.list.scrollHeight - st.list.scrollTop - st.list.clientHeight < 40;
  });
  return st;
}

export const panel: Panel = {
  id: "journal",
  title: "Log",
  render(body, ctx, why) {
    dressed("p-journal-style", STYLE);
    let st = states.get(body);
    if (!st || !body.contains(st.root)) {
      st = build(body, ctx);
      states.set(body, st);
    }
    const same = st.ctx.lines === ctx.lines && st.ctx.view === ctx.view;
    st.ctx = ctx;
    if (why === "live" && same && st.serial === pixels.serial) return; // nothing here comes from the live view
    st.serial = pixels.serial;
    update(st);
  },
};
