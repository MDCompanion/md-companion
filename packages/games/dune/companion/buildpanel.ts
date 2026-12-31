// Dune's Build panel: what the player's buildings offer, compared before the money goes (build.ts,
// figures.ts). While a building's menu is open the page has the game's own list: units in a table
// (life, harm, shots a minute, reach, speed), buildings with their price; under it everything about
// the one the game's highlight is on, or the one whose name was tapped. A tap on a price moves the
// highlight there with the direction buttons and presses A, through the pad. With no menu open, each
// construction yard's options (worked out as the game does) are there too: a price opens that yard's
// menu with tap to select and chooses the item the same way. Other factories get one button that
// opens their menu. No buttons for units in the field: a unit is commanded by tapping it, then
// where it goes. `buildLayout` and `drawBuild` are plain code, tested in Node.

import { ITEM_EXIT, ITEM_FIX, ITEM_STOP, YARD } from "../build.ts";
import type { BuildAction, MenuItem, PlayerBuilding } from "../build.ts";
import type { DuneFacts, DuneViews } from "../artmap.ts";
import { duel, shotsAMinute, turretOf, usualFoes } from "../figures.ts";
import type { Fighter } from "../figures.ts";
import { columnEnds, paperPanel } from "./pages.ts";
import type { Paper, Picks, Tone } from "./pages.ts";

const LOOK = "Tap a name for details or a price to build.";
const LEGEND = "Rate: shots a minute. Speed: squares in 10 seconds over sand.";

/** The panel's contents as plain data (tested in Node): headings, buttons and the actions they send. */
export interface BuildLayout {
  sections: {
    heading: string;
    line: string;
    buttons: { name: string; cost: number; lit: boolean; menu: boolean; action: BuildAction; type?: number }[];
    /** What the building makes: its types are then units' or structures'. */
    makes?: "units" | "structures";
  }[];
  note: string;
  refused: boolean;
}

const menuItemAction = (i: MenuItem): BuildAction => ({
  choose: {
    place: i.place,
    code: i.kind === "exit" ? ITEM_EXIT : i.kind === "fix" ? ITEM_FIX : i.kind === "stop" ? ITEM_STOP : i.type,
    name: i.name,
  },
});

const openAction = (f: PlayerBuilding, type: number, name: string): BuildAction => ({
  open: { building: f.number, x: f.x, y: f.y, type, name },
});

export function buildLayout(view: DuneViews): BuildLayout {
  const b = view.build;
  const sections: BuildLayout["sections"] = [];
  let note = b.note;
  const refused = note !== "" && !/^Chose |menu is open\.$/.test(note);
  if (!b.known) return { sections, note: "Build buttons need the US cartridge.", refused: false };
  if (b.menu.open) {
    sections.push({
      heading: `${b.menu.buildingName}'s menu`,
      line: b.menu.line,
      makes: b.menu.building === YARD ? "structures" : "units",
      buttons: b.menu.items.map((i) => ({
        name: i.name,
        cost: i.cost,
        lit: i.place === b.menu.highlight,
        menu: i.kind !== "build",
        action: menuItemAction(i),
        type: i.type,
      })),
    });
  } else {
    for (const f of b.factories) {
      const builds = (f.options ?? []).filter((i) => i.kind === "build");
      sections.push({
        heading: f.busy ? `${f.name} (building)` : f.name,
        line: "",
        makes: "structures",
        buttons: f.options
          ? builds.map((i) => ({
              name: i.name,
              cost: i.cost,
              lit: false,
              menu: false,
              action: openAction(f, i.type, i.name),
              type: i.type,
            }))
          : [{ name: `Open its menu`, cost: -1, lit: false, menu: true, action: openAction(f, -1, f.name) }],
      });
    }
  }
  if (!note) {
    note = b.busy
      ? "Working… don't press anything."
      : b.menu.open
        ? LOOK
        : sections.length
          ? LOOK
          : view.map.on
            ? "No buildings can take orders."
            : "Open a building's menu to build.";
  }
  return { sections, note, refused };
}

type Buttons = BuildLayout["sections"][number]["buttons"];
const SHORT: Record<string, string> = { "Siege Tank": "Siege", "Raider Trike": "Raider" };
const seconds = (n: number) => `${n} s`;
/** The two slabs have one name in the game. */
const title = (type: number, name: string) => (type === 0 ? `${name} x1` : type === 1 ? `${name} x4` : name);

/** Against the foes met most: shots until each falls, and until this one does; green where it wins one against one. */
function drawFoes(p: Paper, me: Fighter, facts: DuneFacts): void {
  // One turret never meets another.
  const foes = usualFoes(facts, facts.campaign).filter((f) => f.speed || me.speed);
  const [its, theirs] = ["It needs", "They need"];
  const from = Math.max(p.wide(its), p.wide(theirs)) + p.u * 0.5;
  const names = foes.map((f) => SHORT[f.name] ?? f.name);
  const spare = Math.max(p.u * 0.35, (p.width - from - names.reduce((n, s) => n + p.wide(s), 0)) / names.length);
  let x = from;
  const y = p.y + p.u * 0.15;
  p.text("Shots", 0, y, "head");
  p.text(its, 0, y + p.u * 1.15);
  p.text(theirs, 0, y + p.u * 2.3);
  for (const [i, foe] of foes.entries()) {
    x += p.wide(names[i]!) + spare;
    const mine = duel(me, foe);
    const back = duel(foe, me);
    const tone: Tone = mine.wins > 0 ? "good" : mine.wins < 0 ? "bad" : "text";
    p.ends(names[i]!, x, y, "head");
    p.ends(mine.shots === null ? "-" : String(mine.shots), x, y + p.u * 1.15, tone);
    p.ends(back.shots === null ? "-" : String(back.shots), x, y + p.u * 2.3, tone);
  }
  p.y += p.u * 3.45;
}

/** Everything about one unit, under the table. */
function drawUnit(p: Paper, type: number, facts: DuneFacts, credits: number): void {
  const f = facts.units[type];
  if (!f) return;
  p.text(f.name, 0, p.y + p.u * 0.15, "lit");
  p.ends(`Ready in ${seconds(f.build)}, leaves ${credits - f.price}`, p.width, p.y + p.u * 0.15, credits < f.price ? "bad" : "figure");
  p.y += p.u * 1.25;
  if (f.reload && f.harm) drawFoes(p, f, facts);
  p.lines(f.words);
}

/** Everything about one building. */
function drawBuilding(p: Paper, type: number, facts: DuneFacts, view: DuneViews): void {
  const f = facts.buildings[type];
  const me = view.status.houses.find((h) => h.mine);
  if (!f || !me) return;
  p.text(title(type, f.name), 0, p.y + p.u * 0.15, "lit");
  p.ends(
    `Ready in ${seconds(f.build)}, leaves ${me.credits - f.price}`,
    p.width,
    p.y + p.u * 0.15,
    me.credits < f.price ? "bad" : "figure",
  );
  p.y += p.u * 1.25;
  const gun = turretOf(f);
  const shoots = gun ? `, harm ${gun.harm}, rate ${shotsAMinute(gun)}, reach ${gun.reach}` : "";
  if (type > 1) p.lines(`Strength ${f.armour}${shoots}.`);
  if (f.power) {
    const [made, used] = [me.powerMade - Math.min(0, f.power), me.powerUsed + Math.max(0, f.power)];
    p.lines(`Power: ${me.powerUsed} of ${me.powerMade} used now, ${used} of ${made} then.`, used > made ? "bad" : "good");
  }
  if (gun) drawFoes(p, gun, facts);
  p.lines(f.words);
  const opens = facts.opens[type] ?? [];
  if (opens.length) p.lines(`Then you can build: ${opens.join(", ")}.`, "good");
}

export function drawBuild(p: Paper, view: DuneViews, at: Picks): void {
  const v = buildLayout(view);
  const facts = view.facts;
  const credits = view.status.houses.find((h) => h.mine)?.credits ?? 0;
  const gap = p.u * 0.2;
  const items = v.sections.flatMap((s) => (s.makes ? s.buttons.filter((b) => !b.menu) : []));
  // The game's highlight leads; a name tapped holds until the highlight moves or the list no longer has it.
  const lit = items.find((b) => b.lit)?.type ?? -1;
  if (lit !== at.lit) {
    if (lit >= 0) at.item = -1;
    at.lit = lit;
  }
  const shown = [at.item, lit, items[0]?.type ?? -1].find((t) => t >= 0 && items.some((b) => b.type === t)) ?? -1;
  let last: "units" | "structures" | undefined;

  const price = (b: Buttons[number], x: number, y: number, w: number, h: number) =>
    p.button(String(b.cost), x, y, w, h, b.lit ? "lit" : "line", { act: b.action }, b.cost > credits ? "bad" : "figure");

  for (const [n, s] of v.sections.entries()) {
    const orders = s.buttons.filter((b) => b.menu);
    const list = s.buttons.filter((b) => !b.menu);
    const top = p.u * 1.6;
    // The heading, with the menu's own three orders or the one that opens it beside it.
    let x = p.width;
    const right = n === 0 ? `Credits ${credits}` : "";
    for (const b of [...orders].reverse()) {
      const w = p.wide(b.name) + p.u * 0.8;
      x -= w;
      p.button(b.name, x, p.y, w, top, b.lit ? "lit" : "line", { act: b.action }, b.lit ? "lit" : "text");
      x -= gap;
    }
    const open = view.build.menu.open;
    p.text(open ? right : s.heading, 0, p.mid(p.y, top), open ? "figure" : "head");
    if (!open && right && !orders.length) p.ends(right, p.width, p.mid(p.y, top), "figure");
    p.y += top + gap;
    if (!list.length) continue;
    last = s.makes;
    const wide = Math.max(...list.map((b) => p.wide(String(b.cost)))) + p.u * 0.7;
    if (s.makes === "units" && facts) {
      const heads = ["Life", "Harm", "Rate", "Reach", "Speed"];
      const name = Math.max(...list.map((b) => p.wide(b.name)));
      const cols = heads.map((h) => p.wide(h));
      const room = p.width - name - wide - cols.reduce((a, c) => a + c, 0);
      const between = Math.max(p.u * 0.25, room / (heads.length + 1));
      const right = columnEnds(name, between, cols);
      if (name + wide + right.at(-1)! - name + between > p.width + 1) p.right = Math.max(p.right, right.at(-1)! + between + wide);
      const best = [0, 1, 2, 3, 4].map((c) => Math.max(...list.map((b) => cell(facts, b.type!)[c]!)));
      for (const [i, h] of heads.entries()) p.ends(h, right[i]!, p.y, "head");
      p.y += p.u * 0.95;
      const h = Math.max(p.u * 1.15, Math.min(p.u * 1.6, (p.height - p.y - p.u * 7.3) / list.length - gap / 2));
      for (const b of list) {
        if (b.type === shown) p.rect(0, p.y, p.width - wide - gap, h, "band");
        p.text(b.name, 0, p.mid(p.y, h), b.type === shown ? "lit" : "text");
        for (const [c, value] of cell(facts, b.type!).entries())
          p.ends(value ? String(value) : "-", right[c]!, p.mid(p.y, h), value && value === best[c] ? "good" : "text");
        p.taps.push({ x: 0, y: p.y, w: p.width - wide, h, tap: { pick: { item: b.type! } } });
        price(b, p.width - wide, p.y, wide, h);
        p.y += h + gap / 2;
      }
    } else {
      const gap = p.u * 0.1;
      const half = (p.width - p.u * 0.6) / 2;
      const rows = Math.ceil(list.length / 2);
      const h = Math.max(p.u * 1.15, Math.min(p.u * 1.8, (p.height - p.y - p.u * 8.3) / rows - gap));
      for (const [i, b] of list.entries()) {
        const x = i % 2 ? half + p.u * 0.6 : 0;
        const y = p.y + Math.floor(i / 2) * (h + gap);
        const type = b.type ?? -1;
        if (type === shown) p.rect(x, y, half - wide, h, "band");
        p.text(title(type, b.name), x + p.u * 0.1, p.mid(y, h), type === shown ? "lit" : "text");
        p.taps.push({ x, y, w: half - wide, h, tap: { pick: { item: type } } });
        price(b, x + half - wide, y, wide, h);
      }
      p.y += rows * (h + gap);
    }
  }
  if (last) p.gap(0.1);
  // What became of a tap stands over the figures, the standing advice under them.
  const advice = v.note === LOOK;
  if (v.note && !advice) p.lines(v.note, v.refused ? "bad" : "head");
  if (facts && shown >= 0) {
    if (last === "units") drawUnit(p, shown, facts, credits);
    else if (last) drawBuilding(p, shown, facts, view);
  }
  p.gap(0.2);
  if (last === "units" && facts) p.lines(LEGEND, "head");
  if (advice) p.lines(v.note, "head");
}

/** A unit's figures as whole numbers: life, harm, shots a minute, reach, squares over sand in ten seconds. */
function cell(facts: DuneFacts, type: number): [number, number, number, number, number] {
  const f = facts.units[type];
  return f ? [f.armour, f.harm, shotsAMinute(f), f.reach, Math.round(f.speed)] : [0, 0, 0, 0, 0];
}

export const buildPanel = paperPanel("build", "Build", drawBuild);
