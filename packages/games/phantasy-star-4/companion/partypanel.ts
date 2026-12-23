// Phantasy Star IV's Party panel: the members' portraits down the left as buttons, and one member's
// whole sheet beside them: figures and gear on one page, techniques and skills with what each does
// on the other. The game spreads these over five menus and explains none of them.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { PanelViews } from "../panels.ts";
import type { PS4More } from "../screen.ts";
import type { AbilityLine, MemberSheet } from "../sheets.ts";
import { bar, esc, face, hpClass, narrowOf, paint, rootOf, UNKNOWN } from "./look.ts";

const CSS = `
.p4-party { flex-direction: row; }
.p4-party .who { flex: none; display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.p4-party .who button { flex: 0 1 calc(var(--u) * 19); min-height: calc(var(--u) * 12); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--u) * 0.3); padding: calc(var(--u) * 0.4) calc(var(--u) * 1); }
.p4-party .who button.low { border-color: var(--red); }
.p4-party .sheet { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.p4-party .two { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1); }
.p4-party .tabs .tab { flex: 1 0 auto; padding-inline: 0.3em; }
.p4-party .stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: calc(var(--u) * 0.3) calc(var(--u) * 4); }
.p4-party .stats .line { justify-content: space-between; }
.p4-party .gear { display: grid; grid-template-columns: max-content 1fr; gap: calc(var(--u) * 0.6) calc(var(--u) * 2); }
.p4-party .gear .g { display: contents; }
.p4-party .ab { display: grid; grid-template-columns: 10.6em 1fr; gap: 0 calc(var(--u) * 1.5); padding: calc(var(--u) * 0.7) calc(var(--u) * 0.6); border-bottom: 1px solid var(--dark); align-items: center; }
.p4-party.narrow { flex-direction: column; }
.p4-party.narrow .who { flex-direction: row; }
.p4-party.narrow .who button { flex: 1 1 0; }
.p4-party.narrow .who button .cut { display: none; }
.p4-party.narrow .sheet > .line, .p4-party.narrow .tabs { flex-wrap: wrap; }
.p4-party.narrow .tab { flex: 1 0 auto; }
.p4-party.narrow .sheet { min-height: 0; overflow-y: auto; scrollbar-width: thin; }
.p4-party.narrow .sheet > * { flex: none; }
.p4-party.narrow .two, .p4-party.narrow .ab, .p4-party.narrow .gear, .p4-party.narrow .stats { grid-template-columns: 1fr; }
`;

let picked = -1;
let page: "status" | "arts" = "status";
/** Opens on this member (a tap on their portrait in another panel). */
export function pickMember(id: number): void {
  picked = id;
}

const stat = (name: string, n: number) => `<span class="line"><span class="dim">${name}</span><span>${n}</span></span>`;

function status(m: MemberSheet): string {
  const gear = m.worn
    .map(
      (w) =>
        `<span class="g"><span class="dim nowrap">${esc(w.slot)}</span><span>${w.name ? `${esc(w.name)}${w.text ? ` <span class="green">${esc(w.text)}</span>` : ""}` : `<span class="dim">Empty</span>`}</span></span>`,
    )
    .join("");
  const learns = m.learns.map((l) => `<span class="nowrap">${esc(l.name)} at level ${l.level}</span>`).join(", ");
  return `<div class="box pad stats">${stat("Attack", m.attack)}${stat("Strength", m.strength)}${stat("Defence", m.defence)}${stat("Mental", m.mental)}${stat("Magic def.", m.magic)}${stat("Agility", m.agility)}<span></span>${stat("Dexterity", m.dexterity)}</div>
  <div class="scroll"><div class="gear">${gear}</div>${learns ? `<p class="learns"><span class="gold">Learns next:</span> ${learns}</p>` : ""}</div>`;
}

/** Bit 0 of `where`: usable in battle; bit 1: outside it. */
const when = (a: AbilityLine): string => (a.where === 2 ? `<span class="dim"> Not in battle.</span>` : "");
function arts(m: MemberSheet): string {
  const line = (a: AbilityLine) =>
    `<div class="ab${a.enough ? "" : " dim"}"><span class="line apart"><span class="nowrap">${esc(a.name)}</span>${
      a.uses
        ? `<span class="nowrap ${a.uses[0] ? "gold" : "red"}">${a.uses[0]}/${a.uses[1]}</span>`
        : `<span class="nowrap ${a.enough ? "cyan" : "red"}">${a.cost} TP</span>`
    }</span><span>${esc(a.text)}.${when(a)}</span></div>`;
  const part = (title: string, note: string, list: AbilityLine[]) =>
    list.length
      ? `<div class="line apart gold"><span>${title}</span><span class="dim t3">${note}</span></div>${list.map(line).join("")}`
      : "";
  return `<div class="scroll">${part("Techniques", "cost", m.techs)}${part("Skills", "uses left", m.skills)}${
    m.techs.length + m.skills.length ? "" : `<p class="dim">No techniques or skills yet.</p>`
  }</div>`;
}

function sheetHtml(more: PS4More, size: PanelSize): string {
  const all = more.sheets;
  const m = all.find((x) => x.id === picked) ?? all[0];
  if (!m) return `<p class="dim">Nobody is in the party yet.</p>`;
  const narrow = narrowOf(size);
  const hurt = more.party.filter((p) => p.down || hpClass(p.hp, p.hpMax) === "low").map((p) => p.id);
  const nameOf = (id: number) => more.party.find((p) => p.id === id)?.name ?? "";
  const who = all
    .map(
      (x) =>
        `<button type="button" class="box${x === m ? " on" : ""}${hurt.includes(x.id) ? " low" : ""}" data-member="${x.id}" aria-label="${esc(nameOf(x.id))}">${face(more, x.id, narrow ? 1 : 2)}<span class="cut ${x === m ? "gold" : ""}">${esc(nameOf(x.id))}</span></button>`,
    )
    .join("");
  const now = more.party.find((p) => p.id === m.id)!;
  const next = m.next ? `<span class="push nowrap"><span class="dim">Next level</span> ${m.next.toLocaleString("en-US")}</span>` : "";
  const tab = (id: typeof page, title: string) =>
    `<button type="button" class="box tab${page === id ? " on gold" : ""}" data-page="${id}" aria-pressed="${page === id}">${title}</button>`;
  return `<div class="who">${who}</div><div class="sheet">
  <div class="line"><span class="t6 gold">${esc(now.name)}</span><span class="nowrap">Level ${m.level}</span>${narrow ? "" : `<span class="dim nowrap">${esc(m.job)}</span>`}${next}</div>
  <div class="two">${bar(now.hp, now.hpMax, hpClass(now.hp, now.hpMax), `HP ${now.hp}/${now.hpMax}`)}${now.tpMax ? bar(now.tp, now.tpMax, "tp", `TP ${now.tp}/${now.tpMax}`) : ""}</div>
  <div class="tabs">${tab("status", "Stats")}${tab("arts", m.techs.length || !m.skills.length ? "Techniques" : "Skills")}<button type="button" class="box tab" data-page="bag">Items</button></div>
  ${page === "status" ? status(m) : arts(m)}</div>`;
}

export const ps4PartyPanel: PagePanel<PanelViews> = {
  id: "party",
  title: "Party",
  draw(host, views, size, tools) {
    const root = rootOf(host, "p4-party", size, CSS);
    if (!root.dataset.taps) {
      root.dataset.taps = "1";
      root.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-member], [data-page]");
        if (!b) return;
        if (b.dataset.page === "bag") return tools?.show("bag");
        if (b.dataset.page) page = b.dataset.page as typeof page;
        else picked = Number(b.dataset.member);
        tools?.redraw();
      });
    }
    paint(root, views.more ? sheetHtml(views.more, size) : UNKNOWN);
  },
};
