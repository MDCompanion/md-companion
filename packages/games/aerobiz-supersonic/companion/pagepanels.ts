// Aerobiz Supersonic's panels: on the second screen, over the game, and beside the game on the PC.
// Airlines: the four side by side (home, cash, cities, routes, planes, last quarter's passengers
// and sales). Routes: one airline's routes (the player's first), with plane model and number,
// flights a week, fare, last quarter's sales and load. Goal: regions where the player is first
// against the goal, the time left, last quarter's sales and flight costs and the cash change of
// each quarter seen. Region: a region's cities on the game's own map picture with every airline's
// routes there and the player's slots; a tap opens the city's sheet. Planes: the scenario's 16
// models. Cities: one city's routes and the airlines that fly there. Dashboard: the date, cash and
// goal beside the game's picture. Browser only.

import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { openCompanion } from "../companion.ts";
import type { AeroPanelViews } from "../companion.ts";
import { AERO_PANEL_STYLE } from "./panelstyle.ts";
import { REGIONS, citiesOf, money, regionOf } from "../panels.ts";
import { MAP_H, MAP_W, PICTURE_BYTES } from "../regionmap.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import type { AeroViews, Airline, Route } from "../panels.ts";

// Body letters at 4 units (Size 3 or more on the handheld); airline buttons 10 units tall.
const STYLE = `
  .aero { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .aero > * { flex: none; }
  .aero .note { color: #9aa3b5; }
  .aero table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  .aero th, .aero td { padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1); text-align: right; white-space: nowrap; }
  .aero th { font-weight: 650; color: #f2d488; }
  .aero td:first-child, .aero th:first-child { text-align: left; color: #9aa3b5; font-weight: 400; }
  .aero th.me { color: #8fc8ff; }
  .aero tr + tr td { border-top: 1px solid #262c3a; }
  .aero .pick { display: flex; gap: calc(var(--mm) * 1.2); flex-wrap: wrap; }
  .aero button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .aero button.on { border-color: #6af; background: #182a44; color: #fff; }
  .aero .route { padding: calc(var(--mm) * 0.8) 0; border-top: 1px solid #262c3a; }
  .aero .route b { font-weight: 650; }
  .aero .route .figs { color: #9aa3b5; font-variant-numeric: tabular-nums; }
  .aero .bar { position: relative; height: calc(var(--mm) * 6); background: #262c3a; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .aero .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #3f8a52; }
  .aero .bar em { position: relative; display: block; font-style: normal; line-height: calc(var(--mm) * 6); padding: 0 calc(var(--mm) * 1.5); color: #f2f4f8; text-shadow: 0 0 2px #000; }
  .aero .regions { display: grid; grid-template-columns: 1fr auto; column-gap: calc(var(--mm) * 3); }
  .aero .first { color: #8fd49c; }
  .aero .down { color: #e08a8a; }
  .aero canvas.map { flex: 1 1 0; min-height: 0; width: 100%; object-fit: contain; image-rendering: pixelated; cursor: pointer; }
  .aero .key { display: flex; flex-direction: column; }
`;

const WAITING = "Start or continue a game to see the airlines.";

function box(root: HTMLElement, kind: string): HTMLElement {
  let b = root.querySelector<HTMLElement>(`.aero.${kind}`);
  if (!b) {
    b = el("div", `aero ${kind}`);
    root.replaceChildren(b);
  }
  return b;
}

const cityName = (views: AeroViews, n: number) => views.cities?.[n] ?? `City ${n}`;

/** "2 DC6s · 3 a week · $180 · sales $310K · load 61%". */
const routeFigures = (r: Route) =>
  [
    `${r.planes} ${r.model ?? (r.planes === 1 ? "plane" : "planes")}${r.model && r.planes !== 1 ? "s" : ""}`,
    `${r.flights} a week`,
    `$${r.fare}`,
    `sales ${money(r.sales)}`,
    ...(r.load === null ? [] : [`load ${r.load}%`]),
  ].join(" · ");

/** A row of buttons, one lit; `pick(n)` redraws. */
function picker(labels: string[], on: number, pick: (n: number) => void): HTMLElement {
  const row = el("div", "pick");
  for (const [n, label] of labels.entries()) {
    const button = el("button", n === on ? "on" : "", label);
    button.type = "button";
    button.addEventListener("click", () => pick(n));
    row.append(button);
  }
  return row;
}

const airlinesPanel: PagePanel<AeroViews> = {
  id: "airlines",
  title: "Airlines",
  draw(root, views, size) {
    const b = box(root, "airlines");
    if (drewAlready(b, views.airlines.length ? [views.airlines, views.cities] : null, size)) return;
    if (!views.on) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    const table = el("table");
    const head = el("tr");
    head.append(el("th"));
    for (const a of views.airlines) head.append(el("th", a.human ? "me" : "", a.name));
    table.append(head);
    const rows: [string, (a: Airline) => string][] = [
      ["Home", (a) => cityName(views, a.home)],
      ["Cash", (a) => money(a.cash)],
      ["Cities", (a) => String(a.cities)],
      ["Routes", (a) => String(a.routes.length)],
      ["Planes", (a) => String(a.planes)],
      ["Passengers", (a) => a.passengers.toLocaleString("en-US")],
      ["Route sales", (a) => money(a.sales)],
    ];
    for (const [label, value] of rows) {
      const tr = el("tr");
      tr.append(el("td", "", label));
      for (const a of views.airlines) tr.append(el("td", "", value(a)));
      table.append(tr);
    }
    b.replaceChildren(table, el("div", "note", "Passengers and route sales: the last quarter."));
  },
};

/** Whose routes the Routes panel shows: an airline number, or null for the player's. */
const chosen = new WeakMap<HTMLElement, number>();

const routesPanel: PagePanel<AeroViews> = {
  id: "routes",
  title: "Routes",
  draw(root, views, size, tools) {
    const b = box(root, "routes");
    const player = Math.max(
      0,
      views.airlines.findIndex((a) => a.human),
    );
    const who = chosen.get(b) ?? player;
    if (drewAlready(b, views.on ? [who, views.airlines[who], views.airlines.map((a) => a.name), views.cities] : null, size)) return;
    if (!views.on) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    const pick = picker(
      views.airlines.map((a) => a.name),
      who,
      (n) => {
        chosen.set(b, n);
        delete b.dataset.drawn;
        if (tools) tools.redraw();
        else routesPanel.draw(root, views, size);
      },
    );
    const a = views.airlines[who];
    const list: HTMLElement[] = a.routes.map((r) => {
      const row = el("div", "route");
      row.append(el("b", "", `${cityName(views, r.from)} – ${cityName(views, r.to)}`), el("div", "figs", routeFigures(r)));
      return row;
    });
    if (!list.length) list.push(el("div", "note", `${a.name} has no routes yet.`));
    b.replaceChildren(pick, ...list);
  },
};

const goalPanel: PagePanel<AeroViews> = {
  id: "goal",
  title: "Goal",
  draw(root, views, size) {
    const b = box(root, "goal");
    const me = views.airlines.find((a) => a.human);
    if (drewAlready(b, [views.goal, views.cashSteps, me?.sales, me?.costs], size)) return;
    const g = views.goal;
    if (!views.on || !g) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    const bar = el("div", "bar");
    const fill = el("i");
    fill.style.width = `${Math.min(100, (100 * g.firsts) / g.needed)}%`;
    bar.append(fill, el("em", "", `First in ${g.firsts} of ${g.needed} regions`));
    const years = Math.floor(g.quartersLeft / 4);
    const quarters = g.quartersLeft % 4;
    const left = `${years} ${years === 1 ? "year" : "years"}${quarters ? `, ${quarters} ${quarters === 1 ? "quarter" : "quarters"}` : ""}`;
    const regions = el("div", "regions");
    for (const [r, name] of REGIONS.entries()) {
      const first = g.ranks[r] === 1;
      regions.append(el("span", "", name), el("span", first ? "first" : "note", first ? "First" : "–"));
    }
    const steps = views.cashSteps;
    let falls = 0;
    for (let i = steps.length - 1; i >= 0 && steps[i] < 0; i--) falls++;
    const cash = el("div");
    if (steps.length) {
      cash.append(el("span", "note", "Cash each quarter: "));
      for (const [i, s] of steps.entries()) {
        if (i) cash.append(el("span", "note", ", "));
        cash.append(el("span", s < 0 ? "down" : "", `${s >= 0 ? "+" : ""}${money(s)}`));
      }
    } else cash.append(el("span", "note", "Cash each quarter: shown from the next turn."));
    b.replaceChildren(
      el("div", "", `Be number one in ${g.needed} regions by ${g.endYear}.`),
      bar,
      el("div", "", `${g.date} · ${left} left`),
      regions,
      el("div", "", `Last quarter: sales ${money(me?.sales ?? 0)}, flight costs ${money(me?.costs ?? 0)}`),
      cash,
      el("div", falls ? "down" : "note", `Quarters in a row with less cash: ${falls}. A year of losses ends the game.`),
    );
  },
};

const aircraftPanel: PagePanel<AeroViews> = {
  id: "aircraft",
  title: "Planes",
  draw(root, views, size) {
    const b = box(root, "aircraft");
    const year = views.goal ? Number(views.goal.date.slice(-4)) : 0;
    if (drewAlready(b, views.on ? [views.aircraft, year] : null, size)) return;
    if (!views.on) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    const table = el("table");
    const head = el("tr");
    for (const h of ["Model", "Seats", "Range", "Price", "Built"]) head.append(el("th", "", h));
    table.append(head);
    for (const p of views.aircraft) {
      // Grey: not built this year (not yet, or no longer).
      const now = p.first <= year && (p.last === null || year <= p.last);
      const tr = el("tr", now ? "" : "note");
      tr.append(
        el("td", "", p.name),
        el("td", "", String(p.seats)),
        el("td", "", `${p.range.toLocaleString("en-US")} mi`),
        el("td", "", money(p.price)),
        el("td", "", p.last === null ? `${p.first}–` : `${p.first}–${p.last}`),
      );
      table.append(tr);
    }
    b.replaceChildren(table, el("div", "note", "The scenario's aircraft at list price. Grey: not built this year."));
  },
};

/** Which city the Cities panel shows, by city number. */
const chosenCity = new WeakMap<HTMLElement, number>();

const citiesPanel: PagePanel<AeroViews> = {
  id: "cities",
  title: "Cities",
  draw(root, views, size, tools) {
    const b = box(root, "cities");
    const me = views.airlines.find((a) => a.human) ?? views.airlines[0];
    // Every city an airline is at, the player's home first and then by name.
    const at = new Set(views.airlines.flatMap((a) => [a.home, ...a.routes.flatMap((r) => [r.from, r.to])]));
    const list = [...at].sort((x, y) => (x === me?.home ? -1 : y === me?.home ? 1 : cityName(views, x).localeCompare(cityName(views, y))));
    if (wantedCity !== null) {
      chosenCity.set(b, wantedCity);
      wantedCity = null;
    }
    const city = chosenCity.get(b) ?? me?.home ?? 0;
    if (!list.includes(city)) list.push(city);
    if (drewAlready(b, views.on ? [city, views.airlines, views.cities] : null, size)) return;
    if (!views.on) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    const pick = picker(
      list.map((c) => cityName(views, c)),
      list.indexOf(city),
      (n) => {
        chosenCity.set(b, list[n]);
        delete b.dataset.drawn;
        if (tools) tools.redraw();
        else citiesPanel.draw(root, views, size);
      },
    );
    const homes = views.airlines.filter((a) => a.home === city).map((a) => a.name);
    const here = views.airlines
      .map((a) => ({ a, routes: a.routes.filter((r) => r.from === city || r.to === city) }))
      .filter(({ a, routes }) => routes.length || a.home === city);
    const rows: HTMLElement[] = [
      el("b", "", cityName(views, city)),
      el("div", "note", homes.length ? `Home of ${homes.join(", ")}.` : "No airline's home."),
      el(
        "div",
        "",
        here.length
          ? `Airlines here: ${here.map(({ a, routes }) => `${a.name} (${routes.length} ${routes.length === 1 ? "route" : "routes"})`).join(", ")}`
          : "No airline flies here.",
      ),
    ];
    for (const { a, routes } of here)
      for (const r of routes) {
        const row = el("div", "route");
        const other = r.from === city ? r.to : r.from;
        row.append(el("b", a.human ? "first" : "", `${a.name}: to ${cityName(views, other)}`), el("div", "figs", routeFigures(r)));
        rows.push(row);
      }
    b.replaceChildren(pick, ...rows);
  },
};

/** A city the Region panel asked the Cities panel to show. */
let wantedCity: number | null = null;
/** The region the Region panel shows, or null for the one the game shows last. */
const chosenRegion = new WeakMap<HTMLElement, number>();
/** Route lines and markers: the player's airline in the panels' blue, the others in three colours of their own. */
const AIRLINE_COLOURS = ["#8fc8ff", "#f2d488", "#c9a0ff", "#ff9f5a"];

const regionPanel: PagePanel<AeroPanelViews> = {
  id: "region",
  title: "Region",
  draw(root, views, size, tools) {
    const b = box(root, "region");
    const me = Math.max(
      0,
      views.airlines.findIndex((a) => a.human),
    );
    const shown = views.regionMap?.region ?? (views.airlines[me] ? regionOf(views.airlines[me].home) : 0);
    const region = chosenRegion.get(b) ?? shown;
    const picture = views.regionMap?.region === region ? views.regionMap : null;
    if (drewAlready(b, views.on ? [region, picture?.key, views.airlines, views.cities, !!views.points] : null, size)) return;
    if (!views.on || !views.points) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    const points = views.points;
    const pick = picker(REGIONS, region, (n) => {
      chosenRegion.set(b, n);
      delete b.dataset.drawn;
      if (tools) tools.redraw();
      else regionPanel.draw(root, views, size);
    });
    const cities = new Set(citiesOf(region));
    const canvas = el("canvas", "map");
    canvas.width = MAP_W * 2;
    canvas.height = MAP_H * 2;
    const g = canvas.getContext("2d");
    if (g) {
      g.imageSmoothingEnabled = false;
      const bytes = picture ? base64ToBytes(picture.picture) : null;
      if (bytes && bytes.length === PICTURE_BYTES) {
        const image = g.createImageData(MAP_W, MAP_H);
        for (let i = 0; i < MAP_W * MAP_H; i++) {
          const c = (bytes[48 + (i >> 1)] >> (i & 1 ? 0 : 4)) & 15;
          image.data.set([bytes[c * 3], bytes[c * 3 + 1], bytes[c * 3 + 2], 255], i * 4);
        }
        const flat = document.createElement("canvas");
        flat.width = MAP_W;
        flat.height = MAP_H;
        flat.getContext("2d")?.putImageData(image, 0, 0);
        g.drawImage(flat, 0, 0, MAP_W * 2, MAP_H * 2);
      } else {
        g.fillStyle = "#0b1626";
        g.fillRect(0, 0, canvas.width, canvas.height);
      }
      // A marker's spot is its sprite's top left; its middle is 4 pixels in.
      const mid = (c: number): [number, number] => [(points[c][0] + 4) * 2, (points[c][1] + 4) * 2];
      g.lineWidth = 3;
      views.airlines.forEach((a, n) => {
        g.strokeStyle = AIRLINE_COLOURS[n];
        for (const r of a.routes) {
          // Only routes with both ends in this region: the other end of the rest is on another map.
          if (!cities.has(r.from) || !cities.has(r.to)) continue;
          g.beginPath();
          g.moveTo(...mid(r.from));
          g.lineTo(...mid(r.to));
          g.stroke();
        }
      });
      g.font = "bold 16px sans-serif";
      g.textAlign = "center";
      for (const c of cities) {
        const [x, y] = mid(c);
        const mine = views.airlines[me]?.slots.find((s) => s.city === c);
        const home = views.airlines.findIndex((a) => a.home === c);
        g.fillStyle = home >= 0 ? AIRLINE_COLOURS[home] : "#f2f4f8";
        g.strokeStyle = "#000";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, home >= 0 ? 7 : 5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        // The game's own map marks a city with the slots the player holds there and has not used.
        if (mine) {
          g.fillStyle = AIRLINE_COLOURS[me];
          g.strokeText(String(mine.held - mine.used), x, y + 22);
          g.fillText(String(mine.held - mine.used), x, y + 22);
        }
      }
    }
    canvas.addEventListener("click", (e) => {
      // The map is drawn whole and centred in the canvas box (object-fit: contain).
      const rect = canvas.getBoundingClientRect();
      const k = Math.min(rect.width / MAP_W, rect.height / MAP_H);
      const x = (e.clientX - rect.left - (rect.width - MAP_W * k) / 2) / k;
      const y = (e.clientY - rect.top - (rect.height - MAP_H * k) / 2) / k;
      let best = -1;
      let near = 12;
      for (const c of cities) {
        const d = Math.hypot(points[c][0] + 4 - x, points[c][1] + 4 - y);
        if (d < near) [best, near] = [c, d];
      }
      if (best < 0) return;
      wantedCity = best;
      tools?.show("cities");
    });
    const key = el("div", "key");
    views.airlines.forEach((a, n) => {
      const routes = a.routes.filter((r) => cities.has(r.from) || cities.has(r.to)).length;
      const slots = a.slots.filter((s) => cities.has(s.city));
      const item = el(
        "div",
        "",
        `${a.name}: ${routes} ${routes === 1 ? "route" : "routes"}, ${slots.reduce((t, s) => t + s.used, 0)} of ${slots.reduce((t, s) => t + s.held, 0)} slots used`,
      );
      item.style.color = AIRLINE_COLOURS[n];
      key.append(item);
    });
    const note = picture
      ? "Tap a city for its sheet. Figures: your open slots there, as on the game's map."
      : "Tap a city for its sheet. The map shows once the game has shown this region.";
    b.replaceChildren(pick, canvas, key, el("div", "note", note));
  },
};

function bar(text: string, share: number): HTMLElement {
  const b = el("div", "bar");
  const fill = el("i");
  fill.style.width = `${Math.max(0, Math.min(100, share * 100))}%`;
  b.append(fill, el("em", "", text));
  return b;
}

/** The one line the dashboard warns or tells with, worst first; and whether it warns. */
export function alertLine(views: AeroViews): { text: string; warn: boolean } {
  const me = views.airlines.find((a) => a.human);
  let falls = 0;
  for (let i = views.cashSteps.length - 1; i >= 0 && views.cashSteps[i] < 0; i--) falls++;
  if (falls >= 2) return { text: `Cash fell ${falls} quarters in a row. A year of losses ends the game.`, warn: true };
  const city = (n: number) => cityName(views, n);
  const routes = me?.routes ?? [];
  const empty = routes.find((r) => r.load !== null && r.sales > 0 && r.load < 40);
  if (empty) return { text: `${city(empty.from)} – ${city(empty.to)} flies ${empty.load}% full.`, warn: true };
  const full = routes.find((r) => r.load !== null && r.load >= 95);
  if (full) return { text: `${city(full.from)} – ${city(full.to)} is full: room for more flights.`, warn: false };
  if (!routes.length) return { text: "No routes yet.", warn: false };
  return { text: falls ? "Cash fell last quarter." : "All routes flying.", warn: falls > 0 };
}

/** The dashboard beside the game's picture: date, time left, cash, the goal, cities and passengers against the best rival, one alert. */
const dashboard: PagePanel<AeroViews> = {
  id: "dashboard",
  title: "Dashboard",
  draw(root, views, size) {
    const b = box(root, "dashboard");
    if (drewAlready(b, views.on ? [views.goal, views.airlines, views.cashSteps] : null, size)) return;
    const g = views.goal;
    const me = views.airlines.find((a) => a.human);
    if (!views.on || !g || !me) {
      b.replaceChildren();
      return;
    }
    const rivals = views.airlines.filter((a) => a !== me);
    const most = (f: (a: Airline) => number) => Math.max(1, f(me), ...rivals.map(f));
    const years = Math.floor(g.quartersLeft / 4);
    const alert = alertLine(views);
    b.replaceChildren(
      el("b", "", g.date),
      el("div", "note", `${years} ${years === 1 ? "year" : "years"}, ${g.quartersLeft % 4} qtr left`),
      el("div", me.cash < 0 ? "down" : "", money(me.cash)),
      bar(`Goal ${g.firsts} of ${g.needed}`, g.firsts / g.needed),
      bar(`Cities ${me.cities}`, me.cities / most((a) => a.cities)),
      bar(`Pass. ${me.passengers.toLocaleString("en-US")}`, me.passengers / most((a) => a.passengers)),
      el("div", alert.warn ? "down" : "note", alert.text),
    );
  },
};

const look = AERO_PANEL_STYLE;

export const pagePanels: PagePanels<AeroPanelViews> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: STYLE + look.css,
  panels: [airlinesPanel, routesPanel, goalPanel, regionPanel, aircraftPanel, citiesPanel].map((p) => look.wrap(p)),
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
  margin: dashboard,
  quick: { label: "Airlines", panel: "airlines", key: "n" },
};
