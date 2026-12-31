// The pages that speak before money is spent and before things go wrong: Choose (every ride, shop,
// stall and member of staff compared), Visitors (what they want now), Warnings and Secrets (the
// game's own rules with today's figures). The sums are in guide.ts.
import type { PagePanel, PanelSize } from "../../companion-kit/src/pagepanels.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { drawParkMap, type TpViews } from "./map.ts";
import { AMOUNTS, MONTH, busload, date, earns, fairTicket, priceMood, rideName, ticketAdvice, wouldBuy } from "./guide.ts";
import type { Extra, Guide, ShopOffer, WantId } from "./guide.ts";

type G = NonNullable<Guide>;
const number = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

export const guideStyle = `
.tg{display:flex;flex-direction:column;gap:.35em}
.tg h3{flex:none}
.tg-tabs{display:flex;gap:.4em;flex:none}
.tg-tabs button{flex:1}
.tp-board .tg-tabs button[aria-pressed=true]{background:#f6ce67;color:#101820}
.tg-list{border-bottom:2px solid #ffffff80;flex:0 1 auto;min-height:calc(var(--mm)*24);overflow:auto}
.tg-line{display:grid;gap:0 .3em;padding:.2em .2em;border-bottom:1px solid #ffffff40;text-align:right;align-items:center;cursor:pointer}
.tg-line>:first-child{text-align:left}
.tg-heads{cursor:default;border-bottom-width:2px;flex:none}
.tg-line.tg-on{background:#f6ce67;color:#101820}
.tg-more{flex:none;display:flex;flex-direction:column;gap:.2em}
.tg-good{color:#8ff0a4}
.tg-bad{color:#ffab66}
.tg-line.tg-on .tg-good,.tg-line.tg-on .tg-bad{color:#101820}
.tg-want{display:grid;grid-template-columns:3ch 1fr;gap:0 .6em;padding:.12em .25em;border-bottom:1px solid #ffffff40;cursor:pointer;text-align:left}
.tg-want b{text-align:right}
.tg-wants{flex:1;min-height:0;overflow:auto}
`;

type Tone = "" | "good" | "bad";
const say = (text: string, tone: Tone = "") => el("div", tone && `tg-${tone}`, text);
function line(cells: (string | [string, Tone])[], columns: string, on = false, heads = false) {
  const row = el("div", `tg-line${on ? " tg-on" : ""}${heads ? " tg-heads" : ""}`);
  row.style.gridTemplateColumns = columns;
  for (const c of cells) row.append(typeof c === "string" ? el("span", "", c) : el("span", c[1] && `tg-${c[1]}`, c[0]));
  return row;
}
function tabs(box: HTMLElement, names: readonly string[], on: string, pick: (name: string) => void) {
  const row = el("div", "tg-tabs");
  for (const name of names) {
    const b = el("button", "", name);
    b.setAttribute("aria-pressed", String(name === on));
    b.onclick = () => pick(name);
    row.append(b);
  }
  box.append(row);
}

// ---- Choose
const LISTS = ["Rides", "Shops", "Stalls", "Staff"] as const;
type List = (typeof LISTS)[number];

/** What each extra does to whoever is served ($1AC48 to $1AD62). None changes what a helping costs. */
export const EXTRAS: Record<Extra, string> = {
  Sugar: "Sugar: every step up costs 32 mood, and from average on they are hungry again sooner. Trace is kindest.",
  Fat: "Fat: every step up costs 32 mood, and from average on they are hungry again sooner. Trace is kindest.",
  Salt: "Salt: every step up costs 32 mood, and from average on they get thirsty: good for a drinks shop next door. Trace is kindest.",
  Water: "Water in the beer: every step up costs 32 mood, and from average on they are thirsty again sooner. Trace is kindest.",
  Ice: "Ice: every step up is worth 32 mood, and it fills them more. It costs you nothing: set it to loads.",
  Caffeine: "Caffeine: no effect on mood. Loads makes them walk twice as fast.",
};

function left(g: G, cost: number) {
  const rest = g.cash - cost;
  return rest < 0
    ? say(`Costs ${number(cost)}. You are ${number(-rest)} short.`, "bad")
    : say(`Costs ${number(cost)}, leaves ${number(rest)}.`);
}
/** The price at which the visitors here now would bring in most, trying each in turn. */
export function bestPrice(g: G, s: ShopOffer): number {
  let [best, most] = [s.price, 0];
  for (let p = 1; p <= 999; p++) {
    const each = earns(s, p, g.people);
    if (each <= 0) continue;
    const takes = each * g.visitors.filter((v) => wouldBuy(v, s, p, g.bear)).length;
    if (takes > most) [best, most] = [p, takes];
  }
  return best;
}
function prices(g: G, s: ShopOffer): HTMLElement[] {
  const kind = s.pull === null;
  const easy = Math.floor(s.stock * 1.25);
  const rows: [string, number][] = [["Now", s.price]];
  if (kind && easy !== s.price) rows.push(["No grumbling", easy]);
  if (g.visitors.length > 3) {
    const best = bestPrice(g, s);
    if (best !== s.price) rows.push(["Most money", best]);
  }
  const columns = `1fr 5ch 6ch 9ch${kind ? " 5ch" : ""}`;
  const heads = ["Price", "", "Earns", kind ? "Would buy" : "Would play", ...(kind ? ["Mood"] : [])];
  return [
    line(heads, columns, false, true),
    ...rows.map(([name, p]) => {
      const each = earns(s, p, g.people);
      const mood = priceMood(s, p);
      const who = g.visitors.filter((v) => wouldBuy(v, s, p, g.bear)).length;
      return line(
        [
          ...[name, number(p)],
          [number(each), each > 0 ? "good" : "bad"],
          g.visitors.length ? `${who} of ${g.visitors.length}` : "-",
          ...(kind ? [[mood > 0 ? `+${mood}` : `${mood}`, mood < 0 ? "bad" : ""] as [string, Tone]] : []),
        ],
        columns,
      );
    }),
  ];
}
function shopWords(g: G, s: ShopOffer): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (!g.menu?.set) out.push(left(g, s.cost));
  if (s.pull !== null) {
    out.push(
      s.earns > 0
        ? say(`Set at ${s.chance}% to win. From ${s.even}% on it loses money: a prize costs you ${number(s.stock * g.people)}.`)
        : say(
            `At ${s.chance}% to win it loses money: a prize costs you ${number(s.stock * g.people)}. Set the chance under ${s.even}%.`,
            "bad",
          ),
    );
  } else {
    const fills = [s.food > 0 && `food ${s.food}`, s.drink > 0 && `drink ${s.drink}`].filter(Boolean).join(", ");
    const lacks = s.drink < 0 ? " Makes them thirsty." : s.food < 0 ? " Makes them hungry." : "";
    out.push(say(fills ? `Fills them: ${fills}.${lacks}` : "A present: each visitor buys one of a kind, hungry or not."));
  }
  if (!g.menu?.set && s.earns > 0) out.push(say(`Paid back after ${plural(Math.ceil(s.cost / s.earns), "customer")}. No monthly cost.`));
  out.push(...prices(g, s));
  if (s.extra) out.push(say(`${EXTRAS[s.extra.name]} Now: ${AMOUNTS[s.extra.amount] ?? "?"}.`));
  return out;
}
function staffWords(g: G, kind: number): HTMLElement[] {
  const one = g.staff[kind];
  const total = g.money.wages;
  const does = [
    [`Each visitor they meet gains ${(one.wage >> 1) + 16} mood and is less tired. Those already above ${g.mood.happy} are passed by.`],
    [
      "Goes to a ride by themselves once its wear is above 95 and mends it to as good as new. The ride stands still meanwhile.",
      "One can only be at one ride: with many, hire more.",
    ],
    ["Sweeps litter off the paths and cleans the toilets. Both cost visitors mood every time they pass."],
    ["Turns out thugs, who take a quarter of a visitor's money and whatever they carry. None come before January 1999."],
  ][kind];
  return [
    left(g, one.hire),
    ...does.map((t) => say(t)),
    say(`Wages of all staff: ${number(total)} a month, then ${number(total + one.wage)}.`),
  ];
}

const choose: PagePanel<TpViews> = {
  id: "choose",
  title: "Choose",
  draw(root, views, size, tools) {
    const box = board(root);
    const g = views?.guide;
    if (!g) return void empty(box, size, "Start a park to compare rides, shops and staff.");
    // The menu's own pointer leads; a tab or a line the player taps holds until it moves again.
    const m = g.menu;
    const seen = m ? `${m.list} ${m.on} ${m.set}` : "";
    if (seen && box.dataset.seen !== seen) {
      box.dataset.list = m!.list === "rides" ? "Rides" : m!.list === "staff" ? "Staff" : isStall(g, m!.on) ? "Stalls" : "Shops";
      box.dataset.pick = String(m!.on);
    }
    box.dataset.seen = seen;
    const list = (box.dataset.list ?? "Rides") as List;
    const offers: { kind: number }[] =
      list === "Rides"
        ? g.rideOffers
        : list === "Staff"
          ? [2, 0, 1, 3].map((k) => g.staff[k])
          : g.shopOffers.filter((s) => (s.pull !== null) === (list === "Stalls"));
    const pick = offers.find((o) => o.kind === Number(box.dataset.pick ?? -1)) ?? offers[0];
    if (drewAlready(box, [list, pick, offers, g.cash, g.gate, g.visitors, g.menu, g.money.wages], size)) return;
    box.replaceChildren();
    const redraw = () => tools?.redraw();
    tabs(box, LISTS, list, (name) => {
      box.dataset.list = name;
      box.dataset.pick = "";
      redraw();
    });
    if (!pick) return void box.append(say("Nothing of this kind to buy yet. Research brings more."));
    const more = el("div", "tg-more");
    const rows = el("div", "tg-list");
    const put = (kind: number, cells: (string | [string, Tone])[], columns: string) => {
      const row = line(cells, columns, kind === pick.kind);
      row.onclick = () => {
        box.dataset.pick = String(kind);
        redraw();
      };
      rows.append(row);
    };
    const dear = (cost: number): [string, Tone] => [number(cost), cost > g.cash ? "bad" : ""];
    if (list === "Rides") {
      const columns = "1fr 6ch 3ch 5ch 5ch 6ch";
      box.append(line(["Ride", "Cost", "Fun", "Holds", "Turns", "Ticket"], columns, false, true));
      for (const o of g.rideOffers) put(o.kind, [o.name, dear(o.cost), `${o.fun}`, `${o.holds}`, `${o.turns}`, number(o.fair)], columns);
      const o = g.rideOffers.find((r) => r.kind === pick.kind)!;
      more.append(
        left(g, o.cost),
        say(`A fair ticket goes from ${number(fairTicket(g.gate))} to ${number(o.fair)}.`, "good"),
        say(`Takes ${o.holds} at a time. Blows up in ${plural(o.turns, "turn")} if no mechanic mends it. No monthly cost.`),
      );
      if (o.owned)
        more.append(
          say(`You have ${o.owned}. One more of the same adds only ${Math.trunc(o.fun / (o.owned + 1))} fun, not ${o.fun}.`, "bad"),
        );
    } else if (list === "Staff") {
      const columns = "1fr 6ch 8ch 6ch";
      box.append(line(["Staff", "Hire", "A month", "Yours"], columns, false, true));
      for (const o of [2, 0, 1, 3].map((k) => g.staff[k])) put(o.kind, [o.name, dear(o.hire), number(o.wage), `${o.have}`], columns);
      more.append(...staffWords(g, pick.kind));
    } else {
      const stalls = list === "Stalls";
      const columns = "1fr 6ch 5ch 5ch 6ch";
      box.append(line([stalls ? "Stall" : "Shop", "Cost", stalls ? "Wins" : "Buys", "Price", "Earns"], columns, false, true));
      const some = offers as ShopOffer[];
      for (const s of some)
        put(
          s.kind,
          [
            s.name,
            dear(s.cost),
            stalls ? `${s.chance}%` : number(s.stock),
            number(s.price),
            [number(s.earns), s.earns > 0 ? "good" : "bad"],
          ],
          columns,
        );
      more.append(...shopWords(g, some.find((s) => s.kind === pick.kind)!));
    }
    box.append(rows, more);
    rows.querySelector<HTMLElement>(".tg-on")?.scrollIntoView?.({ block: "nearest" });
  },
};
const isStall = (g: G, kind: number) => g.shopOffers.some((s) => s.kind === kind && s.pull !== null);

// ---- Visitors
const WANTS: Record<WantId, [string, (g: G) => string]> = {
  hungry: ["Hungry", (g) => (sells(g, "food") ? "Food is far: put a shop near them." : "No food shop yet: build one.")],
  thirsty: ["Thirsty", (g) => (sells(g, "drink") ? "Drinks are far: put a shop near them." : "No drinks shop yet: build one.")],
  stuffed: ["Sick from too much", () => "Too much food or drink. It wears off."],
  toilet: ["Need a toilet", () => "Build toilets, under Features."],
  bored: ["Bored", () => "They tried nearly all. Add a ride."],
  queue: ["Queue too long", () => "Shorten it, or let the ride hold more."],
  tired: ["Tired", () => "Home soon. An entertainer rests them."],
  poor: ["Short of money", () => "Under 400 left. Low prices still sell."],
  litter: ["Fed up with litter", () => "Hire a handyman."],
  unhappy: ["Unhappy", () => "They buy less. See what else they want."],
};
const sells = (g: G, what: "food" | "drink") => g.shops.some((s) => g.shopOffers.some((o) => o.kind === s.kind && o[what] > 1));

const visitors: PagePanel<TpViews> = {
  id: "visitors",
  title: "Visitors",
  draw(root, views, size, tools) {
    const box = board(root);
    const g = views?.guide;
    if (!g) return void empty(box, size, "Start a park to see what visitors want.");
    const want = g.wants.find((w) => w.id === box.dataset.map);
    if (want && views.park) {
      box.classList.add("tp-overview");
      const title = `${WANTS[want.id][0]}: ${want.count}`;
      if (!drewAlready(box, [views.park.plan, views.park.cursor, views.park.canPan, want.at, title, box.dataset.hidden], size))
        drawParkMap(box, views.park, size, tools, { title, at: want.at });
      return;
    }
    box.classList.remove("tp-overview");
    box.dataset.map = "";
    const n = g.visitors.length;
    const happy = g.mood.all.filter((x) => x > g.mood.happy).length;
    const sad = g.mood.all.filter((x) => x < g.mood.unhappy).length;
    if (drewAlready(box, [n, happy, sad, g.wants, g.shops.length, !views.park], size)) return;
    box.replaceChildren(el("h3", "", plural(n, "visitor") + " inside"));
    if (!n) return void box.append(say("Nobody is inside. Open the gate and give them a ride they can reach."));
    box.append(
      say(
        `${happy} happy, ${sad} unhappy. ${!g.wants.length ? "Nobody is missing anything." : views.park ? "Tap a line for the map." : "Close this screen for the map."}`,
      ),
    );
    const list = el("div", "tg-wants");
    for (const w of g.wants) {
      const [name, words] = WANTS[w.id];
      const row = el("div", "tg-want");
      const text = el("div");
      text.append(el("div", w.count * 2 >= n ? "tg-bad" : "", name), el("div", "", words(g)));
      row.append(el("b", "", `${w.count}`), text);
      row.onclick = () => {
        box.dataset.map = w.id;
        tools?.redraw();
      };
      list.append(row);
    }
    box.append(list);
  },
};

// ---- Warnings
export interface Warning {
  tone: Tone;
  title: string;
  text: string;
}
export function warnings(g: G): Warning[] {
  const out: Warning[] = [];
  const mechanics = g.staff[1].have;
  for (const r of g.rides) {
    if (r.mending)
      out.push({
        tone: "",
        title: `${rideName(r.kind)}: a mechanic is on it`,
        text: `Wear ${r.wear} of ${r.end}. It stands still until mended.`,
      });
    else if (r.left <= 6 || r.wear > 95)
      out.push({
        tone: "bad",
        title: `${rideName(r.kind)} blows up in about ${plural(Math.max(1, r.left), "turn")}`,
        text: !mechanics
          ? `Wear ${r.wear} of ${r.end}, and no mechanic. Hire one now.`
          : r.wear > 95
            ? `Wear ${r.wear} of ${r.end}. Every mechanic is busy: hire another.`
            : `Wear ${r.wear} of ${r.end}. A mechanic comes by themselves only above 95: send one now.`,
      });
  }
  if (g.strike) out.push({ tone: "bad", title: "Your staff are on strike", text: "The talks failed. New ones come within about a month." });
  if (g.noGoods)
    out.push({
      tone: "bad",
      title: "No goods for your shops",
      text: "The talks with the suppliers failed. New ones come within about a month.",
    });
  const { income, wages, interest, research, net, whole, dry } = g.money;
  const costs = [wages && `wages ${number(wages)}`, interest && `loan ${number(interest)}`, research && `research ${number(research)}`]
    .filter(Boolean)
    .join(", ");
  const sums = `${whole ? "Last month" : "This month so far"} gate and shops brought ${number(income)}. A month costs ${number(wages + interest + research)}${costs ? `: ${costs}` : ""}.`;
  if (g.cash < 0)
    out.unshift({ tone: "bad", title: "You owe money", text: `Below zero on two New Year's Eves running ends the game. ${sums}` });
  else if (dry) out.push({ tone: "bad", title: `Money gone by ${dry}`, text: `${sums} What you build comes on top.` });
  else out.push({ tone: "good", title: `${number(net)} a month to the good`, text: `${sums} What you build comes off that.` });
  if (g.visitors.length > 135)
    out.push({
      tone: "bad",
      title: "The park is full",
      text: `${g.visitors.length} are inside. Above 150 a whole bus is turned away: raise the ticket.`,
    });
  if (!g.strike && g.staff.some((s) => s.have))
    out.push({
      tone: "",
      title: "Wage talks",
      text: g.now > g.talks.staff ? "They can come any month now." : `None before ${date(g.talks.staff)}.`,
    });
  if (!g.noGoods && g.shops.some((s) => g.shopOffers.some((o) => o.kind === s.kind && o.food + o.drink > 0)))
    out.push({
      tone: "",
      title: "Talks with your suppliers",
      text: g.now > g.talks.goods ? "They can come any month now." : `None before ${date(g.talks.goods)}.`,
    });
  return out;
}
const percent = (n: number) => `${(n / 10).toFixed(1)}%`;

const warningsPanel: PagePanel<TpViews> = {
  id: "warnings",
  title: "Warnings",
  draw(root, views, size) {
    const box = board(root);
    const g = views?.guide;
    if (!g) return void empty(box, size, "Start a park to get warnings.");
    const list = warnings(g);
    if (drewAlready(box, [g.talk, list], size)) return;
    if (g.talk) {
      const { offer, asked, who } = g.talk;
      box.replaceChildren(
        el("h3", "", who === "staff" ? "Wage talks" : "Talks with suppliers"),
        say(`You offer ${percent(offer)}. They ask ${percent(asked)}.`),
        say("Each time their figure drops, press Right until yours is 2.0 higher.", "good"),
        say("Hold still, or go up by 1.0 or less from the start, and there is no deal."),
        say("Bigger steps settle sooner, but dearer: 3.0 at a time costs about twice as much."),
        say(who === "staff" ? "No deal means a strike: your staff walk out." : "No deal means no goods: your shops sell nothing."),
      );
      return;
    }
    box.replaceChildren(
      ...list.map((w) => {
        const row = el("div", "tp-row tg-note");
        row.append(el("div", w.tone && `tg-${w.tone}`, w.title), el("div", "", w.text));
        return row;
      }),
    );
  },
};

// ---- Secrets
const TOPICS = ["Ticket", "Shops", "Rides", "Research"] as const;
const KEPT = "sfp.theme-park.next";
function kept(value?: string): boolean {
  try {
    if (value !== undefined) localStorage.setItem(KEPT, value);
    return localStorage.getItem(KEPT) === "on";
  } catch {
    return value === "on";
  }
}
function secretsOf(g: G, topic: string, redraw: () => void): HTMLElement[] {
  if (topic === "Ticket") {
    const fair = fairTicket(g.gate);
    if (!fair) return [say("Nobody comes until there is a ride. Each ride's fun sets what a ticket is worth.")];
    const { full, most } = ticketAdvice(g.gate);
    const columns = "1fr 6ch 10ch 8ch";
    const rows: [string, number][] = [
      ["Yours", g.gate.ticket],
      ["Fullest bus", full],
      ["Most money", most],
    ];
    return [
      line(["Ticket", "", "On a bus", "Takes"], columns, false, true),
      ...rows.map(([name, t]) => {
        const n = busload(g.gate, t);
        return line([name, number(t), `${n}`, number(n * t * g.people)], columns, name === "Yours");
      }),
      say(`A fair price today: ${number(fair)}. At ${number(2 * fair)} nobody comes.`),
      say("It grows with the fun of your rides, and half as much with stalls. A second ride of a kind adds half, a third a third."),
      say(
        `Every visitor you see counts as ${g.people} at the till. A ticket of ${number(g.gate.ticket)} costs each ${g.gate.ticket >> 4} mood on the way in.`,
      ),
      ...(g.gate.dropped
        ? [
            say(
              `Too many went home without trying your rides: ${g.gate.dropped} of ${g.gate.seats} seats stay empty. Shorter queues help.`,
              "bad",
            ),
          ]
        : []),
    ];
  }
  if (topic === "Shops")
    return [
      say(`Prices: up to 125% of cost nobody minds. Every 4% more costs 1 mood, and above ${100 + g.bear}% many walk past.`),
      say("Salt in the chips: each step up costs 32 mood, but from average on they get thirsty and buy drinks."),
      say("Ice in the cola: each step up is worth 32 mood and costs you nothing. Set it to loads."),
      say("Sugar, fat, water in the beer: each step up costs 32 mood and saves you nothing. Set them to trace."),
      say(`Stalls: a prize costs you ${g.people} times what it says. Check Earns under Choose.`),
    ];
  if (topic === "Rides")
    return [
      say("Every turn wears a ride, more so the older it is. Mending does not make it young again."),
      say("Mechanics go by themselves only above 95 wear. The castle, snakes ride and rocket ship blow up at 120: send one early."),
      say("A ride that smokes has used half its life. A nearly empty turn wears it just as much."),
      say("Queues: mood falls faster the longer they have been in the park, and faster still at a worn ride."),
      say("Coming off, a visitor gains half the ride's fun in mood, and up to 31 more."),
    ];
  const out: HTMLElement[] = [
    say(
      g.research ? `You spend ${number(g.research)} a month.` : "You spend nothing on research, so nothing new will come.",
      g.research ? "" : "bad",
    ),
    say("The bank screen sets it, up to 2,500 a month. What counts is the total ever spent: every 680 is one step."),
  ];
  const show = kept();
  const b = el("button", "", show ? "Hide what comes next" : "Show what comes next");
  b.onclick = () => {
    kept(show ? "off" : "on");
    redraw();
  };
  out.push(b);
  if (show) {
    const list = el("div", "tg-wants");
    for (const n of g.next) {
      const months = g.research ? Math.max(1, Math.ceil(n.need / g.research)) : 0;
      list.append(
        line(
          [
            `${n.name}${n.what === "shop" && !/ shop$/.test(n.name) ? " (shop)" : ""}`,
            number(n.need),
            months ? date(g.now + months * MONTH) : "-",
          ],
          "1fr 7ch 15ch",
        ),
      );
    }
    out.push(list);
  }
  return out;
}
const secrets: PagePanel<TpViews> = {
  id: "secrets",
  title: "Secrets",
  draw(root, views, size, tools) {
    const box = board(root);
    const g = views?.guide;
    if (!g) return void empty(box, size, "Start a park to see the hidden rules.");
    const topic = box.dataset.topic ?? "Ticket";
    if (drewAlready(box, [topic, topic === "Research" ? [g.research, g.next, kept(), Math.floor(g.now / MONTH)] : [g.gate, g.bear]], size))
      return;
    box.replaceChildren();
    const redraw = () => tools?.redraw();
    tabs(box, TOPICS, topic, (name) => {
      box.dataset.topic = name;
      redraw();
    });
    box.append(...secretsOf(g, topic, redraw));
  },
};

function board(root: HTMLElement): HTMLElement {
  let box = root.querySelector<HTMLElement>(".tg");
  if (!box) {
    box = el("div", "tp-board tg");
    root.replaceChildren(box);
  }
  return box;
}
function empty(box: HTMLElement, size: PanelSize, words: string) {
  if (!drewAlready(box, [words], size)) box.replaceChildren(say(words));
}
export const guidePanels = [choose, visitors, warningsPanel, secrets];
/** The page that suits what the game shows: the answer in its talks, the comparison in its buying menus, a ride about to go. */
export function follow(views: TpViews): string | null {
  const g = views.guide;
  if (!g) return null;
  if (g.talk) return "warnings";
  if (g.menu) return "choose";
  return g.rides.some((r) => r.left <= 3 && !r.mending) ? "warnings" : null;
}
