// The pages for choices that last. Promotion: every member who has none yet, with the figures now
// and at a level of the new class, promoted at once or after waiting, both classes where there are
// two, and the item the second one takes. Goals: the step the story asks for now, and after one tap
// what is easily missed (members, second classes' items, mithril) with its place. And the
// blacksmith's page of Items (items.ts shows it).

import { LOOK_AHEAD, MITHRIL, SMITH_PRICE } from "../../guide.ts";
import type { Five, Promotion, Way } from "../../guide.ts";
import type { PanelView, RosterMember } from "../../panels.ts";
import { memberPortrait } from "../../portraits.ts";
import { battleName, CLASS_NAMES, PROMOTION_LEVEL } from "../../romdata.ts";
import { flagIn, hintsNow, recruitsNow, SMITH_FROM, SMITH_WHERE, stepNow } from "../../story.ts";
import { art } from "../pixels.ts";
import { esc } from "../ui.ts";
import type { Panel, PanelContext } from "../ui.ts";
import { beforeAfter, itemFacts } from "./gear.ts";
import { dressed, paint } from "./style.ts";

const STYLE = `
.sf .gd-two { flex: 1; min-height: 0; display: grid; grid-template-columns: calc(var(--u) * 46) minmax(0, 1fr); gap: calc(var(--u) * 2.5); }
.sf .gd-list, .sf .gd-told { display: flex; flex-direction: column; gap: calc(var(--u) * 1); min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: none; }
.sf .gd-list > *, .sf .gd-told > * { flex: none; }
.sf .gd-list button { display: flex; align-items: center; gap: calc(var(--u) * 1.5); padding: calc(var(--u) * 0.6) calc(var(--u) * 1.2); }
.sf .gd-ways { display: flex; gap: calc(var(--u) * 1.5); }
.sf .gd-ways button { flex: 1; }
.sf .gd-table { display: grid; column-gap: calc(var(--u) * 1); }
.sf .gd-table span { text-align: right; padding: calc(var(--u) * 0.25) 0; white-space: nowrap; }
.sf .gd-table .gd-name { text-align: left; }
.sf .gd-goals { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); }
.sf .gd-goals > * { flex: none; }
.sf .gd-goals button { align-self: flex-start; }
.sf .gd-find { display: flex; align-items: center; gap: calc(var(--u) * 2); }
.sf .gd-pic { flex: none; width: calc(var(--u) * 12); display: grid; justify-items: center; }
.sf .gd-smith { flex: none; height: calc(var(--u) * 55); }
.sf.narrow .gd-two { grid-template-columns: minmax(0, 1fr); overflow-y: auto; height: auto; }
`;

const NAMES = ["HP", "MP", "ATT", "DEF", "AGI"] as const;
const className = (n: number) => CLASS_NAMES[n] ?? `Class ${n}`;
const chance = (one: number) => `1/${one}`;

/** Something is easily missed: where it lies, once the player asked to see what is hidden. */
function whereIs(view: PanelView, flags: string, item: number): string {
  if (!view.secrets) return "Goals can show where it lies.";
  const lies = new Set((view.finds ?? []).filter((f) => f.item === item).map((f) => f.flag));
  const hints = hintsNow(flags).filter((h) => lies.has(h.flag));
  return hints.length ? hints[0].where : "Not to be had yet.";
}

/** What the second class takes, and whether it is there: "Warrior Pride: Jaha has it". */
export function itemLine(ctx: PanelContext, w: Way): string {
  if (w.item === null) return "";
  const [cls, words] =
    w.holder !== null ? ["good", `${ctx.member(w.holder)} has it`] : w.stored ? ["bad", "in the Caravan"] : ["bad", "you have none"];
  return `<div class="${cls}">${esc(ctx.name("item", w.item))}: ${esc(words)}</div>`;
}

/** What to do about an item that is not carried. */
const itemHelp = (ctx: PanelContext, w: Way): string =>
  w.item === null || w.holder !== null
    ? ""
    : `<div>${esc(w.stored ? "Somebody must carry it to the priest." : `${ctx.name("item", w.item)}: ${whereIs(ctx.view, ctx.live.flags ?? "", w.item)}`)}</div>`;

/** The table: each figure now, and at LOOK_AHEAD of the new class for each level it could be promoted at. */
export function promotionTable(p: Promotion, w: Way): string {
  const shown = NAMES.map((name, i) => ({ name, i })).filter(({ i }) => p.now[i] || w.later[0][i]);
  const tone = (n: number, from: number) => (n > from ? "good" : n < from ? "bad" : "");
  const cells: string[] = [
    `<span class="gd-name">No gear</span><span>Now</span>`,
    ...p.at.map((l) => `<span>at ${l}</span>`),
    ...shown.map(
      ({ name, i }) =>
        `<span class="gd-name">${name}</span><span>${p.now[i]}</span>${w.later
          .map((f: Five, n) => `<span class="${n ? tone(f[i], w.later[0][i]) : ""}">${f[i]}</span>`)
          .join("")}`,
    ),
    `<span class="gd-name">MOV</span><span>${p.move}</span>${p.at.map(() => `<span class="${tone(w.facts.move, p.move)}">${w.facts.move}</span>`).join("")}`,
  ];
  return `<div>${esc(className(w.to))} ${LOOK_AHEAD}, if promoted</div><div class="gd-table" style="grid-template-columns:repeat(${p.at.length + 2}, 1fr)">${cells.join("")}</div>`;
}

/** What else the class changes at once, in words. */
export function changesAtOnce(ctx: PanelContext, p: Promotion, w: Way): string[] {
  const out: string[] = [];
  const [a, b] = [p.facts, w.facts];
  if (b.flies && !a.flies) out.push("Flies over all ground");
  if (a.critical && b.critical && a.critical.one !== b.critical.one)
    out.push(`Critical ${chance(a.critical.one)} to ${chance(b.critical.one)}`);
  if (a.twice !== b.twice) out.push(`Attacks twice ${chance(a.twice)} to ${chance(b.twice)}`);
  if (a.back !== b.back) out.push(`Strikes back ${chance(a.back)} to ${chance(b.back)}`);
  if (w.forgets) out.push("Forgets every spell");
  if (w.off.length) out.push(`Can no longer wear: ${w.off.map((i) => ctx.name("item", i)).join(", ")}`);
  if (w.spells.length)
    out.push(`Learns ${w.spells.map((s) => `${ctx.name("spell", s.spell.index)} ${s.spell.level} at ${s.level}`).join(", ")}`);
  return out;
}

/** What one way gives against the other, at LOOK_AHEAD: "DEF -4, AGI +5". */
export function against(p: Promotion, w: Way): string {
  const other = p.ways.find((q) => q !== w);
  if (!other) return "";
  const parts = [
    ...NAMES.map((n, i): [string, number] => [n, w.later[0][i] - other.later[0][i]]),
    ["MOV", w.facts.move - other.facts.move],
  ];
  const words = parts.filter(([, by]) => by).map(([n, by]) => `${n} ${Number(by) > 0 ? "+" : ""}${by}`);
  return `Against ${className(other.to)}: ${words.join(", ") || "the same figures"}`;
}

export function promotionHtml(ctx: PanelContext, p: Promotion, w: Way): string {
  const m = ctx.view.roster.find((q) => q.index === p.member)!;
  const [soon, ...later] = p.at;
  const wait = later[0];
  const ways =
    p.ways.length > 1
      ? `<div class="gd-ways">${p.ways.map((q) => `<button type="button" class="fr" data-way="${q.to}" aria-pressed="${q === w}">${esc(className(q.to))}</button>`).join("")}</div>`
      : "";
  const versus = against(p, w);
  return `<div class="row"><span class="t5 gold cut grow">${esc(ctx.member(p.member))}</span><span>${esc(className(m.class))} ${m.level}</span></div>
<div class="${p.ready ? "good" : ""}">${p.ready ? "Ready. Back to level 1." : `The priest asks for level ${PROMOTION_LEVEL}.`}</div>${ways}${itemLine(ctx, w)}${promotionTable(p, w)}${itemHelp(ctx, w)}${versus ? `<div>${esc(versus)}</div>` : ""}${changesAtOnce(
    ctx,
    p,
    w,
  )
    .map((t) => `<div>${esc(t)}</div>`)
    .join(
      "",
    )}<div>Levels are partly luck: these are averages.${wait ? ` Waiting to ${wait} means ${wait - soon} more levels first.` : ""}</div>`;
}

interface State {
  root: HTMLElement;
  list: HTMLElement;
  told: HTMLElement;
  ctx: PanelContext;
  picked: number | null;
  /** Whom the priest's list marked last: a member tapped holds until it marks another. */
  asked: number | null;
  way: number | null;
}
const states = new WeakMap<HTMLElement, State>();

function memberRow(ctx: PanelContext, m: RosterMember, attr: string, under: string, on: boolean, good = false): string {
  return `<button type="button" class="card${on ? " on" : ""}" ${attr}="${m.index}">${art(`p${memberPortrait(m.index, m.class)}`, 9)}<span class="grow"><span class="gold cut" style="display:block">${esc(ctx.member(m.index))}</span><span class="cut ${good ? "good" : ""}" style="display:block">${esc(under)}</span></span></button>`;
}

function updatePromotion(st: State): void {
  const { ctx } = st;
  const { view, live } = ctx;
  const all = [...(view.promotions ?? [])].sort((a, b) => Number(b.ready) - Number(a.ready));
  st.root.classList.toggle("narrow", st.root.clientWidth > 0 && st.root.clientWidth < st.root.clientHeight);
  if (!all.length) {
    paint(st.list, "");
    paint(st.told, `<div>${view.roster.length ? "Everybody in the force has been promoted." : "Start a game to see the Force."}</div>`);
    return;
  }
  if (live.scene.startsWith("church") && live.marked != null && live.marked !== st.asked) {
    st.asked = live.marked;
    if (all.some((p) => p.member === live.marked)) st.picked = live.marked;
  }
  const p = all.find((q) => q.member === st.picked) ?? all[0];
  const w = p.ways.find((q) => q.to === st.way) ?? p.ways[0];
  paint(
    st.list,
    all
      .map((q) => {
        const m = view.roster.find((r) => r.index === q.member)!;
        return memberRow(ctx, m, "data-member", q.ready ? "Ready" : `Level ${m.level}`, q === p, q.ready);
      })
      .join(""),
  );
  paint(st.told, promotionHtml(ctx, p, w));
}

/** Who can still be promoted, down the side, and what it would make of one of them. */
export const promotion: Panel = {
  id: "promotion",
  title: "Promotion",
  count: (ctx) => {
    const n = (ctx.view.promotions ?? []).filter((p) => p.ready).length;
    return n ? String(n) : "";
  },
  render(body, ctx) {
    dressed("p-guide-style", STYLE);
    let st = states.get(body);
    if (!st || !body.contains(st.root)) {
      const root = document.createElement("div");
      root.className = "sf";
      root.innerHTML = `<div class="gd-two"><div class="gd-list"></div><div class="gd-told"></div></div>`;
      body.replaceChildren(root);
      const made: State = {
        root,
        list: root.querySelector(".gd-list") as HTMLElement,
        told: root.querySelector(".gd-told") as HTMLElement,
        ctx,
        picked: null,
        asked: null,
        way: null,
      };
      root.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-member], [data-way]");
        if (!b) return;
        if (b.dataset.way) made.way = Number(b.dataset.way);
        else {
          made.picked = Number(b.dataset.member);
          made.told.scrollTop = 0;
        }
        updatePromotion(made);
      });
      st = made;
      states.set(body, st);
    }
    st.ctx = ctx;
    updatePromotion(st);
  },
};

// ---- The blacksmith ---------------------------------------------------------------------------------

/** Whose weapon the blacksmith makes, and what it may turn out to be. */
export function smithHtml(ctx: PanelContext, client: number | null): string {
  const { view, live } = ctx;
  const s = view.smith;
  if (!s) return `<p class="note">Start a game to see the blacksmith's work.</p>`;
  const names = [...new Set(s.carried)].map((m) => ctx.member(m)).join(", ");
  const gold = live.money ?? view.money ?? 0;
  const held = [s.carried.length ? `${s.carried.length} with ${names}` : "", s.stored ? `${s.stored} in the Caravan` : ""]
    .filter(Boolean)
    .join(", ");
  const head = `<div class="row">${art(`i${MITHRIL}`, 9)}<span class="grow cut">${held ? `Mithril: ${esc(held)}` : "You have no mithril yet"}</span><span class="${gold < SMITH_PRICE ? "bad" : "gold"}">${SMITH_PRICE} gold</span></div>${
    s.orders.length ? `<div class="good">Ordered: ${esc(s.orders.map((i) => ctx.name("item", i)).join(", "))}</div>` : ""
  }`;
  const foot = `<div>One mithril makes one weapon. Leave the village and come back for it.</div>${
    view.secrets && flagIn(live.flags ?? "", SMITH_FROM) ? `<div>${esc(SMITH_WHERE)}</div>` : ""
  }`;
  if (!s.forgings.length) return `${head}<div>Only for promoted members, and nobody is promoted yet.</div>${foot}`;
  const f = s.forgings.find((q) => q.member === client) ?? s.forgings[0];
  const who = view.roster.find((m) => m.index === f.member)!;
  const weapons = f.weapons
    .map(({ item, percent }) => {
      const i = itemFacts(view, item);
      const can = i && ((i.classes >>> who.class) & 1) === 1;
      const worn = who.items.find((q) => q.equipped && itemFacts(view, q.index)?.kind === "weapon");
      const after = who.attack - (worn ? (itemFacts(view, worn.index)?.attack ?? 0) : 0) + (i?.attack ?? 0);
      const wearers = i ? [...CLASS_NAMES.keys()].filter((c) => (i.classes >>> c) & 1).map(className) : [];
      return `<div class="row">${art(`i${item}`, 9)}<b class="gold">${percent}%</b><span class="cut grow">${esc(ctx.name("item", item))}</span>${
        can
          ? beforeAfter({ name: "ATT", by: after - who.attack, now: who.attack, after })
          : `<span class="bad">Only ${esc(wearers.join(", "))}</span>`
      }</div>`;
    })
    .join("");
  return `${head}<div class="gd-two gd-smith"><div class="gd-list">${s.forgings
    .map((q) => {
      const m = view.roster.find((r) => r.index === q.member)!;
      return memberRow(ctx, m, "data-client", className(m.class), q === f);
    })
    .join(
      "",
    )}</div><div class="gd-told"><div class="t5 gold">For ${esc(ctx.member(f.member))}, by chance</div>${weapons}</div></div>${foot}`;
}

// ---- The goals --------------------------------------------------------------------------------------

export function goalsHtml(ctx: PanelContext): string {
  const { view, live } = ctx;
  const flags = live.flags;
  if (!flags) return `<p class="note">Start a game to see your next goal.</p>`;
  const step = stepNow(flags);
  const out: string[] = [];
  if (!step) out.push(`<div class="t5 gold">The story is told</div><div>Zeon has fallen.</div>`);
  else {
    out.push(`<div class="t5 gold">${live.battle ? "The battle now" : "What to do now"}</div>`);
    if (!live.battle) out.push(...step.way.map((w) => `<div>${esc(w)}</div>`));
    const battle = live.battle ? live.battle.index : step.battle;
    if (battle !== undefined)
      out.push(
        `<div class="card"><div class="gold">Battle ${battle}: ${esc(battleName(battle))}</div><div>Won when ${view.leaders?.includes(battle) ? "their leader falls" : "every foe has fallen"}, lost when ${esc(ctx.member(0))} falls.</div></div>`,
      );
  }
  out.push(
    `<button type="button" class="fr" data-secrets="${view.secrets ? "" : "on"}">${view.secrets ? "Hide what is easily missed" : "Show what is easily missed"}</button>`,
  );
  if (view.secrets) {
    const people = recruitsNow(flags);
    const things = hintsNow(flags);
    const itemAt = (flag: number) => view.finds?.find((f) => f.flag === flag)?.item;
    // What lies on this map comes first.
    const here = new Set((view.finds ?? []).filter((f) => f.map === live.map).map((f) => f.flag));
    things.sort((a, b) => Number(here.has(b.flag)) - Number(here.has(a.flag)));
    out.push(
      ...people.map(
        (r) =>
          `<div class="gd-find"><span class="gd-pic">${art(`p${r.id}`, 9)}</span><span class="grow"><b class="gold">${esc(ctx.member(r.id))}</b>: ${esc(r.where)}</span></div>`,
      ),
      ...things.map((h) => {
        const item = itemAt(h.flag);
        return `<div class="gd-find"><span class="gd-pic">${item === undefined ? "" : art(`i${item}`, 9)}</span><span class="grow"><b class="gold">${item === undefined ? "Hidden" : esc(ctx.name("item", item))}</b>: ${esc(h.where)}</span></div>`;
      }),
    );
    if (!people.length && !things.length) out.push(`<div>Nothing more to look for just now.</div>`);
  }
  return out.join("");
}

const goalsOf = new WeakMap<HTMLElement, { root: HTMLElement; ctx: PanelContext }>();
export const goals: Panel = {
  id: "goals",
  title: "Goals",
  render(body, ctx) {
    dressed("p-guide-style", STYLE);
    let st = goalsOf.get(body);
    if (!st || !body.contains(st.root)) {
      const root = document.createElement("div");
      root.className = "sf";
      root.innerHTML = `<div class="gd-goals"></div>`;
      body.replaceChildren(root);
      const made = { root, ctx };
      root.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-secrets]");
        if (b) void made.ctx.setLabel("secrets", 0, b.dataset.secrets ?? "");
      });
      st = made;
      goalsOf.set(body, st);
    }
    st.ctx = ctx;
    paint(st.root.querySelector(".gd-goals")!, goalsHtml(ctx));
  },
};
