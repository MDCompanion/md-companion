// The Ship panel: the ship and its systems, what is in the hold and what it sells for, and the crew;
// it turns to the page of the starport room the player is in. Fight shows the other ships,
// what they have left and how we stand, with a switch to Bridge orders.

import { SYSTEM_NAMES } from "../../core/ram/combat.ts";
import { ELEMENT_NAMES } from "../../core/ram/trade.ts";
import { FUEL_ELEMENT, SKILLS } from "../../core/ram/map-rev01.ts";
import { reachOneWay } from "../../core/session/planner.ts";
import { esc, nameOf, planRule, textOf } from "../html.ts";
import { ui } from "../panelstate.ts";
import { bridgeHtml, paintBridge } from "./bridge.ts";
import { bar, screenPanel, type Scene } from "./engine.ts";
import { onTap } from "./taps.ts";
import { INK, money, moment, orePlanets, place } from "./facts.ts";
import { penFor } from "./galaxy.ts";
import { pic, wholeScale } from "./pictures.ts";
import { shipFromAbove, sky } from "./scenery.ts";
import { st } from "./state.ts";

type Page = "ship" | "hold" | "crew";

/** The page that suits the room the player is in. */
export function shipPage(s: Scene): Page {
  if (st.ship) return st.ship;
  const screen = s.v.state?.location.screen;
  return screen === "starport.tradeDepot" || s.v.state?.location.class === "surface"
    ? "hold"
    : screen === "starport.personnel"
      ? "crew"
      : "ship";
}

const tabs = (now: Page): string =>
  `<div class="row acts tabs">${(["ship", "hold", "crew"] as const)
    .map(
      (p) =>
        `<button type="button" class="b grow${p === now ? " on" : ""}" data-do="shipPage" data-page="${p}" aria-pressed="${p === now}">${p[0].toUpperCase()}${p.slice(1)}</button>`,
    )
    .join("")}</div>`;

const systems = (list: number[], cls = ""): string =>
  `<div class="systems ${cls}">${SYSTEM_NAMES.map((name, i) => `<div><div class="row"><span class="grow">${name}</span><b class="${list[i] < 50 ? "bad" : list[i] < 90 ? "lead" : ""}">${list[i]}</b></div>${bar(list[i], 50, 90)}</div>`).join("")}</div>`;

/** The ship's state in one line: the system that is worst off, or that all are whole. */
function shape(list: number[]): string {
  const worst = list.indexOf(Math.min(...list));
  return list[worst] >= 100
    ? `<b class="h ok">All systems whole</b>`
    : `<b class="h ${list[worst] < 50 ? "bad" : "lead"}">${SYSTEM_NAMES[worst]} at ${list[worst]}</b>`;
}

function shipHtml(s: Scene): string {
  const { v } = s,
    x = v.state!.ship!,
    fitted = (n: number, word = "Class") => (n ? `${word} ${n}` : "None");
  const facts: [string, string][] = [
    ["MU", money(x.balance)],
    ["Engines", fitted(x.engineClass)],
    ["Shields", fitted(x.shieldClass)],
    ["Armor", fitted(x.armorClass)],
    ["Weapons", fitted(x.weaponId, "Type")],
    ["Cargo pods", String(x.cargoPods)],
    ["Mass", `${x.massTons} tons`],
    ["Acceleration", String(x.acceleration)],
  ];
  const range = reachOneWay(x.fuel, planRule(v));
  return (
    `<div class="split" data-key="ship"><div class="stage column"><div class="stage hangar"><canvas class="own" data-view="hangar"></canvas>` +
    `<div class="spot"><b class="h">${esc(nameOf(ui, x.name) || "No name yet")}</b><br><span class="dim">Captain ${esc(nameOf(ui, x.captain) || "-")}</span></div>` +
    `<div class="spot low">${shape(x.systems)}</div></div>${systems(x.systems, "only-small")}</div>` +
    `<div class="side"><div class="card two-up"><div class="fig"><b class="f ${x.fuel < 5 ? "bad" : ""}">${x.fuel.toFixed(1)}</b><span class="dim">Fuel</span></div>` +
    `<div class="fig"><b class="f place">${range.toFixed(0)}</b><span class="dim">Range</span></div></div>` +
    `<div class="scroll gap"><div class="card only-big">${systems(x.systems, "one")}</div><div class="card spec">${facts.map(([k, n]) => `<div class="row"><span class="dim grow">${k}</span><b class="h${k === "MU" ? " lead" : ""}">${n}</b></div>`).join("")}</div></div></div></div>`
  );
}

/** Colours for the hold's shares, the dearest load first. */
const SHARE_INK = ["#4f8cff", "#2dd4bf", "#f472b6", "#fb923c", "#cbd5e1", "#a78bfa"];

function holdHtml(s: Scene): string {
  const { v } = s,
    x = v.state!.ship!,
    t = v.state!.trade,
    depot = v.state!.location.screen === "starport.tradeDepot",
    free = Math.max(0, x.holdRoom - x.holdUsed);
  const held = (t?.hold ?? [])
    .map((tenths, e) => ({ e, tenths, price: t!.prices[e], worth: Math.round((tenths * (t!.prices[e] ?? 0)) / 10) }))
    .filter((r) => r.tenths)
    .sort((a, b) => b.worth - a.worth);
  const ink = (i: number) => SHARE_INK[Math.min(i, SHARE_INK.length - 1)];
  // The hold as a hundred squares, each filled in the colour of what takes up that hundredth of it.
  const crates: string[] = [];
  held.forEach((r, i) => {
    const n = Math.max(1, Math.round((r.tenths * 10) / (x.holdRoom || 1)));
    for (let j = 0; j < n && crates.length < 100; j++) crates.push(ink(i));
  });
  while (crates.length < 100) crates.push("");
  const others = held.filter((r) => r.e !== FUEL_ELEMENT).reduce((n, r) => n + r.worth, 0),
    fuel = held.find((r) => r.e === FUEL_ELEMENT);
  const card =
    `<div class="card"><div class="row"><b class="f grow">${x.holdUsed.toFixed(1)}</b><span class="dim">of ${x.holdRoom}</span></div>` +
    `<div class="crates">${crates.map((c) => (c ? `<i style="background:${c}"></i>` : "<i></i>")).join("")}</div>` +
    `<div class="row dim"><span class="grow">Room for ${free.toFixed(1)}</span>${free < 1 ? `<b class="bad">Full</b>` : ""}</div></div>`;
  const rows = held.length
    ? `<div class="goods dim label"><span>In the hold</span><span>Held</span><span>Worth</span></div>${held
        .map(
          (r, i) =>
            `<div class="card goods"><span class="row"><i class="dot" style="background:${ink(i)}"></i><b class="cut">${ELEMENT_NAMES[r.e]}</b></span><b>${(r.tenths / 10).toFixed(1)}</b><b class="lead">${money(r.worth)}</b></div>`,
        )
        .join("")}`
    : `<p class="dim">The hold is empty.</p>`;
  const month = v.state!.stardate?.month ?? 0,
    day = v.state!.stardate?.day ?? 0;
  const rise =
    month < 2 || (month === 2 && day < 20) ? "1,500 from 20-02" : month < 5 || (month === 5 && day < 15) ? "2,000 from 15-05" : "";
  // What to do with it: sell the rest and keep the fuel; and what is worth the room that is left.
  const sell =
    (others
      ? `<div class="card"><span class="dim">${depot ? "Sell all but the fuel" : "Worth, without the fuel"}</span><b class="f lead">${money(others)} MU</b></div>`
      : "") +
    `<div class="card"><div class="row"><b class="h grow place">Keep Endurium</b><b class="h">${((fuel?.tenths ?? 0) / 10).toFixed(1)}</b></div><span class="dim">It is the ship's fuel.${rise ? ` <span class="date">MU ${rise}</span>` : ""}</span></div>`;
  const known = orePlanets(v, s.art);
  const best = (t?.prices ?? [])
    .map((price, e) => ({ e, price }))
    .filter((r) => r.price != null && r.e !== FUEL_ELEMENT)
    .sort((a, b) => b.price! - a.price!)
    .map((r) => {
      const at = known
        .filter((p) => p.elements.some((y) => y.name === ELEMENT_NAMES[r.e]) && p.minerals !== 0)
        .sort((a, b) => (a.away ?? 999) - (b.away ?? 999))[0];
      return { ...r, at };
    });
  const list = [...best.filter((r) => r.at), ...best.filter((r) => !r.at)].slice(0, depot ? 19 : 12);
  return (
    `<div class="split even" data-key="hold"><div class="side">${card}<div class="scroll gap tight" data-key="held">${rows}${sell}</div></div><div class="side">` +
    `<div class="label row"><span class="grow">Worth digging for</span><span>MU each</span></div><div class="scroll ruled" data-key="best">${list
      .map(
        (r) =>
          `<div class="row"><b class="h grow cut">${ELEMENT_NAMES[r.e]}</b>${r.at ? `<span class="place">${place(r.at.system)}</span>` : ""}<b class="h num lead">${money(r.price!)}</b></div>`,
      )
      .join("")}</div></div></div>`
  );
}

const POSTS: Record<string, string> = {
  scienceOfficer: "Science",
  navigator: "Navigator",
  engineer: "Engineer",
  communications: "Comms",
  doctor: "Doctor",
};
const SKILL_NAMES = ["Sci", "Nav", "Eng", "Com", "Med"] as const;
function crewHtml(s: Scene): string {
  const crew = s.v.state!.crew;
  if (!crew.length)
    return `<b class="h lead">No crew yet: hire one for each post</b><div class="scroll gap tight crew" data-key="nocrew">${Object.values(
      POSTS,
    )
      .map(
        (post, i) =>
          `<div class="card man"><b class="h">${post}</b><span class="dim">Empty</span><span class="skills">${SKILL_NAMES.map((n, j) => `<b class="${i === j ? "lead" : "dim"}">${n}</b>`).join("")}</span></div>`,
      )
      .join("")}</div><p class="dim">Each post uses the skill marked.</p>`;
  const best = SKILLS.map((k) => Math.max(...crew.map((c) => c.skills[k])));
  const head =
    `<div class="man label"><span>Best in <b class="ok">green</b></span><span>Health</span>` +
    `<span class="skills">${SKILL_NAMES.map((n) => `<span>${n}</span>`).join("")}</span></div>`;
  return (
    `${head}<div class="scroll gap tight crew" data-key="crew">` +
    crew
      .map(
        (c) =>
          `<div class="card man" tabindex="0"><span class="stack"><b class="h cut">${esc(nameOf(ui, c.name))}</b><span class="cut"><span class="dim">${esc(c.race)}</span> <span class="${c.station ? "place" : "lead"}">${c.station ? POSTS[c.station] : "No post"}</span></span></span>` +
          `<span class="stack"><b class="${c.vitality < 50 ? "bad" : ""}">${c.vitality}%</b>${bar(c.vitality, 50, 75)}</span>` +
          `<span class="skills">${SKILLS.map((k, i) => `<b class="h ${c.skills[k] && c.skills[k] === best[i] ? "ok" : c.skills[k] ? "" : "dim"}">${c.skills[k]}</b>`).join("")}</span></div>`,
      )
      .join("") +
    `</div>`
  );
}

function fightHtml(s: Scene): string {
  const { v } = s,
    c = v.state!.combat!;
  const lines = v.campaign.journal.slice(-2) as unknown as { text?: string }[];
  const say = textOf(v, ui);
  const enemy = (e: (typeof c.enemies)[number], i: number) =>
    `<div class="card${e.destroyed ? " faint" : ""}" tabindex="0"><div class="row">${e.picture == null ? "" : pic(s, `sensor${e.picture}`, "sensor", wholeScale(s, 9, 32), "sensor")}<div class="grow stack"><b class="h">${c.enemies.length > 1 ? `${i + 1} ` : ""}${e.type}</b><span class="${e.weapon === "None" ? "dim" : "lead"}">${e.weapon === "None" ? "No weapon" : e.weapon}</span></div></div>` +
    (e.destroyed
      ? `<b class="ok">Destroyed</b>`
      : `<div class="row"><span class="grow">${bar(e.full ? (e.hitPoints / e.full) * 100 : 100, 25, 50, "foe")}</span><b>${e.hitPoints}${e.full ? ` of ${e.full}` : ""}</b></div>`) +
    "</div>";
  const hurt = Math.round((c.damage / 447) * 100);
  const figures = (list: [name: string, value: string | number, ink: string][]) =>
    `<div class="three">${list.map(([name, value, ink]) => `<div class="fig"><b class="h ${ink}">${value}</b><span class="dim">${name}</span></div>`).join("")}</div>`;
  return (
    `<div class="split" data-key="fight"><div class="stage column"><div class="stage radar"><canvas class="own" data-view="radar"></canvas></div>${systems(c.systems, "only-small")}</div>` +
    `<div class="side"><div class="card"><div class="row">${pic(s, "ship4", "starport", wholeScale(s, 8, 32))}<b class="h">Us</b></div>` +
    figures([
      ["Shields", c.shieldsRaised ? c.shields : "Down", c.shieldsRaised && c.shields ? "ok" : "bad"],
      ["Armor", c.armor, c.armor ? "ok" : "bad"],
      ["Damage", `${hurt}%`, hurt ? (hurt > 40 ? "bad" : "lead") : "ok"],
    ]) +
    `</div><div class="card"><div class="row">${pic(s, `alien${c.look}-0`, "alien", wholeScale(s, 8, 32))}<b class="h">Them</b></div>` +
    figures([
      ["Shields", c.enemyShieldsRaised ? "Up" : "Down", c.enemyShieldsRaised ? "bad" : "ok"],
      ["Guns", c.enemyWeaponsArmed ? "Armed" : "Off", c.enemyWeaponsArmed ? "bad" : "ok"],
      ["Ships", c.enemies.filter((e) => !e.destroyed).length, ""],
    ]) +
    `</div><div class="scroll gap" data-key="enemies">${c.enemies.map(enemy).join("") || "<p>No ships left.</p>"}<div class="card only-big">${systems(c.systems, "one")}</div>` +
    (c.enemyWeaponsArmed || !lines.length
      ? ""
      : `<div class="label">Last said</div><div class="card">${esc(say(lines.map((l) => l.text ?? "").join(" ")))}</div>`) +
    `</div></div></div>`
  );
}

/** The radar: our ship in the middle, the others where they are from it, each as the game draws it. */
function drawRadar(canvas: HTMLCanvasElement, s: Scene): void {
  const pen = penFor(canvas, s),
    c = s.v.state?.combat;
  if (!pen || !c) return;
  const { ctx, u } = pen,
    cx = canvas.width / 2,
    cy = canvas.height / 2,
    live = c.enemies.filter((e) => !e.destroyed);
  sky(ctx, canvas.width, canvas.height, u, 11);
  const far = Math.max(110, ...live.map((e) => Math.max((Math.abs(e.from.x) * canvas.height) / canvas.width, Math.abs(e.from.y))));
  const k = (canvas.height / 2 - 56 * u) / far,
    size = Math.max(1, Math.round(2 * u));
  ctx.strokeStyle = "#46548c";
  ctx.lineWidth = 2 * u;
  for (const r of [60, 120, 240, 480].filter((r) => r * k < canvas.width / 2)) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * k, 0, 6.3);
    ctx.stroke();
  }
  shipFromAbove(ctx, s, null, cx, cy, size, s.v.state!.location.headingDegrees ?? 0);
  for (const [i, e] of c.enemies.entries()) {
    const x = cx + e.from.x * k,
      y = cy + e.from.y * k;
    if (e.destroyed) {
      pen.write("X", x, y, INK.dim, "center");
      continue;
    }
    ctx.strokeStyle = INK.bad;
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.arc(x, y, 21 * size, 0, 6.3);
    ctx.stroke();
    shipFromAbove(ctx, s, c.look, x, y, size, e.facing ?? 0);
    if (c.enemies.length > 1) pen.write(String(i + 1), x + 24 * size, y - 14 * size, "#fff", "center", true);
  }
}

/** Our ship large against the sky. */
function drawHangar(canvas: HTMLCanvasElement, s: Scene): void {
  const pen = penFor(canvas, s);
  if (!pen) return;
  const { width: w, height: h } = canvas;
  sky(pen.ctx, w, h, pen.u, 23);
  const glow = pen.ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.5);
  glow.addColorStop(0, "rgba(60,80,220,.38)");
  glow.addColorStop(1, "rgba(60,80,220,0)");
  pen.ctx.fillStyle = glow;
  pen.ctx.fillRect(0, 0, w, h);
  shipFromAbove(pen.ctx, s, null, w * 0.6, h * 0.53, Math.max(1, Math.floor(Math.min(w / 48, h / 30))), 90);
}

export function shipPanelHtml(s: Scene): string {
  if (!s.v.state?.ship) return `<p class="dim">The ship, its hold and its crew show here once a game is under way.</p>`;
  const page = shipPage(s);
  return tabs(page) + { ship: shipHtml, hold: holdHtml, crew: crewHtml }[page](s);
}

// Keep the ship's regular pages available from Menu even during combat.
export const fightScreen = screenPanel({
  id: "fight",
  title: "Fight",
  html: (s) => (st.fightOrders ? bridgeHtml(s) : moment(s.v) === "meeting" ? fightHtml(s) : shipPanelHtml(s)),
  after(el, s) {
    if (st.fightOrders) return paintBridge(el, s);
    const radar = el.querySelector<HTMLCanvasElement>('canvas[data-view="radar"]');
    if (radar) drawRadar(radar, s);
  },
});
export const shipScreen = screenPanel({
  id: "ship",
  title: "Ship",
  html: shipPanelHtml,
  after(el, s) {
    const hangar = el.querySelector<HTMLCanvasElement>('canvas[data-view="hangar"]');
    if (hangar) drawHangar(hangar, s);
  },
});

onTap({
  fightOrders: () => void (st.fightOrders = !st.fightOrders),
  shipPage: (d) => {
    st.ship = d.page as Page;
  },
});
