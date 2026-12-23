// Phantasy Star IV's Battle panel for the second screen: the enemies with what the party has found out
// of each (weak points are found, never given), the command under the cursor and what it would do,
// and the party in the game's own order with each one's command. Between battles: the combination
// attacks, who does what in them and what is still missing.

import type { PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { BattleView, FoeView } from "../battle.ts";
import type { PanelViews } from "../panels.ts";
import type { PS4More } from "../screen.ts";
import type { ComboLine } from "../sheets.ts";
import { bar, capital, esc, face, hpClass, icon, memberCard, narrowOf, paint, rootOf, UNKNOWN } from "./look.ts";

const CSS = `
.p4-battle .top { display: flex; align-items: center; gap: calc(var(--u) * 2); flex: none; }
.p4-battle .foes { display: grid; gap: calc(var(--u) * 1); flex: none; }
.p4-battle .foe { padding: calc(var(--u) * 0.7) calc(var(--u) * 1); display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.p4-battle .foe.flat .pair { display: grid; grid-template-columns: max-content 1fr; gap: calc(var(--u) * 1); align-items: center; }
/* The eight elements of one enemy: a picture once landed, "?" before; gold where it is weak. */
.p4-battle .marks { display: flex; gap: calc(var(--u) * 0.45); align-items: center; }
.p4-battle .mark { position: relative; display: flex; align-items: center; justify-content: center; border: 2px solid transparent; background: rgba(0, 0, 0, 0.35); flex: none; }
.p4-battle .mark.q { color: #7788bb; border-color: rgba(119, 136, 187, 0.4); }
.p4-battle .mark.weak { border-color: var(--gold); background: #664400; }
.p4-battle .mark.resist .icon { opacity: 0.35; }
.p4-battle .mark.none .icon { opacity: 0.3; }
.p4-battle .mark.none::after { content: ""; position: absolute; inset: 0; background: linear-gradient(45deg, transparent 43%, var(--red) 43% 57%, transparent 57%); }
.p4-battle .mark.aim { outline: 2px solid #fff; outline-offset: 1px; }
.p4-battle .mark.aim.q { color: #fff; border-color: #fff; }
@keyframes p4-found { 50% { background: var(--gold); transform: scale(1.18); } }
.p4-battle .mark.new { animation: p4-found 0.6s steps(2) 10; z-index: 1; }
.p4-battle .mid { flex: 1; min-height: 0; overflow: hidden; display: flex; gap: calc(var(--u) * 1.8); padding: calc(var(--u) * 1) calc(var(--u) * 1.6); align-items: center; }
.p4-battle .mid > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.p4-battle .mid .fore { display: grid; grid-template-columns: max-content 1fr; gap: calc(var(--u) * 0.8) calc(var(--u) * 2.5); align-items: center; }
.p4-battle .order { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 1) calc(var(--u) * 1.6); align-items: center; }
.p4-battle .order > span { display: inline-flex; align-items: center; gap: calc(var(--u) * 0.6); border: 2px solid transparent; padding: 1px; }
.p4-battle .order .done { opacity: 0.45; }
.p4-battle .order .now { border-color: var(--gold); }
.p4-battle .found { border-color: var(--gold); background: #443300; }
.p4-battle .halves { flex-direction: row !important; gap: calc(var(--u) * 2) !important; }
.p4-battle .halves > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.p4-battle .combos { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1); align-content: start; }
.p4-battle .combos > .wide { grid-column: 1 / -1; }
.p4-battle .combo { padding: calc(var(--u) * 0.8) calc(var(--u) * 1.2); display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.p4-battle .unlearnt { opacity: 0.4; }
.p4-battle .nobody { width: calc(48px / var(--dpr, 1)); text-align: center; flex: none; }
.p4-battle .combo.ready { border-color: var(--green); }
/* The column beside the game: one thing a row, what is asked first, and the whole scrolls. */
.p4-battle.narrow { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--dark) transparent; }
.p4-battle.narrow > * { flex-shrink: 0; }
.p4-battle.narrow .top { flex-wrap: wrap; gap: 0 calc(var(--u) * 2); }
.p4-battle.narrow .push { margin-left: 0; white-space: normal; }
.p4-battle.narrow .mid { flex: none; order: 1; }
.p4-battle.narrow .mid > .face { display: none; }
.p4-battle.narrow .party { order: 2; flex-wrap: wrap; }
.p4-battle.narrow .party > .box { flex: 1 0 40%; }
.p4-battle.narrow .foes { order: 3; }
.p4-battle.narrow .marks { flex-wrap: wrap; }
.p4-battle.narrow .halves { flex-direction: column !important; }
.p4-battle.narrow .combos, .p4-battle.narrow .mid .fore { grid-template-columns: 1fr; }
`;

const LEVEL_WORDS = ["no effect", "resists", "normal", "weak", "very weak"];
const LEVEL_CLASS = ["none", "resist", "even", "weak", "weak"];
const LEVEL_COLOUR = ["red", "cyan", "", "gold", "gold"];

/**
 * When each fact was first seen in the battle on show, so that a new one shines for a moment: the
 * reward for finding it. Returns the newest find that is not just the usual damage. What was known before the battle came up is not new.
 */
const firstSeen = new Map<string, number>();
let inBattle = false;
const NEW_MS = 6000;
function watchFacts(b: BattleView | null): { foe: FoeView; element: string; level: number } | null {
  const now = Date.now();
  if (!b) {
    inBattle = false;
    return null;
  }
  let found: { foe: FoeView; element: string; level: number } | null = null;
  for (const foe of b.foes)
    for (const e of foe.elements) {
      if (e.level === null) continue;
      const key = `${foe.name}:${e.element}`;
      if (!firstSeen.has(key)) firstSeen.set(key, inBattle ? now : 0);
      // Usual damage only lights its mark; the banner is for what is worth knowing.
      if (e.level !== 2 && now - firstSeen.get(key)! < NEW_MS && (!found || e.level > found.level))
        found = { foe, element: e.element, level: e.level };
    }
  inBattle = true;
  return found;
}

/** One enemy's eight marks, at `k` device pixels a picture pixel; the elements of the command under the cursor are outlined. */
function marks(foe: FoeView, aim: readonly string[], k: number): string {
  const side = `width:calc(${11 * k + 6}px / var(--dpr, 1));height:calc(${11 * k + 6}px / var(--dpr, 1));box-sizing:border-box`;
  return `<span class="marks">${foe.elements
    .map((e) => {
      const fresh = e.level !== null && Date.now() - (firstSeen.get(`${foe.name}:${e.element}`) ?? 0) < NEW_MS;
      const cls = `mark ${e.level === null ? "q" : LEVEL_CLASS[e.level]}${aim.includes(e.element) ? " aim" : ""}${fresh ? " new" : ""}`;
      return `<span class="${cls}" style="${side}">${e.level === null ? "?" : icon(e.element, k)}</span>`;
    })
    .join("")}</span>`;
}

const kindsOf = (b: BattleView): FoeView[] => b.foes.filter((f, i, all) => all.findIndex((x) => x.name === f.name) === i);
const weakWords = (foe: FoeView): string[] =>
  foe.elements
    .filter((e) => e.level !== null && e.level > 2)
    .sort((x, y) => y.level! - x.level!)
    .map((e) => capital(e.element));

function foeCard(foe: FoeView, shape: "boss" | "column" | "flat", aim: readonly string[]): string {
  const weak = weakWords(foe);
  const turn = foe.turn ? `<span class="turn">${foe.turn}</span>` : "";
  const name = `<span class="line">${turn}<span class="cut red ${shape === "boss" ? "t5" : ""}">${esc(foe.name)}</span></span>`;
  const loss = foe.hit && !foe.hit.immune ? Math.min(foe.hp, foe.hit.middle) : 0;
  const hp = bar(
    foe.hp,
    foe.hpMax,
    hpClass(foe.hp, foe.hpMax),
    shape === "flat" && foe.turn && foe.hpMax > 99 ? `${foe.hp}` : `${foe.hp}/${foe.hpMax}`,
    loss,
  );
  // Its state in words, as much as the card's width holds (the gold marks show every weak point).
  const room = shape === "flat" ? 9 : shape === "boss" ? 24 : 14;
  const words = foe.conditions.length ? foe.conditions : weak;
  let say = words[0] ?? "";
  for (const w of words.slice(1)) if (say.length + w.length + 2 <= room) say += `, ${w}`;
  if (!foe.conditions.length && say && say.length + 6 <= room) say = `Weak: ${say}`;
  const found = say ? `<span class="cut ${foe.conditions.length ? "cyan" : "gold"}">${esc(say)}</span>` : "";
  const cls = `box foe ${shape}${foe.aimed ? " on" : ""}`;
  if (shape === "column") return `<div class="${cls}">${name}${hp}${marks(foe, aim, 3)}${found}</div>`;
  return `<div class="${cls}"><span class="pair">${name}${hp}</span><span class="line">${marks(foe, aim, shape === "boss" ? 5 : 3)}${found}</span></div>`;
}

/** The enemies a forecast has a row for: the one under the cursor, or one of each kind. */
const reached = (b: BattleView): FoeView[] => {
  const aimed = b.foes.find((f) => f.aimed);
  return (aimed ? [aimed] : kindsOf(b)).filter((f) => f.hit || f.untried);
};
/** What the command under the cursor does to each kind of enemy it can reach: the damage once known, else a question. */
function forecasts(b: BattleView): string {
  const rows = reached(b);
  const strikes = b.choice?.strikes ?? [];
  const lines = rows.map((f) => {
    const level = strikes.length === 1 ? (f.elements.find((e) => e.element === strikes[0])?.level ?? null) : null;
    const word = level !== null && level !== 2 ? `<span class="${LEVEL_COLOUR[level]}">${capital(LEVEL_WORDS[level]!)}!</span>` : "";
    // One blow ends every one of its kind here that the command reaches.
    const ends = f.hit && b.foes.every((x) => x.name !== f.name || (f.aimed && x !== f) || x.hp <= f.hit!.low);
    const what = f.hit
      ? f.hit.immune
        ? `<span class="red">No effect</span>`
        : `<span class="line"><span class="t5 nowrap">${f.hit.low}-${f.hit.high}</span>${ends ? `<span class="green">Beats it</span>` : word || "<span>damage</span>"}</span>`
      : `<span class="dim">? Not tried yet</span>`;
    return `<span class="red nowrap">${esc(f.name)}</span>${what}`;
  });
  return lines.length ? `<span class="fore">${lines.join("")}</span>` : "";
}

function foundBanner(f: { foe: FoeView; element: string; level: number }): string {
  const name = `<span class="red">${esc(f.foe.name)}</span>`;
  const el = esc(capital(f.element));
  const text =
    f.level > 2
      ? `${name} is ${LEVEL_WORDS[f.level]} to ${el}!`
      : f.level === 1
        ? `${name} resists ${el}`
        : `${el} does nothing to ${name}`;
  return `<div class="box mid found">${icon(f.element, f.level > 2 ? 12 : 8)}<div><span class="t5 gold">Discovered</span><span class="${f.level > 2 ? "t5" : ""}">${text}</span></div></div>`;
}

/** A part nobody can do yet: who learns it, and at what level, when one of the party does. */
function missing(more: PS4More, p: ComboLine["parts"][number]): string {
  const [name, level] = p.later?.split(" at level ") ?? [];
  const who = more.party.find((m) => m.name === name);
  return `<span class="line dim">${who ? `<span class="unlearnt">${face(more, who.id, 1)}</span>` : `<span class="nobody">?</span>`}<span>${esc(p.with)}${who ? `, level ${level}` : ""}</span></span>`;
}
const parts = (more: PS4More, c: ComboLine): string =>
  c.parts
    .map((p) => (p.id >= 0 ? `<span class="line">${face(more, p.id, 1)}<span>${esc(p.with)}</span></span>` : missing(more, p)))
    .join("");

/** The middle: what was just found out; else the command under the cursor; else the round's order; else what is ready and known. */
function middle(more: PS4More, b: BattleView, found: ReturnType<typeof watchFacts>): string {
  const c = b.choice;
  if (found && !c) return foundBanner(found);
  if (c) {
    const who = b.party.find((m) => m.asked);
    const strikes = (c.strikes ?? []).map((e) => icon(e, 4)).join("");
    return `<div class="box mid">${who ? face(more, who.id, 3) : ""}<div>
    <span class="line">${strikes}<span class="t6 gold cut">${esc(c.title)}</span>${c.cost ? `<span class="t5 nowrap ${c.enough ? "cyan" : "red"}">${esc(c.cost)}</span>` : ""}</span>
    ${c.text && reached(b).length < 3 ? `<span>${esc(c.text)}</span>` : ""}${forecasts(b)}</div></div>`;
  }
  if (b.fighting) {
    const all = [
      ...b.party.filter((m) => m.turn).map((m) => ({ turn: m.turn!, html: `${face(more, m.id, 1)}${esc(m.name)}` })),
      ...b.foes.filter((f) => f.turn).map((f) => ({ turn: f.turn!, html: `<span class="red">${esc(f.name)}</span>` })),
    ].sort((x, y) => x.turn - y.turn);
    const a = b.acting;
    const turn = a ? (a.turn ?? 0) : 0;
    const now = a
      ? a.foe
        ? `<span class="t6"><span class="red">${esc(a.name)}</span> acts</span>`
        : `<span class="t6"><span class="gold">${esc(a.name)}</span>${a.command ? `: ${esc(a.command)}` : ""}</span>`
      : `<span class="t5 gold">The round begins</span>`;
    return `<div class="box mid">${a && !a.foe && a.id !== undefined ? face(more, a.id, 3) : ""}<div>${now}
    <span class="order">${all.map((x) => `<span class="${x.turn < turn ? "done" : x.turn === turn ? "now" : ""}"><span class="turn">${x.turn}</span>${x.html}</span>`).join("")}</span></div></div>`;
  }
  const ready = b.combos.filter((x) => x.ready);
  const next = b.combos.find((x) => !x.ready);
  const shown = ready.length ? ready : next ? [next] : [];
  const known = kindsOf(b).map((f) => {
    const seen = f.elements.filter((e) => e.level !== null);
    const weak = weakWords(f);
    const say = weak.length
      ? `<span class="gold">${esc(weak.join(", "))}</span>`
      : `<span class="dim">${seen.length ? "none yet" : "?"}</span>`;
    return `<span><span class="red">${esc(f.name)}</span>: ${say}</span>`;
  });
  const weaknesses = `<div><span class="t5 gold">Weak points</span>${known.join("")}${
    b.foes.every((f) => f.elements.every((e) => e.level === null))
      ? `<span class="dim">Land each kind of attack to learn what it does.</span>`
      : ""
  }</div>`;
  if (!shown.length) return `<div class="box mid">${weaknesses}</div>`;
  return `<div class="box mid"><div class="halves">${weaknesses}
  <div><span class="t5 ${ready.length ? "green" : "gold"}">${ready.length ? "Combinations" : "Next combination"}</span>${shown
    .slice(0, 3)
    .map(
      (x) =>
        `<span class="line"><span class="nowrap">${esc(x.name)}</span>${shown.length > 1 ? x.parts.map((p) => face(more, p.id, 1)).join("") : ""}</span>`,
    )
    .join(
      "",
    )}${shown.length === 1 ? parts(more, shown[0]!) : shown.length > 3 ? `<span class="dim">and ${shown.length - 3} more</span>` : ""}</div></div></div>`;
}

function battleHtml(more: PS4More, b: BattleView, size: PanelSize, found: ReturnType<typeof watchFacts>): string {
  const narrow = narrowOf(size);
  const n = b.foes.length;
  const shape = narrow ? "column" : n === 1 ? "boss" : n === 4 ? "flat" : "column";
  const columns = narrow || n < 2 ? 1 : n === 4 ? 2 : n;
  const first =
    b.first === "party" ? `<span class="green">First strike!</span>` : b.first === "foes" ? `<span class="red">Ambush!</span>` : "";
  const reward =
    b.reward.exp < 0
      ? ""
      : `<span class="push nowrap"><span class="gold">${b.reward.exp}</span> exp each, <span class="gold">${b.reward.meseta}</span> meseta</span>`;
  const aim = b.choice?.strikes ?? [];
  const under = (m: BattleView["party"][number]) =>
    m.down
      ? `<span class="red">Down</span>`
      : m.command
        ? `<span class="gold">${esc(m.command)}</span>`
        : m.conditions.length
          ? `<span class="red">${esc(m.conditions[0]!)}</span>`
          : "";
  return `<div class="top">${first}${reward}</div>
  <div class="foes" style="grid-template-columns:repeat(${columns},minmax(0,1fr))">${b.foes.map((f) => foeCard(f, shape, aim)).join("")}</div>
  ${middle(more, b, found)}
  <div class="party">${b.party
    .map(
      (m) =>
        `<div class="box${m.asked ? " on" : ""}${m.down ? " down" : ""}">${m.turn ? `<span class="turn">${m.turn}</span>` : ""}${memberCard(more, m, b.party.length, narrow, under(m))}</div>`,
    )
    .join("")}</div>`;
}

/** "Fire damage, all enemies" as the fire's picture and "Fire, all enemies". */
function effect(text: string): string {
  const [word] = text.split(" damage,");
  const picture = icon(word === "Efess" ? word : word!.toLowerCase(), 3);
  return `<span class="line dim">${picture}<span>${esc(text.replace(" damage,", ","))}</span></span>`;
}

/** Between battles: the combinations, those that can be done now first, then the nearest. */
function combosHtml(more: PS4More): string {
  const ready = more.combos.filter((c) => c.ready).length;
  const card = (c: ComboLine) =>
    `<div class="box combo${c.ready ? " ready" : ""}"><span class="cut t5 ${c.ready ? "green" : ""}">${esc(c.name)}</span>${effect(c.text)}${parts(more, c)}</div>`;
  return `<div class="scroll"><div class="combos"><span class="wide">${
    ready ? `<span class="green">${ready} ready.</span> ` : ""
  }Give these commands in one round and they join into one attack.</span>${more.combos.map(card).join("")}</div></div>`;
}

export const ps4BattlePanel: PagePanel<PanelViews> = {
  id: "battle",
  title: "Battle",
  tabLabel: (views) => (views.more && !views.more.battle ? "Combos" : null),
  draw(host, views, size) {
    const root = rootOf(host, "p4-battle", size, CSS);
    const more = views.more;
    if (!more) return paint(root, UNKNOWN);
    const found = watchFacts(more.battle);
    paint(root, more.battle ? battleHtml(more, more.battle, size, found) : combosHtml(more));
  },
};
