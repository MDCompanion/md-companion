// Aerobiz's panels, on the second screen, over the game and beside it. Routes: any airline's routes and
// what each earns. Airlines: the four beside each other. Goal: what a winner needs and what is left.
// Money: last quarter, line by line. Planes: those built this year and your own. Cities: slots, their
// fees and what is still free. Before and after comes forward while a route, a plane or slots are being
// chosen (../compare.ts). Dashboard: date, cash and goal in the bar beside the picture. Browser only.

import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { GAIN, LOSS, comparePanel } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { openCompanion } from "../companion.ts";
import type { AerobizViews, Names } from "../companion.ts";
import type { AerobizCompare } from "../compare.ts";
import { CITIES_TO_WIN, QUARTERS_IN_RED, dateOf, full, miles, money, signed, thousands } from "../panels.ts";
import type { Airline, Company } from "../panels.ts";
import { AEROBIZ_PANEL_STYLE as look } from "./panelstyle.ts";

const STYLE = `
  .abiz { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.25; color: #f2f4f8; }
  .abiz > * { flex: none; }
  .abiz h3 { margin: 0; font-size: calc(var(--mm) * 6.4); line-height: 1.15; font-weight: 650; }
  .abiz p { margin: 0; }
  .abiz .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 3); }
  .abiz .line > :last-child { white-space: nowrap; text-align: right; }
  .abiz .item { border-top: 2px solid #56617a; padding-top: calc(var(--mm) * 1.2); }
  .abiz .good { color: ${GAIN}; }
  .abiz .bad { color: ${LOSS}; }
  .abiz .me { color: #9fd0ff; }
  .abiz table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  .abiz th, .abiz td { padding: calc(var(--mm) * 0.7) 0 calc(var(--mm) * 0.7) calc(var(--mm) * 2); text-align: right; white-space: nowrap; font-weight: 400; }
  .abiz th:first-child, .abiz td:first-child { text-align: left; padding-left: 0; }
  .abiz tr + tr td { border-top: 1px solid #56617a; }
  .abiz .pick { display: flex; gap: calc(var(--mm) * 1.2); flex-wrap: wrap; }
  .abiz button { min-height: calc(var(--mm) * 11); box-sizing: border-box; border: 2px solid #56617a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: inherit; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .abiz button.on { border-color: #9fd0ff; background: #24406a; color: #fff; }
  .abiz .four { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 3) calc(var(--mm) * 4); }
  .abiz .bar { position: relative; height: calc(var(--mm) * 7); background: #2a3247; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .abiz .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #2f7a48; }
  .abiz .bar em { position: relative; display: block; font-style: normal; line-height: calc(var(--mm) * 7); padding: 0 calc(var(--mm) * 1.5); white-space: nowrap; }
  .abiz.dashboard { font-size: calc(var(--mm) * 4.6); }
`;

function box(root: HTMLElement, kind: string): HTMLElement {
  let b = root.querySelector<HTMLElement>(`.abiz.${kind}`);
  if (!b) {
    b = el("div", `abiz ${kind}`);
    root.replaceChildren(b);
  }
  return b;
}
const tone = (n: number) => (n > 0 ? "good" : n < 0 ? "bad" : "");
const some = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
function line(left: string, right: string, rightClass = "", leftTag: "span" | "h3" = "span"): HTMLElement {
  const d = el("div", "line");
  d.append(el(leftTag, "", left), el("span", rightClass, right));
  return d;
}
function bar(text: string, part: number): HTMLElement {
  const b = el("div", "bar");
  const fill = el("i");
  fill.style.width = `${Math.max(0, Math.min(100, part * 100))}%`;
  b.append(fill, el("em", "", text));
  return b;
}
function table(heads: string[], rows: string[][]): HTMLElement {
  const t = el("table");
  const head = el("tr");
  for (const h of heads) head.append(el("th", "", h));
  t.append(head);
  for (const r of rows) {
    const tr = el("tr");
    for (const c of r) tr.append(el("td", "", c));
    t.append(tr);
  }
  return t;
}

/** A panel that needs the company: what it shows without one, and no second drawing of the same figures. */
function panel(
  id: string,
  title: string,
  fill: (b: HTMLElement, c: Company, names: Names, redraw: () => void) => HTMLElement[],
  extra: (b: HTMLElement) => unknown = () => null,
): PagePanel<AerobizViews> {
  const self: PagePanel<AerobizViews> = {
    id,
    title,
    draw(root, views, size, tools) {
      const b = box(root, id);
      const { company, names } = views;
      if (drewAlready(b, company ? [company, extra(b)] : [names === null], size)) return;
      if (!company || !names) {
        const words = names ? "Start or load a game." : "These panels need the US version.";
        b.replaceChildren(el("p", "", words));
        return;
      }
      const redraw = () => {
        delete b.dataset.drawn;
        if (tools) tools.redraw();
        else self.draw(root, views, size);
      };
      b.replaceChildren(...fill(b, company, names, redraw));
    },
  };
  return self;
}

/** Whose routes the Routes panel shows: an airline's number, or absent for the player's. */
const chosen = new WeakMap<HTMLElement, number>();

const routesPanel = panel(
  "routes",
  "Routes",
  (b, c, names, redraw) => {
    const who = chosen.get(b) ?? c.me;
    const pick = el("div", "pick");
    for (const [n, a] of c.airlines.entries()) {
      const button = el("button", n === who ? "on" : "", a.name);
      button.type = "button";
      button.addEventListener("click", () => {
        chosen.set(b, n);
        redraw();
      });
      pick.append(button);
    }
    const a = c.airlines[who]!;
    const flown = a.routes.filter((r) => r.carried > 0);
    const all = flown.reduce((n, r) => n + r.sales - r.cost, 0);
    const items = [...a.routes]
      .sort((x, y) => y.sales - y.cost - (x.sales - x.cost))
      .map((r) => {
        const item = el("div", "item");
        const earned = r.sales - r.cost;
        item.append(
          line(`${names.cities[r.from]} - ${names.cities[r.to]}`, r.carried ? signed(earned) : "New", r.carried ? tone(earned) : ""),
          el(
            "div",
            "",
            [
              `${r.planes} ${names.planes[r.model]!.name}`,
              some(r.flights, "flight"),
              `$${r.fare.toLocaleString("en-US")}`,
              ...(r.carried ? [`${full(r)}% full`] : []),
            ].join(", "),
          ),
        );
        return item;
      });
    if (!items.length) return [pick, el("p", "", `${a.name} has no routes yet.`)];
    return [pick, line("Last quarter, less flight costs", signed(all), tone(all)), ...items];
  },
  (b) => chosen.get(b),
);

const airlinesPanel = panel("airlines", "Airlines", (_b, c) => {
  const four = el("div", "four");
  for (const [n, a] of c.airlines.entries()) {
    const card = el("div", "item");
    card.append(
      el("h3", n === c.me ? "me" : "", a.name),
      line("Cash", money(a.cash), a.cash < 0 ? "bad" : ""),
      line("Cities, routes", `${a.cities}, ${a.routes.length}`),
      line("Planes", String(a.fleet.reduce((sum, f) => sum + f.owned, 0))),
      line("Flown", a.passengers.toLocaleString("en-US")),
      line("Profit", signed(a.profit), tone(a.profit)),
    );
    four.append(card);
  }
  return [four, el("p", "", "Flown (passengers) and profit: last quarter.")];
});

const goalPanel = panel("goal", "Goal", (_b, c, names) => {
  const g = c.goal;
  const me = c.airlines[c.me]!;
  const linked = new Set(me.routes.flatMap((r) => [r.from, r.to]).concat(me.home));
  const missing = names.cities.filter((_, n) => !linked.has(n));
  const thousandsOf = (n: number) => `${n.toLocaleString("en-US")}K`;
  return [
    line(c.date, c.left ? `${some(c.left, "quarter")} left` : "Last quarter", c.left < 4 ? "bad" : "", "h3"),
    el("p", "", `To win, do all of this in one year, April to January, by ${c.last}.`),
    bar(`Cities linked: ${g.linked} of ${CITIES_TO_WIN}`, g.linked / CITIES_TO_WIN),
    bar(`Passengers: ${thousandsOf(g.passengers)} of ${thousandsOf(g.wanted)}`, g.passengers / g.wanted),
    line("Profit this year, 0 or more", signed(g.profit), tone(g.profit)),
    line("Cash, over 0", money(me.cash), me.cash > 0 ? "good" : "bad"),
    line("Passengers a year at last quarter's rate", thousandsOf(g.lastPassengers * 4)),
    ...(me.red ? [el("p", "bad", `Cash under 0: ${me.red} of ${QUARTERS_IN_RED} quarters before you are bankrupt.`)] : []),
    // A long list says no more than the bar does.
    ...(missing.length && missing.length <= 12 && missing.length === CITIES_TO_WIN - g.linked
      ? [el("p", "item", `Still to link: ${missing.join(", ")}.`)]
      : []),
  ];
});

const moneyPanel = panel("money", "Money", (_b, c) => {
  const a = c.airlines[c.me]!;
  const costs: [string, number][] = [
    ["Flights", a.flightCosts],
    ["Repairs", a.repairs],
    ["Adverts", a.adverts],
    ["Service", a.service],
    ["Slot fees", a.slotFees],
    ["Branch offices", a.officeFees],
    ["Running hotels", a.hotelCosts],
  ];
  const cash = line("Cash now", money(a.cash), a.cash < 0 ? "bad" : "");
  cash.classList.add("item");
  if (!a.spent) return [el("p", "", "Finances appear after the first quarter."), cash];
  const result = line("Profit", signed(a.profit), tone(a.profit), "h3");
  result.classList.add("item");
  return [
    el("h3", "", "Last quarter"),
    line("Route sales", money(a.sales)),
    ...(a.hotelSales ? [line("Hotel sales", money(a.hotelSales))] : []),
    ...costs.filter(([, n]) => n).map(([label, n]) => line(label, money(-n))),
    result,
    cash,
  ];
});

const planesPanel = panel("planes", "Planes", (_b, c, names) => {
  const mine = c.airlines[c.me]!;
  const of = (model: number) => mine.fleet.find((f) => f.model === model);
  const rows = names.planes
    .map((p, model) => ({ p, model, own: of(model), built: p.first <= c.year && c.year <= p.last }))
    .filter((x) => x.built || x.own)
    .map(({ p, own, built }) => [
      p.name,
      String(p.seats),
      miles(p.range),
      built ? `$${Math.round(p.price / 100)}M` : "-",
      own ? `${own.spare}/${own.owned}` : "-",
    ]);
  const orders = mine.orders.map((o) => el("p", "", `Ordered: ${o.count} ${names.planes[o.model]!.name}, here in ${dateOf(o.turn)}.`));
  return [
    table(["Plane", "Seats", "Miles", "Price", "Yours"], rows),
    ...orders,
    el("p", "", `Built in ${c.year}, and those you own. Yours: on no route / all.`),
  ];
});

const citiesPanel = panel("cities", "Cities", (_b, c, names) => {
  const order = c.cities
    .map((city, n) => ({ city, n, held: city.held[c.me]!, flown: city.flown[c.me]! }))
    .sort((a, b) => b.held - a.held || names.cities[a.n]!.localeCompare(names.cities[b.n]!));
  return [
    el("p", "", "Yours: slots not flown / held. Fee: a slot, every quarter. Open: nobody holds them."),
    table(
      ["City", "Yours", "Fee", "Open"],
      order.map(({ city, n, held, flown }) => [
        names.cities[n]!,
        held ? `${held - flown}/${held}` : "-",
        thousands(city.fee),
        String(Math.max(0, city.slots - city.taken)),
      ]),
    ),
  ];
});

/** The dashboard's one warning, worst first, or null. */
export function warning(a: Airline, names: Names): string | null {
  if (a.red) return `Cash under 0: ${a.red} of ${QUARTERS_IN_RED} quarters.`;
  const losing = a.routes.filter((r) => r.carried > 0 && r.sales < r.cost).sort((x, y) => x.sales - x.cost - (y.sales - y.cost))[0];
  return losing ? `${names.cities[losing.from]} - ${names.cities[losing.to]} loses money.` : null;
}
const dashboard = panel("dashboard", "Dashboard", (_b, c, names) => {
  const a = c.airlines[c.me]!;
  const trouble = warning(a, names);
  return [
    el("h3", "", c.date),
    el("div", "", `${some(c.left, "quarter")} left`),
    el("div", a.cash < 0 ? "bad" : "", money(a.cash)),
    bar(`Cities ${c.goal.linked}/${CITIES_TO_WIN}`, c.goal.linked / CITIES_TO_WIN),
    bar(`Flown ${c.goal.passengers}K`, c.goal.passengers / c.goal.wanted),
    ...(trouble ? [el("div", "bad", trouble)] : []),
  ];
});

const TABS = { route: "Route", plane: "Plane", slots: "Slots" };
const compare = look.wrap<AerobizViews>(
  comparePanel<AerobizCompare>({ tab: (view) => TABS[view.kind], title: "Before and after", noDim: true }),
);

export const pagePanels: PagePanels<AerobizViews> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: STYLE + look.css,
  panels: [routesPanel, airlinesPanel, goalPanel, moneyPanel, planesPanel, citiesPanel].map((p) => look.wrap(p)),
  // While the player chooses a route's planes, flights or fare, a plane to buy or slots to ask for.
  temporary: (views) => (views.compare ? compare : null),
  follow: (views) => views.page,
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
  margin: look.wrap(dashboard),
  quick: { label: "Routes", panel: "routes", key: "n" },
};
