// Drawing Might and Magic II's panels: the automap, the world map, the fight, the bestiary, what's
// here, the skills check, the party and its gear, the journal, the quest log, the Last time card, the
// spell book, the hireling roster and the town board with the blacksmith's lists. Browser only; one function per panel, each from
// one view. Shared by the page beside the game on the PC (page.ts, fed by the Node host) and by
// the panels (pagepanels.ts, fed by the page host); each styles the elements its own way.

import type { BattleView, BestiaryView, FoeCard, GearView } from "../foes.ts";
import type { LayoutView } from "../layout.ts";
import { SIZE, sideOf } from "../panels.ts";
import type { AutomapView, MemberView, Side } from "../panels.ts";
import { drawWorld, groundColour } from "../world.ts";
import type { HereView, SkillLine, WorldView } from "../world.ts";
import type { JournalView, RecapView } from "../story.ts";
import type { QuestView } from "../quests.ts";
import type { SpellBookView } from "../spells.ts";
import type { HireView, TownView } from "../town.ts";
import type { CodexView } from "../codex.ts";

function cardLines(host: HTMLElement, c: FoeCard): void {
  for (const l of c.lines) {
    const line = document.createElement("div");
    line.textContent = l;
    host.append(line);
  }
}

/** The Battle tab: one card for each kind of foe in the fight. */
export function drawBattle(host: HTMLElement, v: BattleView): void {
  host.replaceChildren();
  if (!v.on || v.cards.length === 0) {
    host.textContent = v.why;
    return;
  }
  for (const c of v.cards) {
    const card = document.createElement("div");
    card.className = "card";
    const head = document.createElement("b");
    head.textContent = c.count > 1 ? `${c.count} x ${c.name}` : c.name;
    card.append(head);
    if (c.hp.length) {
      const hp = document.createElement("span");
      hp.className = "hp";
      hp.textContent = `  hit points now: ${c.hp.join(", ")}`;
      card.append(hp);
    }
    if (c.odds?.length) {
      const odds = div("odds");
      for (const o of c.odds) {
        const tone = o.tone > 0 ? " better" : o.tone < 0 ? " worse" : "";
        odds.append(div("", o.name), div("", o.what), div("chance" + tone, o.chance));
      }
      card.append(odds);
    }
    cardLines(card, c);
    host.append(card);
  }
  if (v.state === "meeting")
    host.append(Object.assign(document.createElement("div"), { className: "dim", textContent: "The fight has not been joined yet." }));
}

/** The Bestiary tab: every foe met (on Full, every foe), each opening its card. */
export function drawBestiary(host: HTMLElement, v: BestiaryView, open: Set<number>): void {
  host.replaceChildren();
  if (!v.on || v.cards.length === 0) {
    host.textContent = v.why;
    return;
  }
  for (const c of v.cards) {
    const card = document.createElement("details");
    card.className = "card";
    card.open = open.has(c.kind);
    card.addEventListener("toggle", () => (card.open ? open.add(c.kind) : open.delete(c.kind)));
    const head = document.createElement("summary");
    head.textContent =
      c.name + (c.fights ? `  (met in ${c.fights} ${c.fights === 1 ? "fight" : "fights"}, up to ${c.most} at once)` : "  (not met)");
    card.append(head);
    cardLines(card, c);
    host.append(card);
  }
}

/** The party's gear and the compare for the picked item. `pick` is called with an item's number. */
export function drawGear(host: HTMLElement, box: HTMLElement, v: GearView, pick: (index: number) => void): void {
  host.replaceChildren();
  box.replaceChildren();
  if (!v.on) {
    host.textContent = v.why;
    host.className = "dim";
    return;
  }
  host.className = "";
  for (const m of v.members) {
    const row = document.createElement("div");
    row.className = "line";
    row.append(Object.assign(document.createElement("b"), { textContent: m.name }));
    for (const [label, list] of [
      ["wears", m.worn],
      ["carries", m.pack],
    ] as const) {
      row.append(document.createTextNode(`  ${label}: ${list.length ? "" : "nothing"}`));
      list.forEach((it, i) => {
        const name = document.createElement("span");
        name.className = "item" + (v.picked && v.picked.index === it.index ? " on" : "");
        name.textContent = it.name;
        name.addEventListener("click", () => pick(it.index));
        row.append(name, document.createTextNode(i + 1 < list.length ? ", " : ""));
      });
    }
    host.append(row);
  }
  if (!v.picked) {
    box.textContent = "Click an item to compare it with what each member wears.";
    return;
  }
  box.append(Object.assign(document.createElement("b"), { textContent: v.picked.name }), document.createTextNode(`: ${v.picked.summary}`));
  for (const l of v.picked.lines) {
    const line = document.createElement("div");
    line.className = !l.can ? "dim" : l.change > 0 ? "better" : l.change < 0 ? "worse" : "";
    line.textContent = `${l.name}: ${l.text}`;
    box.append(line);
  }
}

/** The world map: the picture world.ts makes, put on the canvas as it is. */
export function drawWorldMap(canvas: HTMLCanvasElement, v: WorldView): void {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!v.on) return;
  const picture = drawWorld(v, canvas.width / (5 * SIZE));
  ctx.putImageData(new ImageData(new Uint8ClampedArray(picture.rgba), picture.width, picture.height), 0, 0);
}

/** What's here: the place notes, one line each. Returns the panel's title. */
export function drawHere(host: HTMLElement, v: HereView): string {
  host.replaceChildren();
  if (v.level === "off") host.textContent = "Place notes are off, as in the original game.";
  else if (v.lines.length === 0)
    host.textContent = v.level === "seen" ? "Nothing the party has stood next to yet." : "No notes for this place.";
  for (const l of v.lines) {
    const row = document.createElement("div");
    row.className = "line" + (l.seen ? "" : " unseen");
    row.textContent = (l.x !== undefined && l.y !== undefined ? `${l.x},${l.y}: ` : "") + l.text;
    host.append(row);
  }
  return v.title ? `What's here: ${v.title}` : "What's here";
}

export function drawSkills(host: HTMLElement, skills: SkillLine[]): void {
  host.replaceChildren();
  if (skills.length === 0) host.textContent = "No party";
  for (const s of skills) {
    // A skill that only helps its owner is listed only when someone has it.
    if (s.need === 0 && s.have === 0) continue;
    const row = document.createElement("div");
    row.className = "line";
    const head = document.createElement("b");
    head.className = s.ok ? "ok" : "lack";
    head.textContent = s.need > 1 ? `${s.name} ${s.have} of ${s.need}` : s.have ? `${s.name}: yes` : `${s.name}: no`;
    row.append(
      head,
      document.createTextNode(
        ` ${s.matters}` + (s.who.length ? ` Has it: ${s.who.join(", ")}.` : "") + (s.taught && !s.ok ? ` Taught: ${s.taught}.` : ""),
      ),
    );
    host.append(row);
  }
}

/** A member's figures: down when out or ailing, hurt under half their hit points. */
export function hpClass(hp: number, hpMax: number, condition: string): string {
  return hp === 0 || (condition && condition !== "Good") ? "down" : hp * 2 < hpMax ? "hurt" : "";
}

export function drawParty(host: HTMLElement, party: MemberView[]): void {
  host.replaceChildren();
  if (party.length === 0) host.textContent = "No party";
  for (const m of party) {
    const row = document.createElement("div");
    row.className = "member";
    const name = document.createElement("b");
    name.textContent = m.job ? `${m.name} (${m.job})` : m.name;
    const nums = document.createElement("span");
    const bad = m.condition && m.condition !== "Good";
    nums.className = `nums ${hpClass(m.hp, m.hpMax, m.condition)}`;
    nums.textContent =
      `Lv ${m.level}  HP ${m.hp}/${m.hpMax}` + (m.spMax ? `  SP ${m.sp}/${m.spMax}` : "") + (bad ? `  ${m.condition}` : "");
    const more = document.createElement("span");
    more.className = "more";
    more.textContent = `Age ${m.age}  Food ${m.food}  Gold ${m.gold}` + (m.skills.length ? `  Skills: ${m.skills.join(", ")}` : "");
    row.append(name, nums, more);
    host.append(row);
  }
}

/** The walls' colours: bright on the automap, dim for squares of the Full layout not yet walked. */
const BRIGHT = { floor: "#27304a", wall: "#c9d1e4", torch: "#d9a54a", door: "#6fb3e0" };
const DIM = { floor: "#121722", wall: "#59637c", torch: "#6e572f", door: "#4c82a6" };

/** The colour of the ground outdoors; a square not yet walked is much darker. */
const ground = (cell: number, dim: boolean) =>
  `rgb(${groundColour(cell)
    .map((c) => (dim ? Math.round(c * 0.4) : c))
    .join(",")})`;

/**
 * Draws one area: y 0 is the bottom row, as the game counts. With a Full layout (layout.ts) the
 * whole area is drawn instead, the squares this party has walked bright and the rest dim; the
 * notes, the way and the picked square are the automap's either way.
 */
export function drawAutomap(
  canvas: HTMLCanvasElement,
  v: AutomapView,
  way: { x: number; y: number }[] | null,
  picked: { x: number; y: number } | null,
  layout?: LayoutView,
): void {
  const ctx = canvas.getContext("2d")!;
  const cell = Math.floor(canvas.width / SIZE);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const full = layout?.cells.length ? layout : null;
  if (!v.on && !full) return;
  const { cells, outdoor, party } = full ?? v;
  const dim = (i: number) => !!full && full.visited[i] !== "1";
  const left = (x: number) => x * cell;
  const top = (y: number) => (SIZE - 1 - y) * cell;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = cells[y * SIZE + x];
      if (c < 0) continue;
      // Outdoors a square's byte is its ground, drawn as a colour; there are no walls.
      ctx.fillStyle = outdoor ? ground(c, dim(y * SIZE + x)) : (dim(y * SIZE + x) ? DIM : BRIGHT).floor;
      ctx.fillRect(left(x), top(y), outdoor ? cell - 1 : cell, outdoor ? cell - 1 : cell);
    }
  }
  if (way) {
    ctx.fillStyle = "#3f6b4a";
    for (const s of way) ctx.fillRect(left(s.x) + cell * 0.3, top(s.y) + cell * 0.3, cell * 0.4, cell * 0.4);
  }
  const edge: Record<Side, (x: number, y: number) => [number, number, number, number]> = {
    N: (x, y) => [left(x), top(y) + 1, left(x) + cell, top(y) + 1],
    S: (x, y) => [left(x), top(y) + cell - 1, left(x) + cell, top(y) + cell - 1],
    W: (x, y) => [left(x) + 1, top(y), left(x) + 1, top(y) + cell],
    E: (x, y) => [left(x) + cell - 1, top(y), left(x) + cell - 1, top(y) + cell],
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = cells[y * SIZE + x];
      if (c < 0 || outdoor) continue;
      const colour = dim(y * SIZE + x) ? DIM : BRIGHT;
      for (const side of ["N", "E", "S", "W"] as Side[]) {
        const kind = sideOf(c, side);
        if (kind === 0) continue;
        const [x0, y0, x1, y1] = edge[side](x, y);
        ctx.lineWidth = 2;
        ctx.strokeStyle = kind === 3 ? colour.torch : colour.wall;
        ctx.beginPath();
        if (kind === 2) {
          // A door: the wall with a gap in the middle and a short bar across it.
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.3);
          ctx.moveTo(x0 + (x1 - x0) * 0.7, y0 + (y1 - y0) * 0.7);
          ctx.lineTo(x1, y1);
          ctx.stroke();
          ctx.strokeStyle = colour.door;
          ctx.beginPath();
          ctx.moveTo(x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.3);
          ctx.lineTo(x0 + (x1 - x0) * 0.7, y0 + (y1 - y0) * 0.7);
        } else {
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
        ctx.stroke();
      }
    }
  }
  for (const n of v.notes) {
    ctx.fillStyle = "#e06fb0";
    ctx.beginPath();
    ctx.arc(left(n.x) + cell * 0.78, top(n.y) + cell * 0.24, cell * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  if (picked) {
    ctx.strokeStyle = "#7fd08f";
    ctx.lineWidth = 2;
    ctx.strokeRect(left(picked.x) + 3, top(picked.y) + 3, cell - 6, cell - 6);
  }
  if (party) {
    const cx = left(party.x) + cell / 2;
    const cy = top(party.y) + cell / 2;
    const d = cell * 0.36;
    const tip: Record<Side, [number, number]> = { N: [0, -d], S: [0, d], E: [d, 0], W: [-d, 0] };
    const [tx, ty] = tip[party.facing] ?? [0, -d];
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#101010";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + tx, cy + ty);
    ctx.lineTo(cx - tx - ty * 0.7, cy - ty + tx * 0.7);
    ctx.lineTo(cx - tx + ty * 0.7, cy - ty - tx * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

const div = (className: string, text = ""): HTMLDivElement => {
  const d = document.createElement("div");
  d.className = className;
  d.textContent = text;
  return d;
};

/** The journal: newest first, each line with where and when it was shown. */
export function drawJournal(host: HTMLElement, v: JournalView): void {
  host.replaceChildren();
  if (v.total === 0) {
    host.textContent = "No messages yet. Each one is saved with its map square.";
    return;
  }
  if (v.lines.length === 0) host.textContent = v.search ? `No line holds "${v.search}".` : "No line in this area yet.";
  for (const l of v.lines) {
    const row = div("line");
    const head = div("dim", [l.where, l.when].filter(Boolean).join(". "));
    row.append(head, document.createTextNode(l.text));
    host.append(row);
  }
  if (v.matched > v.lines.length) host.append(div("dim", `${v.matched - v.lines.length} older lines: search to find them.`));
}

/** The quest log: each group, a tick for each step done. */
export function drawQuests(host: HTMLElement, v: QuestView): void {
  host.replaceChildren();
  host.append(
    div("dim", `${v.done} of ${v.total} steps done` + (v.done ? ` (${v.fromGame} from the game's own flags, the rest from signs).` : ".")),
  );
  if (v.groups.length === 0)
    host.append(div("dim", "Nothing met yet. Hints gives a nudge for each step; Full gives every step and its square."));
  for (const g of v.groups) {
    const head = document.createElement("h2");
    head.textContent = g.title;
    host.append(head);
    for (const l of g.lines) {
      const row = div("line" + (l.done ? " ok" : l.hint ? " unseen" : ""));
      row.textContent =
        `${l.done ? "✓ " : "• "}${l.text}` +
        (l.where && !l.hint ? ` (${l.where})` : "") +
        (l.untracked && !l.done ? " [not tracked]" : "") +
        (l.source === "game" ? " [from the game]" : l.source === "signs" ? " [from signs]" : "");
      host.append(row);
    }
  }
}

/** The Last time card. `close` is called by its button. */
export function drawRecap(host: HTMLElement, v: RecapView, close: () => void): void {
  host.replaceChildren();
  if (!v.on) return;
  const title = document.createElement("h2");
  title.textContent = `Last time (${v.away} ago)`;
  host.append(title, div("line", `Where: ${v.where}.` + (v.when ? ` ${v.when}.` : "")));
  host.append(div("line" + (v.hurt.length ? " warn" : ""), v.hurt.length ? `Hurt: ${v.hurt.join("; ")}.` : "Nobody was hurt."));
  if (v.old.length) host.append(div("line warn", `Old: ${v.old.join("; ")}.`));
  if (v.lines.length) {
    host.append(div("dim", "Last lines seen:"));
    for (const l of v.lines) host.append(div("line", `${l.text} (${l.where})`));
  }
  const button = document.createElement("button");
  button.textContent = "Carry on";
  button.addEventListener("click", close);
  host.append(button);
}

/** The spell book by class and level: what each spell does, its cost, who can cast it now, and with "Where sold" where a missing one is learnt. */
export function drawSpells(host: HTMLElement, v: SpellBookView): void {
  host.replaceChildren();
  if (!v.on || v.parts.length === 0) {
    host.append(div("dim", v.why));
    return;
  }
  for (const p of v.parts) {
    const head = document.createElement("h2");
    head.textContent = p.title;
    host.append(head, ...p.casters.map((c) => div("caster", c)));
    for (const l of p.levels) {
      host.append(div("level", `Level ${l.level}${l.needs ? `: ${l.needs}` : ""}`));
      for (const s of l.spells) {
        const row = div("line spell");
        const name = document.createElement("b");
        name.textContent = s.name;
        row.append(name, div("cost", s.cost), div("does", s.does + (s.when ? ` (${s.when})` : "")));
        const ready = s.who.filter((w) => w.ok).map((w) => w.name);
        if (ready.length) row.append(div("who ok", `Can cast it now: ${ready.join(", ")}`));
        for (const w of s.who) if (!w.ok) row.append(div("who", `${w.name}: ${w.why}`));
        if (!s.who.length) row.append(div("who", s.missing ? `Not known: ${s.missing}` : "Not known"));
        else if (s.missing) row.append(div("who", `Others: ${s.missing}`));
        host.append(row);
      }
    }
  }
}

/** The hireling roster: met (or all), where each waits, level, and the pay against the gold. */
export function drawHirelings(host: HTMLElement, v: HireView): void {
  host.replaceChildren();
  if (!v.on) {
    host.append(div("dim", v.why));
    return;
  }
  host.append(
    div("dim", `${v.metCount} of 24 met. In the party: ${v.hired.length ? v.hired.join(", ") : "none"}. Party gold ${v.gold}. ${v.pay}`),
  );
  if (v.lines.length === 0) host.append(div("line dim", v.why));
  for (const l of v.lines) {
    const row = div("line" + (l.inParty ? " ok" : l.met ? "" : " unseen"));
    row.textContent =
      `${l.name} (${l.job}, level ${l.level}): ` +
      (l.inParty ? "in the party." : `waits at the inn in ${l.waits}` + (l.met ? "." : ` once found; ${l.where}.`));
    host.append(row);
  }
}

/**
 * The town board and the blacksmith's lists. `open` holds the lists the player opened (by title).
 * `walk`, when given, puts a "Walk" button beside each service the party has found (tap to walk,
 * walk.ts).
 */
export function drawTown(host: HTMLElement, v: TownView, open: Set<string>, walk?: (x: number, y: number) => void): void {
  host.replaceChildren();
  if (v.title) {
    const head = document.createElement("h2");
    head.textContent = v.inside ? v.title : `${v.title} (the last town visited)`;
    host.append(head);
  }
  if (!v.on) host.append(div("dim", v.why));
  for (const l of v.lines) {
    const row = div("line" + (l.here ? " ok" : l.seen ? "" : " unseen"));
    const text = (l.x !== undefined && l.y !== undefined ? `${l.x},${l.y}: ` : "") + l.text + (l.here ? " (here)" : "");
    if (walk && l.seen && !l.here && l.x !== undefined && l.y !== undefined) {
      const { x, y } = l as { x: number; y: number };
      row.classList.add("haswalk");
      const words = document.createElement("span");
      words.textContent = text;
      const button = document.createElement("button");
      button.className = "walkbtn";
      button.textContent = "Walk";
      button.addEventListener("click", () => walk(x, y));
      row.append(words, button);
    } else row.textContent = text;
    host.append(row);
  }
  if (v.prices) {
    const head = document.createElement("h2");
    head.textContent = "Training and temple prices";
    host.append(head);
    host.append(div("line", `Temple donation: ${v.prices.donation} gold.`));
    for (const p of v.prices.lines)
      host.append(div("line", `${p.name}: training ${p.training}; healing ${p.healing}; alignment ${p.alignment}.`));
    host.append(div("dim", v.prices.note));
  }
  if (!v.shop) {
    if (v.shopWhy && v.area >= 0) host.append(div("dim", v.shopWhy));
    return;
  }
  const head = document.createElement("h2");
  head.textContent = v.shop.at ? "The blacksmith (the party is here)" : "The blacksmith's lists";
  host.append(head);
  for (const list of v.shop.lists) {
    const box = document.createElement("details");
    box.className = "card";
    box.open = open.has(list.title) || (v.shop.at && list.title === "Weapons" && !open.has("-" + list.title));
    box.addEventListener("toggle", () => {
      open.delete(box.open ? "-" + list.title : list.title);
      open.add(box.open ? list.title : "-" + list.title);
    });
    const summary = document.createElement("summary");
    summary.textContent = list.title + (list.title === "Today's specials" ? " (the bonus changes by the day)" : "");
    box.append(summary);
    for (const it of list.items) {
      const row = div("line");
      const name = document.createElement("b");
      name.textContent = it.name;
      row.append(name, document.createTextNode(` ${it.price} gold` + (it.what ? `, ${it.what}` : "")));
      // One short line per kind of answer, so a list of six fits a small screen.
      const better = it.members.filter((m) => m.can && m.change > 0).map((m) => `${m.name} +${m.change}`);
      const same = it.members.filter((m) => m.can && m.change === 0).map((m) => m.name);
      const worse = it.members.filter((m) => m.can && m.change < 0).map((m) => `${m.name} ${m.change}`);
      const cannot = it.members.filter((m) => !m.can).map((m) => m.name);
      if (better.length) row.append(div("better", `Better for: ${better.join(", ")}.`));
      if (same.length) row.append(div("", `Can use, no gain: ${same.join(", ")}.`));
      if (worse.length) row.append(div("worse", `Worse for: ${worse.join(", ")}.`));
      if (cannot.length) row.append(div("dim", `Cannot use: ${cannot.join(", ")}.`));
      box.append(row);
    }
    host.append(box);
  }
}

/** The codex's section tabs on the PC page: one button for each section, the chosen one lit. `pick` is called with a section's value. */
export function drawCodexTabs(host: HTMLElement, v: CodexView, pick: (section: string) => void): void {
  host.replaceChildren();
  for (const t of v.tabs) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = t.value === v.section ? "on" : "";
    b.textContent = `${t.label} ${t.count}`;
    b.addEventListener("click", () => pick(t.value));
    host.append(b);
  }
}

/** The codex's list of entries (those whose name holds the search); `pick` is called with an entry's number. */
export function drawCodexList(host: HTMLElement, v: CodexView, open: number, pick: (id: number) => void): void {
  host.replaceChildren();
  if (v.hidden || v.entries.length === 0) {
    host.append(div("dim", v.hidden || v.empty));
    return;
  }
  for (const e of v.entries) {
    const row = div("line codexrow" + (e.id === open ? " ok" : ""));
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    const name = document.createElement("b");
    name.textContent = e.name;
    row.append(name, document.createTextNode(e.note ? `  (${e.note})` : ""));
    row.addEventListener("click", () => pick(e.id));
    row.addEventListener("keydown", (k) => {
      if (k.key === "Enter" || k.key === " ") pick(e.id);
    });
    host.append(row);
  }
}

/** The codex's detail for the entry opened: its name and the lines the other panels show of it. */
export function drawCodexDetail(host: HTMLElement, v: CodexView): void {
  host.replaceChildren();
  if (!v.detail) return;
  const head = document.createElement("h2");
  head.textContent = v.detail.title;
  host.append(head);
  for (const l of v.detail.lines) host.append(div("", l));
}
