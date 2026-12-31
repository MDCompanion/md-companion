// The force: everyone who has joined, twelve to a page, with their face, class, level and health;
// a tap opens one member in full (figures, gear, spells, what the last level gave).

import type { LevelUp, PanelView, RosterMember } from "../../panels.ts";
import { memberPortrait } from "../../portraits.ts";
import { CLASS_NAMES, FIRST_PROMOTED, PROMOTION_LEVEL } from "../../romdata.ts";
import { art } from "../pixels.ts";
import { conditions, esc } from "../ui.ts";
import type { Panel, PanelContext } from "../ui.ts";
import { itemWords, spellFacts, spellWords } from "./gear.ts";
import { dressed, figures, hpBar, paint, plainBar, tileHtml } from "./style.ts";

const STYLE = `
#p-party .pt-all { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; overscroll-behavior: contain; touch-action: pan-y; }
#p-party .pt-one { flex: 1; min-height: 0; display: grid; grid-template-columns: calc(var(--u) * 54) minmax(0, 1fr); gap: calc(var(--u) * 1.5); }
#p-party .pt-one > div { display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); min-height: 0; min-width: 0; }
#p-party .pt-one > div:first-child { overflow-y: auto; scrollbar-width: none; touch-action: pan-y; }
#p-party .pt-one > div:first-child > * { flex: none; }
#p-party .pt-one > div:first-child > .card { padding-left: calc(var(--u) * 1); padding-right: calc(var(--u) * 1); }
#p-party .pt-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1.2); }
#p-party .pt-list .card { display: flex; align-items: center; gap: calc(var(--u) * 1.6); padding: calc(var(--u) * 0.4) calc(var(--u) * 1.4); }
#p-party .pt-what { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--u) * 2); line-height: 1; }
#p-party .pt-list .worn { border-color: var(--warn); }
#p-party .pt-nav { display: flex; gap: calc(var(--u) * 1.5); flex: none; }
#p-party .pt-nav button { flex: 1; }
#p-party .narrow .pt-one { grid-template-columns: minmax(0, 1fr); overflow-y: auto; }
#p-party .narrow .pt-one > div { min-height: auto; }
`;

const PER_PAGE = 12;
/** Up to this many have room for a larger picture. */
const FEW = 4;

export const className = (m: Pick<RosterMember, "class">): string => CLASS_NAMES[m.class] ?? "";

/** Fighters first, then those waiting; each in the order they joined the list. */
export const lineUp = (roster: readonly RosterMember[]): RosterMember[] => [
  ...roster.filter((m) => m.active),
  ...roster.filter((m) => !m.active),
];

/** What to say of promotion: ready, how far off, or nothing once promoted. */
export function promotion(m: Pick<RosterMember, "class" | "level">): { words: string; ready: boolean } | null {
  if (m.class >= FIRST_PROMOTED) return null;
  return m.level >= PROMOTION_LEVEL
    ? { words: "Ready to promote", ready: true }
    : { words: `Promotes from level ${PROMOTION_LEVEL}`, ready: false };
}

/** What a level gave: "HP +2 ATT +1". */
export function gainWords(l: LevelUp): string {
  const g = l.gains;
  return (
    [
      ["HP", g.hp],
      ["MP", g.mp],
      ["ATT", g.attack],
      ["DEF", g.defence],
      ["AGI", g.agility],
    ] as const
  )
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k} +${n}`)
    .join("  ");
}

/** One member: face, name, class and level (or what ails them), points and figures; `big` for a small force. */
export function memberCard(ctx: PanelContext, m: RosterMember, big = false): string {
  const ill = conditions(m.condition);
  const second = ill.length
    ? { second: esc(ill.join(", ")), tone: "foe" }
    : promotion(m)?.ready
      ? { second: "Can promote", tone: "good" }
      : { second: `${esc(className(m))} ${m.level}` };
  const tile = tileHtml({
    picture: art(`p${memberPortrait(m.index, m.class)}`, big ? 25 : 17),
    name: esc(ctx.member(m.index)),
    ...second,
    bar: hpBar(m.hp, m.hpMax),
    points: [m.hp <= 0 ? ["Fallen", "bad"] : [`HP ${m.hp}/${m.hpMax}`], ...(m.mpMax ? [[`MP ${m.mp}/${m.mpMax}`] as [string]] : [])],
    figures: [
      ["ATT", `${m.attack}`],
      ["DEF", `${m.defence}`],
      ["AGI", `${m.agility}`],
      ["MOV", `${m.move}`],
    ],
  });
  return `<button type="button" class="card mt${m.hp <= 0 ? " down" : ""}" data-member="${m.index}">${tile}</button>`;
}

export function memberPage(ctx: PanelContext, view: PanelView, m: RosterMember): string {
  const p = promotion(m);
  const ill = conditions(m.condition);
  const figure = (name: string, now: number, base: number): [string, string, string] => [
    name,
    `${now}`,
    now > base ? "good" : now < base ? "bad" : "",
  ];
  const items = m.items
    .map((i) => {
      const words = itemWords(view, i.index, (n) => ctx.name("spell", n));
      return `<div class="card${i.equipped ? " worn" : ""}">${art(`i${i.index}`, 9)}<span class="pt-what"><span>${esc(ctx.name("item", i.index))}</span><span class="${i.broken ? "bad" : ""}">${esc(i.broken ? "Broken" : words.join(", "))}</span></span></div>`;
    })
    .join("");
  const spells = m.spells
    .map((s) => {
      const f = spellFacts(view, s.index, s.level);
      return `<div class="card">${art(`i${128 + s.index}`, 9)}<span class="pt-what"><span>${esc(ctx.name("spell", s.index))} ${s.level}</span><span>${esc([f ? `${f.cost} MP` : "", f ? spellWords(f) : ""].filter(Boolean).join(", "))}</span></span></div>`;
    })
    .join("");
  const ups = view.growth[m.index] ?? [];
  const last = ups[ups.length - 1];
  const gained = last ? gainWords(last) : "";
  return `<div class="pt-one"><div><div class="row">${art(`p${memberPortrait(m.index, m.class)}`, 26)}<div class="grow"><div class="t5 gold cut">${esc(ctx.member(m.index))}</div><div>${esc(className(m))}</div><div>Level ${m.level}</div></div></div>
<div><div>HP ${m.hp}/${m.hpMax}</div>${hpBar(m.hp, m.hpMax)}</div>${m.mpMax ? `<div><div>MP ${m.mp}/${m.mpMax}</div>${plainBar(m.mp, m.mpMax, "mp")}</div>` : ""}
<div class="card">${figures([
    figure("ATT", m.attack, m.base.attack),
    figure("DEF", m.defence, m.base.defence),
    figure("AGI", m.agility, m.base.agility),
    figure("MOV", m.move, m.base.move),
  ])}</div>
<div><div>EXP ${m.experience}/100</div>${plainBar(m.experience, 100, "xp")}</div>
${ill.length ? `<div class="foe">${esc(ill.join(", "))}</div>` : ""}${p ? `<div class="${p.ready ? "good" : ""}">${p.words}</div>` : ""}
<div>Beat ${m.kills}, fell ${m.defeats}</div></div>
<div class="scroll"><div class="gold">Gear</div><div class="pt-list">${items || `<span>Nothing carried</span>`}</div>${spells ? `<div class="gold">Magic</div><div class="pt-list">${spells}</div>` : ""}${gained ? `<div class="gold">Level ${last.level} gave</div><div>${gained}</div>` : ""}</div></div>`;
}

interface State {
  root: HTMLElement;
  main: HTMLElement;
  nav: HTMLElement;
  ctx: PanelContext;
  one: number | null;
  page: number;
}
const states = new WeakMap<HTMLElement, State>();

function update(st: State): void {
  const { ctx } = st;
  const list = lineUp(ctx.view.roster);
  st.root.classList.toggle("narrow", st.root.clientWidth > 0 && st.root.clientWidth < st.root.clientHeight);
  if (!list.length) {
    paint(st.main, `<p class="note">Start a game to see the Force.</p>`);
    paint(st.nav, "");
    return;
  }
  const at = st.one === null ? -1 : list.findIndex((m) => m.index === st.one);
  if (at >= 0) {
    paint(st.main, memberPage(ctx, ctx.view, list[at]));
    paint(
      st.nav,
      `<button type="button" class="fr" data-go="all">Back</button><button type="button" class="fr" data-go="step" data-by="-1">Previous</button><button type="button" class="fr" data-go="step" data-by="1">Next</button>`,
    );
    return;
  }
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  st.page = Math.min(st.page, pages - 1);
  const shown = list.slice(st.page * PER_PAGE, (st.page + 1) * PER_PAGE);
  paint(
    st.main,
    `<div class="pt-all mt-all${list.length <= FEW ? " few" : ""}">${shown.map((m) => memberCard(ctx, m, list.length <= FEW)).join("")}</div>`,
  );
  paint(
    st.nav,
    pages < 2
      ? ""
      : Array.from(
          { length: pages },
          (_, i) =>
            `<button type="button" class="fr" data-go="page" data-by="${i}" aria-pressed="${i === st.page}">${i === 0 ? "Fighting" : pages === 2 ? "Waiting" : `Waiting ${i}`}</button>`,
        ).join(""),
  );
}

export const panel: Panel = {
  id: "party",
  title: "Force",
  count: (ctx) => (ctx.view.roster.length ? String(ctx.view.roster.length) : ""),
  render(body, ctx) {
    dressed("p-party-style", STYLE);
    let st = states.get(body);
    if (!st || !body.contains(st.root)) {
      const root = document.createElement("div");
      root.className = "sf";
      root.innerHTML = `<div class="pt-main" style="flex:1;min-height:0;display:flex;flex-direction:column"></div><div class="pt-nav"></div>`;
      body.replaceChildren(root);
      const made: State = {
        root,
        main: root.querySelector(".pt-main") as HTMLElement,
        nav: root.querySelector(".pt-nav") as HTMLElement,
        ctx,
        one: null,
        page: 0,
      };
      root.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-member], [data-go]");
        if (!b) return;
        if (b.dataset.member !== undefined) made.one = Number(b.dataset.member);
        else if (b.dataset.go === "all") made.one = null;
        else if (b.dataset.go === "page") made.page = Number(b.dataset.by);
        else {
          const list = lineUp(made.ctx.view.roster);
          const i = list.findIndex((m) => m.index === made.one);
          made.one = list[(i + Number(b.dataset.by) + list.length) % list.length].index;
        }
        update(made);
      });
      st = made;
      states.set(body, st);
    }
    st.ctx = ctx;
    update(st);
  },
};
