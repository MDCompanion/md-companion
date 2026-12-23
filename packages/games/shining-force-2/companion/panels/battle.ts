// The battle panel. While a battle is fought: who moves when along the top, the field with every
// unit on it, and beside it the unit whose turn it is and what matters now (the attack being
// aimed, a unit tapped, or how the battle is won). With no battle on, the battles fought so far.

import type { LiveBattle, LiveUnit } from "../../panels.ts";
import type { Forecast } from "../../forecast.ts";
import { CLASS_NAMES } from "../../romdata.ts";
import { memberPortrait } from "../../portraits.ts";
import { art, drawable, pixels } from "../pixels.ts";
import { conditions, esc, when } from "../ui.ts";
import type { Panel, PanelContext } from "../ui.ts";
import {
  actionBox,
  type Box,
  boxView,
  chances,
  foesLeft,
  groundWords,
  isEnemy,
  living,
  outcome,
  pastBattle,
  span,
  terrainColour,
  turnsUntil,
  unitOn,
} from "./battleview.ts";
import { dragZoom } from "./dragzoom.ts";
import { clampView, SQUARE_PX, type ViewTransform } from "./mapview.ts";
import { dressed, figures, hpBar, paint, plainBar } from "./style.ts";

const STYLE = `
#p-battle .bt-turns { display: flex; gap: calc(var(--u) * 1); flex: none; overflow-x: auto; overscroll-behavior: contain; scrollbar-width: none; }
#p-battle .bt-turns button { flex: none; width: calc(var(--u) * 11.5); min-height: calc(var(--u) * 12.5); padding: calc(var(--u) * 0.5); background: #1553b5; border: 2px solid transparent; display: flex; flex-direction: column; align-items: center; justify-content: space-between; position: relative; }
#p-battle .bt-turns button.foe { background: #a2381a; }
#p-battle .bt-turns button.now { border-color: var(--warn); }
#p-battle .bt-turns button.on { outline: 2px solid #fff; outline-offset: -4px; }
#p-battle .bt-turns .hpb { width: 100%; height: calc(var(--u) * 1.5); }
#p-battle .bt-turns em { position: absolute; left: calc(var(--u) * 0.6); top: calc(var(--u) * 0.3); font-style: normal; color: #fff; text-shadow: 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000; }
#p-battle .bt-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) calc(var(--u) * 58); gap: calc(var(--u) * 1.5); }
#p-battle .bt-field { position: relative; overflow: hidden; background: #05060a; touch-action: none; min-height: calc(var(--u) * 30); }
#p-battle .bt-field canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; display: block; }
#p-battle .bt-side { display: flex; flex-direction: column; gap: calc(var(--u) * 1.5); min-height: 0; }
#p-battle .bt-side > .card { display: flex; flex-direction: column; gap: calc(var(--u) * 1.1); }
#p-battle .bt-what { flex: 1; min-height: 0; overflow: hidden; }
#p-battle .bt-what > * { flex: none; }
#p-battle .bt-all { position: absolute; right: calc(var(--u) * 1.5); bottom: calc(var(--u) * 1.5); }
#p-battle .bt-key { display: inline-block; width: calc(var(--u) * 3); height: calc(var(--u) * 3); vertical-align: middle; margin-right: calc(var(--u) * 1.5); }
#p-battle .bt-hit { display: flex; align-items: center; gap: calc(var(--u) * 2); }
#p-battle .bt-id { display: grid; gap: calc(var(--u) * 0.4); }
#p-battle .bt-arrow { width: 0; height: 0; border: calc(var(--u) * 1.6) solid transparent; border-left: calc(var(--u) * 2.4) solid currentColor; border-right: 0; flex: none; }
#p-battle .narrow .bt-main { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
#p-battle .narrow .bt-side { max-height: calc(var(--u) * 78); }
#p-battle .bt-past { display: grid; gap: calc(var(--u) * 1.5); }
`;

interface State {
  root: HTMLElement;
  turns: HTMLElement;
  field: HTMLElement;
  canvas: HTMLCanvasElement;
  actor: HTMLElement;
  what: HTMLElement;
  all: HTMLButtonElement;
  ctx: PanelContext;
  /** The unit tapped, and whose turn it was then: the choice ends with the turn. */
  picked: number | null;
  pickedIn: number | null;
  /** What is shown while the view follows the battle by itself; a view moved by hand stands until the turn button puts it back. */
  box: Box | null;
  view: ViewTransform;
  byHand: boolean;
  battle: number;
}

const states = new WeakMap<HTMLElement, State>();

const nameOf = (ctx: PanelContext, u: { combatant: number; kind: number }): string =>
  isEnemy(u.combatant) ? ctx.name("enemy", u.kind) : ctx.member(u.combatant);

const sideClass = (u: { combatant: number }) => (isEnemy(u.combatant) ? "foe" : "pal");

/** "Moves next", "Moves in 4", "Has moved". */
function turnWords(b: LiveBattle, c: number): string {
  const n = turnsUntil(b).get(c);
  if (!b.orderKnown) return "";
  return n === undefined ? "Has moved" : n === 0 ? "Moving now" : n === 1 ? "Moves next" : `Moves in ${n}`;
}

/** A unit: picture, name, class and level, hit and magic points; `full` adds the figures that decide a fight. */
export function unitCard(ctx: PanelContext, b: LiveBattle, u: LiveUnit, full: boolean): string {
  const ally = !isEnemy(u.combatant);
  const picture = ally ? art(`p${memberPortrait(u.combatant, u.kind)}`, 17) : art(`s${u.sprite}`, 12);
  const ill = conditions(u.condition);
  const sub = ally ? `${CLASS_NAMES[u.kind] ?? ""} ${u.level}` : u.level ? `Level ${u.level}` : "";
  const [near, far] = u.attackReach;
  const last = ill.length
    ? `<div class="t3 foe cut">${esc(ill.join(", "))}</div>`
    : u.combatant === b.turn
      ? ""
      : `<div class="t3 dim cut">${turnWords(b, u.combatant)}</div>`;
  return `<div class="row">${picture}<div class="grow bt-id"><div class="t5 cut ${ally ? "gold" : "foe"}">${esc(nameOf(ctx, u))}</div><div class="t3 cut">${esc(sub)}</div><div class="t3 cut">HP ${u.hp}/${u.hpMax}</div>${hpBar(u.hp, u.hpMax)}</div></div>${last}${
    full
      ? `${u.mpMax ? `<div class="row t3"><span>MP ${u.mp}/${u.mpMax}</span><span class="grow">${plainBar(u.mp, u.mpMax, "mp")}</span></div>` : ""}${figures(
          [
            ["ATT", `${u.attack}`],
            ["DEF", `${u.defence}`],
            ["AGI", `${u.agility}`],
            ["MOV", `${u.move}`],
            ["RNG", near === far ? `${far}` : `${near}-${far}`],
          ],
        )}`
      : ""
  }`;
}

/** What an attack, spell or item would do: the figures big enough to read at a glance. */
export function forecastCard(ctx: PanelContext, b: LiveBattle, f: Forecast): string {
  const to = b.units.find((u) => u.combatant === f.target);
  const from = b.units.find((u) => u.combatant === f.attacker);
  if (!to || !from) return "";
  const what = !f.what ? "" : f.kind === "spell" ? `${ctx.name("spell", f.what.index)} ${f.what.level}` : ctx.name("item", f.what.index);
  const head = `<div class="row">${art(`s${to.sprite}`, 9)}<span class="t5 cut grow ${sideClass(to)}">${esc(nameOf(ctx, to))}</span></div>`;
  const points = (left: string, cls: string, note: string) =>
    `<div class="bt-hit"><span class="t7">${to.hp}</span><span class="bt-arrow"></span><span class="t7 ${cls}">${left}</span><span class="push t3 ${cls}">${note}</span></div>`;
  if (f.heal !== null)
    return `${head}${points(`${to.hp + f.heal}`, "good", `of ${to.hpMax} HP`)}${hpBar(to.hp + f.heal, to.hpMax)}<div>${esc(what)}</div><div class="t3">${f.heal ? `Heals ${f.heal}` : "Already at full health"}</div>`;
  if (!f.hit)
    return `${head}<div>HP ${to.hp}/${to.hpMax}</div>${hpBar(to.hp, to.hpMax)}<div>${esc(what)}</div><div class="t3 dim">Does no damage</div>`;
  const out = outcome(f.hit, to.hp);
  const left = points(
    out.words,
    out.falls === "sure" ? "good" : out.falls === "maybe" ? "gold" : "",
    out.falls === "maybe" ? "May fall" : out.falls === "sure" ? "" : "HP",
  );
  let back = "";
  if (f.kind === "attack") {
    const ours = f.back && outcome(f.back, from.hp);
    back =
      f.back && ours
        ? `<div class="t3 ${ours.falls === "no" ? "" : "bad"}">Hits back 1/${f.counter}: ${span(f.back)}${ours.falls === "no" ? "" : ", may fall"}</div>`
        : `<div class="t3 good">Cannot hit back</div>`;
  }
  return `${head}${left}${hpBar(to.hp, to.hpMax, out.left)}${what ? `<div class="cut">${esc(what)}</div>` : ""}<div>Hits for <b class="gold">${span(f.hit)}</b></div>${figures(chances(f))}${back}`;
}

/** How the battle is won and lost, and the ground underfoot. */
function goalCard(ctx: PanelContext, b: LiveBattle, me: LiveUnit | null): string {
  const boss = b.leader === null ? null : b.units.find((u) => u.combatant === b.leader);
  const ground = me ? groundWords(b, me.x, me.y) : "";
  return `<div class="t3"><span class="dim">Win: </span><span class="gold">defeat ${boss ? esc(nameOf(ctx, boss)) : "all foes"}</span></div>
<div class="t3"><span class="dim">Lose: </span>${esc(ctx.member(0))} falls</div>${ground ? `<div class="t3">${esc(ground)}</div>` : ""}${
    b.reach
      ? `<div class="t3"><span class="bt-key" style="background:${RISKY}"></span>A foe can strike</div><div class="t3"><span class="bt-key" style="background:${SAFE}"></span>Out of their reach</div>`
      : ""
  }`;
}

function turnsHtml(ctx: PanelContext, b: LiveBattle, picked: number | null): string {
  const order = turnsUntil(b);
  if (!order.size)
    return `<span class="dim" style="padding: calc(var(--u) * 4) 0">${foesLeft(b) ? "The order comes when the round begins." : "The battle is won."}</span>`;
  return [...order]
    .map(([c, n]) => {
      const u = b.units.find((x) => x.combatant === c);
      if (!u) return "";
      const cls = `${isEnemy(c) ? "foe" : ""}${n === 0 ? " now" : ""}${c === picked ? " on" : ""}`;
      return `<button type="button" data-unit="${c}" class="${cls}" aria-label="${esc(nameOf(ctx, u))}">${art(`s${u.sprite}`, 9)}${hpBar(u.hp, u.hpMax)}${n ? `<em class="t3">${n}</em>` : ""}</button>`;
    })
    .join("");
}

const SAFE = "#82c8ff";
const RISKY = "#ff6a50";

function drawField(st: State, b: LiveBattle): void {
  const c = st.canvas;
  const dpr = pixels.dpr;
  const vw = st.field.clientWidth;
  const vh = st.field.clientHeight;
  if (!vw || !vh) return;
  if (c.width !== Math.round(vw * dpr) || c.height !== Math.round(vh * dpr)) {
    c.width = Math.round(vw * dpr);
    c.height = Math.round(vh * dpr);
  }
  const g = c.getContext("2d");
  if (!g) return;
  const { width, height } = b.area;
  const most = (pixels.mm * 11) / SQUARE_PX;
  if (!st.byHand) {
    st.box = actionBox(b, st.box);
    st.view = boxView(st.box, b.area, vw, vh, most);
  } else st.view = clampView(st.view, width * SQUARE_PX, height * SQUARE_PX, vw, vh);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  g.imageSmoothingEnabled = false;
  // Whole device pixels to a square: every square is the same size.
  const s = Math.max(4, Math.round(SQUARE_PX * st.view.z * dpr));
  const ox = Math.round(st.view.tx * dpr);
  const oy = Math.round(st.view.ty * dpr);
  const square = (x: number, y: number, colour: string, inset = 0) => {
    g.fillStyle = colour;
    g.fillRect(ox + x * s + inset, oy + y * s + inset, s - inset * 2, s - inset * 2);
  };
  const ground = pixels.field(b.index, b.area);
  if (ground) g.drawImage(ground, 0, 0, width * SQUARE_PX, height * SQUARE_PX, ox, oy, width * s, height * s);
  else for (let i = 0; i < width * height; i++) square(i % width, Math.floor(i / width), terrainColour(b.terrain[i] ?? -2));
  const line = Math.max(1, Math.round(s / 24));
  // An area: a light tint, and a line where it ends.
  const region = (inside: (i: number) => boolean, tint: string, edge: string) => {
    for (let i = 0; i < width * height; i++) {
      if (!inside(i)) continue;
      const x = i % width;
      const y = Math.floor(i / width);
      square(x, y, tint);
      g.fillStyle = edge;
      const [px, py, t] = [ox + x * s, oy + y * s, line * 2];
      if (y === 0 || !inside(i - width)) g.fillRect(px, py, s, t);
      if (y === height - 1 || !inside(i + width)) g.fillRect(px, py + s - t, s, t);
      if (x === 0 || !inside(i - 1)) g.fillRect(px, py, t, s);
      if (x === width - 1 || !inside(i + 1)) g.fillRect(px + s - t, py, t, s);
    }
  };
  // Where the moving unit can go: red where a foe could then strike it, blue where none can.
  const open = (i: number) => b.reach?.[i] === 1;
  const risky = (i: number) => open(i) && b.danger?.[i] === 1;
  if (b.reach) {
    region((i) => open(i) && !risky(i), "rgba(70, 150, 255, 0.38)", SAFE);
    region(risky, "rgba(255, 60, 30, 0.34)", RISKY);
  }
  const order = turnsUntil(b);
  const frame = (u: { x: number; y: number }, colour: string, thick: number) => {
    g.strokeStyle = colour;
    g.lineWidth = thick;
    g.strokeRect(ox + u.x * s + thick / 2, oy + u.y * s + thick / 2, s - thick, s - thick);
  };
  const family = getComputedStyle(st.root).fontFamily;
  // The unit whose turn it is goes on top: it may be walking through another.
  const last = (u: { combatant: number }) => Number(u.combatant === b.turn);
  for (const u of [...living(b)].sort((p, q) => last(p) - last(q))) {
    const foe = isEnemy(u.combatant);
    const x = ox + u.x * s;
    const y = oy + u.y * s;
    square(u.x, u.y, foe ? "rgba(225, 60, 20, 0.6)" : "rgba(20, 90, 235, 0.6)");
    const p = drawable(`s${u.sprite}`);
    if (p) g.drawImage(p, 0, 0, p.width, p.height, x, y - Math.round(s / 12), s, s);
    const high = Math.max(3, Math.round(s / 9));
    g.fillStyle = "#000";
    g.fillRect(x, y + s - high, s, high);
    const share = u.hpMax ? u.hp / u.hpMax : 0;
    g.fillStyle = share <= 0.25 ? "#ff5a4a" : share <= 0.5 ? "#eecc44" : "#56d364";
    g.fillRect(x + 1, y + s - high + 1, Math.max(1, Math.round((s - 2) * share)), high - 2);
    const n = order.get(u.combatant);
    if (n) {
      // The number in whole steps of the game's letters (10 pixels to an em).
      const size = Math.max(20, Math.round(s / 20) * 10);
      g.font = `${size}px ${family}`;
      g.textBaseline = "top";
      g.lineWidth = Math.max(2, size / 5);
      g.lineJoin = "round";
      g.strokeStyle = "#000";
      g.strokeText(`${n}`, x + 2, y + 1);
      g.fillStyle = "#fff";
      g.fillText(`${n}`, x + 2, y + 1);
    }
  }
  const at = (c: number | null) => (c === null ? undefined : living(b).find((u) => u.combatant === c));
  const me = at(b.turn);
  if (me) frame(me, "#ffd84a", line * 2);
  const picked = at(st.picked);
  if (picked) frame(picked, "#ffffff", line * 2);
  if (b.cursor && b.acting.startsWith("target")) frame({ x: b.cursor.x, y: b.cursor.y }, "#ffffff", line * 3);
}

function build(body: HTMLElement, ctx: PanelContext): State {
  const root = document.createElement("div");
  root.className = "sf";
  root.innerHTML = `<div class="bt-turns" aria-label="Who moves next"></div><div class="bt-main"><div class="bt-field" role="img" aria-label="The battlefield"><canvas></canvas><button type="button" class="fr bt-all" hidden>Follow</button></div><div class="bt-side"><div class="card bt-actor"></div><div class="card bt-what"></div></div></div>`;
  body.replaceChildren(root);
  const q = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const st: State = {
    root,
    turns: q(".bt-turns"),
    field: q(".bt-field"),
    canvas: q("canvas"),
    actor: q(".bt-actor"),
    what: q(".bt-what"),
    all: q(".bt-all"),
    ctx,
    picked: null,
    pickedIn: null,
    box: null,
    view: { z: 1, tx: 0, ty: 0 },
    byHand: false,
    battle: -1,
  };
  const pick = (c: number | null) => {
    st.picked = st.picked === c ? null : c;
    st.pickedIn = st.ctx.live.battle?.turn ?? null;
    update(st);
  };
  st.turns.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-unit]");
    if (b) pick(Number(b.dataset.unit));
  });
  st.all.addEventListener("click", () => {
    st.byHand = false;
    st.box = null;
    update(st);
  });
  dragZoom(st.field, {
    view: () => st.view,
    range: () => [0.3, (pixels.mm * 16) / SQUARE_PX],
    moved: (view) => {
      st.byHand = true;
      st.view = view;
      update(st);
    },
    tap: (x, y) => {
      const b = st.ctx.live.battle;
      if (!b) return;
      const s = SQUARE_PX * st.view.z;
      pick(unitOn(b, Math.floor((x - st.view.tx) / s), Math.floor((y - st.view.ty) / s))?.combatant ?? null);
    },
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => update(st)).observe(st.field);
  return st;
}

function update(st: State): void {
  const { ctx } = st;
  const b = ctx.live.battle;
  if (!b) return;
  if (b.index !== st.battle) {
    st.battle = b.index;
    st.byHand = false;
    st.box = null;
    st.picked = null;
  }
  if (st.picked !== null && (st.pickedIn !== b.turn || !living(b).some((u) => u.combatant === st.picked))) st.picked = null;
  const size = { w: st.root.clientWidth, h: st.root.clientHeight };
  st.root.classList.toggle("narrow", size.w > 0 && (size.w < pixels.mm * 115 || size.w < size.h));
  const me = b.turn === null ? null : (b.units.find((u) => u.combatant === b.turn) ?? null);
  const picked = st.picked === null ? null : (b.units.find((u) => u.combatant === st.picked) ?? null);
  paint(st.turns, turnsHtml(ctx, b, st.picked));
  const wanted = b.forecast ?? (picked ? b.attacks?.[picked.combatant] : undefined);
  const other = picked && picked !== me ? picked : null;
  // The second card gets the room while it holds more than the goal.
  paint(st.actor, me ? unitCard(ctx, b, me, !wanted && !other) : `<div class="dim">Between turns</div>`);
  paint(st.what, wanted ? forecastCard(ctx, b, wanted) : other ? unitCard(ctx, b, other, true) : goalCard(ctx, b, me));
  st.all.hidden = !st.byHand;
  drawField(st, b);
}

function pastHtml(ctx: PanelContext): string {
  const list = [...ctx.view.battles].reverse();
  if (!list.length) return `<p class="note">When a battle begins, the field, the turn order and what each attack would do show here.</p>`;
  return `<div class="t5 gold">Battles fought</div><div class="scroll"><div class="bt-past">${list
    .map((b) => {
      const p = pastBattle(b);
      const ups = b.levelUps.map((l) => `${esc(ctx.member(l.member))} ${l.level}`).join(", ");
      return `<div class="card"><div class="row"><span class="cut grow">${esc(p.name)}</span><span class="${p.won ? "good" : p.result === "Lost" ? "bad" : "dim"}">${p.result}</span></div><div class="row t3 dim"><span class="cut grow">${esc(p.more || "Nothing noted")}</span><span>${esc(when(b.endedAt ?? b.startedAt))}</span></div>${ups ? `<div class="t3 gold cut">Level up: ${ups}</div>` : ""}</div>`;
    })
    .join("")}</div></div>`;
}

export const panel: Panel = {
  id: "battle",
  title: "Battle",
  count: (ctx) => (ctx.live.battle ? String(foesLeft(ctx.live.battle)) : ""),
  render(body, ctx) {
    dressed("p-battle-style", STYLE);
    let st = states.get(body);
    if (!ctx.live.battle) {
      states.delete(body);
      let past = body.querySelector<HTMLElement>(":scope > .sf.past");
      if (!past) {
        past = document.createElement("div");
        past.className = "sf past";
        body.replaceChildren(past);
      }
      paint(past, pastHtml(ctx));
      return;
    }
    if (!st || !body.contains(st.root)) {
      st = build(body, ctx);
      states.set(body, st);
    }
    st.ctx = ctx;
    update(st);
  },
};
