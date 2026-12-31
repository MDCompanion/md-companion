// Buck Rogers: Countdown to Doomsday's panels: Map (a sheet of graph paper that fills in as the team
// walks, or the whole floor where that was asked for), Journal, Team, Gear (the team before and after
// a purchase or a swap), Fight (on foot and between ships), Skills and Goals. Browser only; what they
// show is worked out in companion.ts, advice.ts and goals.ts.

import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import {
  CrawlCanvas,
  aheadOf,
  aheadWords,
  crawlKey,
  drawCrawl,
  headingKept,
  keepHeading,
  turnFor,
  turnSheet,
  turnSquare,
  wayBack,
  wayWords,
} from "../../shared/crawlmap.ts";
import type { CrawlLook, CrawlSheet, Heading } from "../../shared/crawlmap.ts";
import { comparePanel } from "../../shared/comparetable.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { redrawWithStyle } from "../../shared/panelstyle.ts";
import { snapToParty } from "../../shared/snaptoparty.ts";
import type { FightView, ShipView, SkillsView } from "../advice.ts";
import { BuckCompanion } from "../companion.ts";
import type { BuckViews, MapView, MemberView } from "../companion.ts";
import { CAREERS, RACES } from "../facts.ts";
import type { GoalView } from "../goals.ts";
import { DISPLAY_SETTINGS } from "../guide.ts";
import { look } from "./panelstyle.ts";
import type { ShownNote } from "../guide.ts";

/** The sheet is always the game's whole 16 by 16, so the map never moves or changes size as it fills in. */
const SHEET = 16;
const GAME = "buck-rogers";
/**
 * The sheet's colours. What the team has not walked is the paper, far darker than a walked square,
 * so that nobody takes one for the other.
 */
export const COLOURS: CrawlLook = {
  paper: "#070a0e",
  line: "#1a2632",
  walked: "#3f6177",
  seen: "#22323f",
  layout: "#18232d",
  wall: "#eef3f7",
  faintWall: "#8395a3",
  door: "#f0b04c",
  hidden: "#c79bf0",
  stairs: "#7fd6a2",
  pin: "#fc886a",
  party: "#ffdf5e",
  letter: "#ffffff",
  way: "#ffdf5e",
};

/** The notes that get a letter on the map: those whose square it shows. Letters, as a printed guide may number its places in another order. */
export function lettered(map: MapView, notes: readonly ShownNote[]): Map<number, string> {
  const shown = new Set(map.squares.map((s) => s.y * SHEET + s.x));
  const out = new Map<number, string>();
  notes.forEach((n, i) => {
    if (n.name && shown.has(n.y * SHEET + n.x)) out.set(i, String.fromCharCode(65 + out.size));
  });
  return out;
}

/**
 * The floor as the shared first-person map takes it. The ways on that the team took stand where
 * another game has its stairs: they are where this floor can be left.
 */
export function crawlOf(map: MapView, notes: readonly ShownNote[]): CrawlSheet {
  return {
    w: SHEET,
    h: SHEET,
    squares: map.squares.map((q) => ({ x: q.x, y: q.y, how: q.walked ? "walked" : "layout", sides: q.w })),
    party: map.party,
    stairs: map.squares.filter((q) => q.to).map((q) => [q.x, q.y]),
    pins: [],
    letters: [...lettered(map, notes)].map(([i, text]) => ({ x: notes[i].x, y: notes[i].y, text })),
  };
}

/**
 * Where the way back leads: the nearest square the team went on from before, named by the place it
 * led to; with none on record, the square the team first stood on here.
 */
export function wayOf(map: MapView, crawl: CrawlSheet): { way: ReturnType<typeof wayBack>; end: string } {
  if (crawl.stairs.length) {
    const way = wayBack(crawl);
    const last = way?.path.at(-1);
    const to = last && map.squares.find((q) => q.x === last[0] && q.y === last[1])?.to;
    return { way, end: to ? `the way to ${to}` : "the way on" };
  }
  const first = map.squares.find((q) => q.walked);
  return { way: first ? wayBack(crawl, [[first.x, first.y]]) : null, end: "where you came in" };
}

/** The lines beside the sheet: what stands ahead, and the way back. */
export function crawlLines(map: MapView, crawl: CrawlSheet): string[] {
  if (!crawl.party) return [];
  const out = [`Ahead: ${aheadWords(aheadOf(crawl))}.`];
  const { way, end } = wayOf(map, crawl);
  if (way?.steps) out.push(`Way back: ${wayWords(way, end)}`);
  return out;
}

const STYLE = `
  .buck { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: calc(var(--mm) * 6.6); color: #dfe7ee; }
  /* The column beside the sheet is narrow: smaller letters there. */
  .buck.map { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); }
  .buck > * { flex: none; }
  .buck.map.wide { flex-direction: row; gap: calc(var(--mm) * 2.4); overflow: hidden; }
  .buck.map.wide .side { flex: 1 1 0; min-width: 0; height: 100%; overflow: auto; }
  .buck canvas { display: block; }
  .buck h3 { margin: 0; font-size: calc(var(--mm) * 6.2); line-height: calc(var(--mm) * 7.4); font-weight: 650; color: #ffdf5e; }
  .buck.map h3 { font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6.2); }
  .buck .sub { color: #a6b5c2; }
  .buck .side { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); }
  .buck .side > * { flex: none; }
  .buck .floors { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.5); }
  .buck button { min-width: calc(var(--mm) * 12); min-height: calc(var(--mm) * 12); border: 2px solid #3a4d5e; border-radius: calc(var(--mm) * 1.5); background: #1d2b38; color: #dfe7ee; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .buck button[disabled] { opacity: 0.45; cursor: default; }
  .buck ol, .buck ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); }
  .buck li b { color: #fff; }
  .buck section { padding-bottom: calc(var(--mm) * 1.5); border-bottom: 1px solid #2c3b49; }
  .buck .row { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); align-items: baseline; }
  .buck .bar { display: block; height: calc(var(--mm) * 1.6); background: #2c3b49; margin: calc(var(--mm) * 0.8) 0; }
  .buck .bar i { display: block; height: 100%; background: #67c19f; }
  .buck .hurt .bar i { background: #e0a13d; }
  .buck .bad .bar i { background: #e06a5a; }
  .buck .bad .state { color: #ff9a8a; }
  .buck .fig { font-size: calc(var(--mm) * 6.2); line-height: calc(var(--mm) * 7); text-align: right; white-space: nowrap; }
  .buck .grid { display: grid; column-gap: calc(var(--mm) * 2.4); row-gap: calc(var(--mm) * 0.8); align-items: baseline; }
  .buck .tight { row-gap: 0; }
  .buck .grid .top { text-align: right; }
  .buck .no { opacity: 0.55; }
  .buck .on { color: #fff; }
  .buck .picks { display: flex; gap: calc(var(--mm) * 1.5); margin: calc(var(--mm) * 1.2) 0; }
  .buck .good { color: #8be9a0; }
  .buck .warn { color: #ff9a8a; }
`;

/** What a Map panel keeps while it is drawn again: its canvas with the closer look, the Track box, and how the sheet is turned. */
interface Kept {
  canvas: CrawlCanvas;
  track: ReturnType<typeof snapToParty>;
  heading: Heading;
  draw(): void;
}
const kept = new WeakMap<HTMLElement, Kept>();

function box(root: HTMLElement, kind: string): HTMLElement {
  const old = root.querySelector<HTMLElement>(`.buck.${kind}`);
  if (old) return old;
  const made = el("div", `buck ${kind}`);
  root.replaceChildren(made);
  return made;
}

/** The floor before or after the one on show, by `step`, or null at the end of the list. */
export function floorBeside(views: Pick<BuckViews, "plans" | "map">, step: 1 | -1): string | null {
  const at = views.plans.findIndex((p) => p.key === views.map?.key);
  return at < 0 ? (views.plans.at(-1)?.key ?? null) : (views.plans[at + step]?.key ?? null);
}

/** What the player must know of the record itself. */
function notices(views: Pick<BuckViews, "partial" | "unread">): string[] {
  const out: string[] = [];
  if (views.unread)
    out.push(
      "Your record could not be read whole. It may be damaged or from another app version. It is left as it is. A new record is kept beside it. Earlier visits may be missing.",
    );
  if (views.partial) out.push("The record may be incomplete. Some places and events may be missing.");
  return out;
}

const NOTE_EMPTY = {
  off: "",
  seen: "No notes for the places reached here.",
  hints: "No hints for this floor.",
  full: "No notes for this floor.",
};

function mapSide(views: BuckViews, my: Kept, tools?: PanelTools): HTMLElement[] {
  const { map, notes } = views;
  const out: HTMLElement[] = [];
  out.push(el("h3", "", map?.title ?? views.elsewhere ?? "Map"));
  // Where the team stands is the arrow on the sheet; only its absence needs words.
  if (map && !map.party && !views.here && !views.elsewhere) out.push(el("div", "sub", "Your team's place on it shows from its next step."));
  else if (map && !map.party) out.push(el("div", "sub", "Your team is not here now."));
  else if (!map)
    out.push(el("div", "sub", views.elsewhere ? "There is no floor plan out here." : "The map starts when the team can walk."));
  const crawl = map ? crawlOf(map, notes) : null;
  if (map && crawl) for (const line of crawlLines(map, crawl)) out.push(el("div", "fact", line));
  if (map && map.layer === "full" && !(map.checked && !map.party))
    out.push(el("div", "sub", map.checked ? "Full layout shown." : "No checked layout for this floor."));
  if (map) {
    // Track brings a dragged sheet back to the team; the button turns the sheet.
    const row = el("div", "floors");
    row.append(my.track.el);
    if (map.party) {
      const b = el("button", "", my.heading === "facing" ? "Facing up" : "North up");
      b.type = "button";
      b.dataset.k = "heading";
      b.setAttribute("aria-label", "Turn the map: north up, or the way you face up");
      b.addEventListener("click", () => {
        my.heading = my.heading === "facing" ? "north" : "facing";
        keepHeading(GAME, my.heading);
        my.draw();
      });
      row.append(b);
    }
    out.push(row);
  }
  if (tools && (views.plans.length > 1 || (!map && views.plans.length > 0))) {
    const row = el("div", "floors");
    const button = (text: string, label: string, plan: string | null, use: boolean) => {
      const b = el("button", "", text);
      b.type = "button";
      b.setAttribute("aria-label", label);
      b.disabled = !use;
      b.addEventListener("click", () => tools.act({ plan }));
      row.append(b);
    };
    const before = floorBeside(views, -1);
    const after = floorBeside(views, 1);
    button("‹", "The floor walked before this one", before, before !== null);
    button("›", "The floor walked after this one", after, after !== null);
    button("Here", "Back to the team", null, map?.party === null);
    out.push(row);
  }
  if (map && views.noteLevel !== "off") {
    if (!notes.length) out.push(el("div", "sub", NOTE_EMPTY[views.noteLevel]));
    const list = el("ol");
    const letters = lettered(map, notes);
    notes.forEach((n, i) => {
      const item = el("li");
      const letter = letters.get(i);
      if (n.name) item.append(el("b", "", `${letter ? `${letter}. ` : ""}${n.name}. `), n.text);
      else item.append(el("b", "", "Hint. "), n.text);
      list.append(item);
    });
    if (notes.length) out.push(list);
  }
  const key = map && crawl ? crawlKey(crawl, wayOf(map, crawl).way, "a way to another place") : "";
  if (key) out.push(el("div", "sub", key));
  for (const text of notices(views)) out.push(el("div", "sub", text));
  return out;
}

const mapPanel: PagePanel<BuckViews> = {
  id: "map",
  title: "Map",
  draw(root, views, size, tools) {
    const b = box(root, "map");
    let my = kept.get(b);
    if (!my) {
      const made: Kept = { canvas: new CrawlCanvas(), track: snapToParty(GAME, () => made.draw()), heading: headingKept(GAME), draw() {} };
      kept.set(b, (my = made));
    }
    const mine = my;
    mine.draw = () => mapPanel.draw(root, views, size, tools);
    if (
      drewAlready(
        b,
        [
          views.on,
          views.map,
          views.elsewhere,
          views.plans,
          views.notes,
          views.noteLevel,
          views.partial,
          views.unread,
          !!tools,
          mine.heading,
          mine.track.on(),
        ],
        size,
      )
    )
      return;
    if (!views.on) {
      b.classList.remove("wide");
      b.replaceChildren(el("div", "sub", "Begin or restore a game."), ...notices(views).map((text) => el("div", "sub", text)));
      return;
    }
    const wide = size.width >= size.height * 1.15;
    b.classList.toggle("wide", wide);
    const side = el("div", "side");
    side.append(...mapSide(views, mine, tools));
    if (!views.map) {
      b.replaceChildren(side);
      return;
    }
    const room = wide ? { width: size.width * 0.66, height: size.height } : { width: size.width, height: size.height * 0.62 };
    // The first-person map: a pinch or the wheel looks closer, a drag moves; turned to the facing when that was chosen.
    const crawl = crawlOf(views.map, views.notes);
    const turn = turnFor(crawl, mine.heading);
    const shown = turnSheet(crawl, turn);
    // The dots lead where the words say: turned with the sheet.
    const dots = wayOf(views.map, crawl).way;
    const path = dots && {
      ...dots,
      path: dots.path.map(([x, y]) => Object.values(turnSquare(x, y, crawl.w, crawl.h, turn)) as [number, number]),
    };
    mine.canvas.show(
      { key: views.map.key, w: shown.w, h: shown.h, party: shown.party, turn },
      room,
      (ctx, cell) => drawCrawl(ctx, shown, COLOURS, cell, path),
      null,
      mine.track.on(),
      COLOURS.paper,
    );
    b.replaceChildren(mine.canvas.canvas, side);
  },
};

const journalPanel: PagePanel<BuckViews> = {
  id: "journal",
  title: "Journal",
  draw(root, views, size) {
    const b = box(root, "journal");
    if (drewAlready(b, [views.on, views.journal, views.partial, views.unread], size)) return;
    const parts = views.journal.map((p) => {
      const section = el("section");
      const list = el("ul");
      for (const line of p.lines) list.append(el("li", "", line));
      section.append(el("h3", "", p.title), ...(p.lines.length ? [list] : []));
      return section;
    });
    if (!views.on) parts.push(el("section", "", "Begin or restore a game."));
    else if (!parts.length) parts.push(el("section", "", "No entries yet."));
    // The latest place on top.
    parts.reverse();
    for (const text of notices(views)) parts.push(el("section", "sub", text));
    b.replaceChildren(...parts);
  },
};

const CONDITIONS = { well: "", away: "Away", unconscious: "Unconscious", dying: "Dying", down: "Down", dead: "Dead" };

function member(m: MemberView): HTMLElement {
  const bad = m.condition !== "well" || m.hits === 0;
  const row = el("section", bad ? "bad" : m.hits * 2 <= m.mostHits ? "hurt" : "");
  const head = el("div", "row");
  head.append(el("h3", "", m.name), el("span", "state", CONDITIONS[m.condition] || `Hits ${m.hits} of ${m.mostHits}`));
  const bar = el("span", "bar");
  const fill = el("i");
  fill.style.width = `${m.mostHits ? Math.min(100, (100 * m.hits) / m.mostHits) : 0}%`;
  bar.append(fill);
  const kind = [RACES[m.race], CAREERS[m.career]?.toLowerCase()].filter(Boolean).join(" ");
  const gear = [m.weapon, m.wears].filter(Boolean).join(", ");
  row.append(head, bar, el("div", "", `${kind} · Level ${m.level} · Armour class ${m.armour}`));
  row.append(el("div", "", `${m.experience.toLocaleString("en-GB")} experience${gear ? ` · ${gear}` : ""}`));
  return row;
}

const teamPanel: PagePanel<BuckViews> = {
  id: "team",
  title: "Team",
  draw(root, views, size) {
    const b = box(root, "team");
    if (drewAlready(b, [views.on, views.team, views.credits], size)) return;
    if (!views.on || !views.team.length) b.replaceChildren(el("div", "sub", "Begin or restore a game."));
    else b.replaceChildren(el("div", "", `${views.credits.toLocaleString("en-GB")} credits`), ...views.team.map(member));
  },
};

// ---- what a choice does

const compare = comparePanel({ id: "gear", title: "Gear", tab: () => "Gear" });
const gearPanel: PagePanel<BuckViews> = {
  id: "gear",
  title: "Gear",
  draw(root, views, size, tools) {
    if (views.on && views.gear) compare.draw(root, { compare: views.gear }, size, tools);
    else box(root, "gear").replaceChildren(el("div", "", "Begin or restore a game."));
  },
};

/** A grid with a wide first column and `n` columns of figures. */
function grid(n: number): HTMLElement {
  const g = el("div", "grid");
  g.style.gridTemplateColumns = `1fr ${Array.from({ length: n }, () => "auto").join(" ")}`;
  return g;
}

function foot(f: FightView): HTMLElement[] {
  const head = el("section");
  const top = el("div", "row");
  top.append(el("h3", "", f.who), el("span", "", f.left === 1 ? "1 foe left" : `${f.left} foes left`));
  head.append(top, el("div", "", f.state));
  return [
    head,
    ...f.foes.map((foe) => {
      const section = el("section");
      const row = el("div", "row");
      const name = foe.count > 1 ? `${foe.count} ${foe.name}` : foe.name;
      row.append(el("h3", "", foe.aimed ? `Target: ${name}` : name), el("span", "fig", `AC ${foe.armour}`));
      section.append(
        row,
        el("div", "", `Hits left ${foe.hits}, ${foe.away === 1 ? "beside you" : `${foe.away} squares away`}`),
        el("div", "", `${foe.weapon || "Bare hands"}: ${foe.back}`),
      );
      const g = grid(2);
      g.append(el("span", "", "Your turn with"), el("span", "top", "Chance"), el("span", "top", "Harm"));
      for (const a of foe.arms) {
        const no = a.hit === "Too far" || a.hit === "No use" ? " no" : "";
        g.append(el("span", `on${no}`, a.name), el("span", `fig${no}`, a.hit), el("span", `fig${no}`, a.harm || "-"));
        if (a.blast) {
          const line = el("span", "", a.blast);
          line.style.gridColumn = "1 / -1";
          g.append(line);
        }
      }
      section.append(g);
      return section;
    }),
  ];
}

function space(s: ShipView): HTMLElement[] {
  const parts = el("section");
  parts.append(el("h3", "", `${s.foe}, ${s.range}`));
  const g = grid(2);
  g.append(el("span", "", ""), el("span", "top", "You"), el("span", "top", s.foe));
  for (const p of s.parts) g.append(el("span", "", p.name), el("span", "fig", p.own), el("span", "fig", p.foe));
  parts.append(g);

  const yours = el("section");
  yours.append(el("h3", "", "Your guns"));
  const guns = grid(s.guns.length);
  guns.append(el("span", "", ""), ...s.guns.map((x) => el("span", x.near ? "top on" : "top no", x.name)));
  const line = (label: string, cells: string[], kind = "top") =>
    guns.append(el("span", "", label), ...cells.map((c, i) => el("span", s.guns[i].near ? kind : `${kind} no`, c)));
  line(
    "Ready",
    s.guns.map((x) => x.ready),
  );
  line(
    "Harm",
    s.guns.map((x) => x.harm),
  );
  line(
    "Reach",
    s.guns.map((x) => String(x.reach)),
  );
  for (const m of s.crew) line(m.name, m.hits, "fig");
  yours.append(guns, el("div", "", s.aims));

  const theirs = el("section");
  theirs.append(el("h3", "", "Its guns"));
  const t = grid(3);
  t.append(el("span", "", ""), el("span", "top", "Work"), el("span", "top", "Harm"), el("span", "top", "Chance"));
  for (const x of s.theirs) {
    const no = x.near ? "" : " no";
    t.append(el("span", no.trim(), x.name), el("span", `top${no}`, x.of), el("span", `fig${no}`, x.harm), el("span", `fig${no}`, x.hit));
  }
  theirs.append(t, el("div", "", s.board));
  return [parts, yours, theirs];
}

const fightPanel: PagePanel<BuckViews> = {
  id: "fight",
  title: "Fight",
  draw(root, views, size) {
    const b = box(root, "fight");
    if (drewAlready(b, [views.on, views.fight, views.ship], size)) return;
    const { fight, ship } = views;
    if (!views.on) b.replaceChildren(el("div", "", "Begin or restore a game."));
    else if (ship) b.replaceChildren(...space(ship));
    else if (fight) b.replaceChildren(...foot(fight));
    else
      b.replaceChildren(
        el("div", "", "During a fight, compare the active member's weapons against each foe's remaining health."),
        el("div", "", "Between ships it shows both ships part by part, and every gun."),
      );
  },
};

function handing(h: NonNullable<SkillsView["hand"]>): HTMLElement[] {
  // Eleven lines have to stand on one page, so these figures are no bigger than the names.
  const g = grid(3);
  g.classList.add("tight");
  g.append(el("span", "", ""), el("span", "top", "Points"), el("span", "top", "Now"), el("span", "top", "Next"));
  for (const r of h.rows) {
    const on = r.on ? " on" : "";
    const none = r.points ? "" : " no";
    g.append(
      el("span", on.trim(), r.on ? `> ${r.name}` : r.name),
      el("span", `top${on}`, r.given ? `${r.points} (+${r.given})` : String(r.points)),
      el("span", `top${none}`, r.now),
      el("span", "top good", r.next || "-"),
    );
  }
  const head = el("div", "row");
  head.append(el("h3", "", h.name), el("span", "", h.left === 1 ? "1 point to give" : `${h.left} points to give`));
  return [head, ...(h.use ? [el("div", "", h.use)] : []), g];
}

const skillsPanel: PagePanel<BuckViews> = {
  id: "skills",
  title: "Skills",
  draw(root, views, size) {
    const b = box(root, "skills");
    if (drewAlready(b, [views.on, views.skills], size)) return;
    const s = views.skills;
    if (!s) {
      b.replaceChildren(el("div", "", "Begin or restore a game."));
      return;
    }
    if (s.hand) {
      b.replaceChildren(...handing(s.hand));
      return;
    }
    const out: HTMLElement[] = [];
    for (const m of s.members) {
      const section = el("section");
      const row = el("div", "row");
      row.append(el("h3", "", m.name), el("span", m.ready ? "good" : "", m.next));
      section.append(row, el("div", "", m.what));
      if (m.gains) section.append(el("div", "", m.gains));
      if (m.warning) section.append(el("div", "warn", m.warning));
      out.push(section);
    }
    if (s.best.length) {
      const section = el("section");
      const g = grid(2);
      for (const x of s.best) {
        const no = x.who ? "" : "no";
        g.append(
          el("span", no, x.skill),
          el("span", `top ${no}`.trim(), x.who || "Nobody"),
          el("span", `fig ${no}`.trim(), x.who ? `${x.chance}%` : "-"),
        );
      }
      section.append(el("h3", "", "Best at each skill"), el("div", "", "The story asks the team's best, so one good member is enough."), g);
      out.push(section);
    }
    if (s.make.length) out.push(el("div", "", "Making a team:"));
    for (const m of s.make) {
      const section = el("section");
      section.append(el("h3", "", m.title), el("div", "", m.text));
      out.push(section);
    }
    b.replaceChildren(...out);
  },
};

/** The two things Goals tells only when asked; the choice is kept on the device. */
const ASKED = { way: "sfp.buck-rogers.goals.way", missed: "sfp.buck-rogers.goals.missed" };
type Asked = keyof typeof ASKED;
const asked: Partial<Record<Asked, boolean>> = {};
function told(what: Asked): boolean {
  if (asked[what] === undefined) {
    try {
      asked[what] = localStorage.getItem(ASKED[what]) === "on";
    } catch {
      asked[what] = false;
    }
  }
  return asked[what] === true;
}
function tell(what: Asked, on: boolean): void {
  asked[what] = on;
  try {
    localStorage.setItem(ASKED[what], on ? "on" : "off");
  } catch {
    // No storage: the choice lasts until the page closes.
  }
}

function goal(g: GoalView): HTMLElement {
  const section = el("section");
  section.append(el("h3", "", g.title), el("div", "", g.now));
  if (told("way")) section.append(el("div", "on", g.way));
  if (told("missed") && g.missed.length) {
    const list = el("ul");
    for (const m of g.missed) list.append(el("li", "", `- ${m}`));
    section.append(el("div", "on", "Easily missed:"), list);
  }
  return section;
}

const goalsPanel: PagePanel<BuckViews> = {
  id: "goals",
  title: "Goals",
  draw(root, views, size, tools) {
    const b = box(root, "goals");
    if (drewAlready(b, [views.on, views.goals, told("way"), told("missed")], size)) return;
    const g = views.goals;
    if (!views.on || !g) {
      b.replaceChildren(el("div", "", "Begin or restore a game."));
      return;
    }
    const out: HTMLElement[] = [];
    const picks = el("div", "picks");
    const pick = (what: Asked, show: string, hide: string) => {
      const button = el("button", "", told(what) ? hide : show);
      button.type = "button";
      button.dataset.k = what;
      button.addEventListener("click", () => {
        tell(what, !told(what));
        redrawWithStyle(root, () => goalsPanel.draw(root, views, size, tools));
      });
      picks.append(button);
    };
    pick("way", "Show the way", "Hide the way");
    pick("missed", "Easily missed", "Hide missed");
    // The buttons stand first, so that what they show never moves them.
    if (g.main || g.side.length) out.push(picks);
    if (g.main) out.push(goal(g.main));
    else out.push(el("section", "", "Earth is safe. The story is done."));
    if (g.side.length) out.push(el("div", "", "Also open:"), ...g.side.map(goal));
    if (g.places.length) {
      const section = el("section");
      section.append(el("h3", "", "Where the ship can go"));
      const more = g.places.filter((p) => p.land.length > 1);
      const ports = g.places.filter((p) => p.land.length === 1).map((p) => p.at);
      for (const p of more) section.append(el("div", "", `${p.at}: ${p.land.join(", ")}`));
      section.append(el("div", "", `Ports in the belt and beyond: ${ports.join(", ")}`));
      out.push(section);
    }
    out.push(el("div", "", `Story: ${g.behind} of ${g.of} parts done`));
    b.replaceChildren(...out);
  },
};

export const pagePanels: PagePanels<BuckViews> = {
  oneScreenTabs: {},
  open: (setup) => new BuckCompanion(setup),
  panels: [mapPanel, journalPanel, teamPanel, gearPanel, fightPanel, skillsPanel, goalsPanel].map((p) => look.wrap(p)),
  // The page of the moment: a fight, a choice of gear or of skills, then the map again.
  follow: (views) => views.moment,
  style: STYLE + look.css,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display, ...DISPLAY_SETTINGS],
  quick: { label: "Map", panel: "map", key: "n" },
};
