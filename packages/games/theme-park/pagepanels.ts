import type { PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
// Every panel takes the game's own look when the Game theme is chosen (companion/panelstyle.ts).
import { drawParkMap, mapStyle, openPark, toggleMap, type TpViews } from "./map.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { park, type Park } from "./park.ts";
import { look } from "./companion/panelstyle.ts";
import { follow, guidePanels, guideStyle } from "./guidepanels.ts";

const style =
  mapStyle +
  guideStyle +
  `
.tp-board{height:100%;box-sizing:border-box;overflow:auto;line-height:1.3;font-size:calc(var(--mm)*4.5);font-variant-numeric:tabular-nums}
.tp-board h3{margin:0 0 .4em;color:#f6ce67;font-size:1.25em}
.tp-row{display:flex;gap:.25em 1em;justify-content:space-between;flex-wrap:wrap;padding:.24em .1em;border-bottom:1px solid #ffffff26}
.tp-row span{color:#bbc9db}
.tp-row b{color:#92e4ca}
.tp-wear{flex-basis:100%}
.tp-board p{margin:.65em 0;color:#bbc9db;font-size:.92em}
.tp-board.tp-small{font-size:calc(var(--mm)*4)}
.tp-small .tp-row{display:grid;gap:0}
.tp-small h3{font-size:1.05em}
`;
type Row = [string, string];
const number = (n: number) => n.toLocaleString("en-US");
export function figures(p: NonNullable<Park>): Row[] {
  return [
    ["Cash", number(p.cash)],
    ["Visitors", number(p.visitors)],
    ["Ticket", number(p.ticket)],
    ["Mood score", p.mood === null ? "—" : number(p.mood)],
    ["Rides", number(p.rides.length)],
    ["Pending", number(p.pending)],
  ];
}
export function rideRows(p: NonNullable<Park>): Row[] {
  return p.rides.map((ride, i) => [
    `${i + 1}. ${ride.kind === 14 ? "Bouncy castle" : "Ride"} · ${ride.x}, ${ride.y}`,
    `${number(ride.cost)} · ${ride.entrance ? "Entrance linked" : "No entrance"}`,
  ]);
}
export function bankRows(p: NonNullable<Park>): Row[] {
  return [
    ["Cash", number(p.cash)],
    ["Park value", number(p.value)],
    ["Loan", number(p.loan)],
    ["Monthly research", number(p.research)],
    ["Ticket", number(p.ticket)],
  ];
}
function panel(id: string, title: string): PagePanel<TpViews> {
  const small = id === "dashboard";
  return {
    id,
    title,
    draw(root, views, size, tools) {
      const p = views?.park ?? null;
      let box = root.querySelector<HTMLElement>(".tp-board");
      if (!box) {
        box = el("div", small ? "tp-board tp-small" : "tp-board");
        root.replaceChildren(box);
      }
      const rides = id === "rides";
      const bank = id === "bank";
      const wear = rides ? (views.guide?.rides ?? []) : [];
      const rows = p ? (rides ? rideRows(p) : bank ? bankRows(p) : figures(p)) : [];
      if (p && id === "park") rows.push(["Admissions", number(p.admissions)], ["Staff", number(p.staff)]);
      const map = id === "park" && !!box.dataset.map && !!p;
      box.classList.toggle("tp-overview", map);
      if (
        drewAlready(
          box,
          [p?.open, rows, wear, rides || map ? p?.cursor : null, map ? [p?.plan, p?.canPan, box.dataset.hidden] : null],
          size,
        )
      )
        return;
      if (map) {
        drawParkMap(box, p, size, tools);
        return;
      }
      if (!p) {
        box.replaceChildren();
        if (!small) box.append(el("p", "", "Start a park."));
        return;
      }
      const heading = rides ? `Pointer · ${p.cursor.x}, ${p.cursor.y}` : bank ? "Bank" : p.open ? "Park open" : "Park closed";
      const title = el("h3", "", heading);
      if (id === "park") toggleMap(box, title, tools);
      box.replaceChildren(title);
      for (const [i, [label, value]] of rows.entries()) {
        const line = el("div", "tp-row");
        line.append(el("span", "", label), el("b", "", value));
        const w = wear[i];
        if (w)
          line.append(
            el(
              "div",
              `tp-wear${w.left <= 6 && !w.mending ? " tg-bad" : ""}`,
              `Wear ${w.wear} of ${w.end}. ${w.mending ? "A mechanic is on it." : `About ${w.left} ${w.left === 1 ? "turn" : "turns"} until it blows up.`}`,
            ),
          );
        box.append(line);
      }
      if (!small && !bank) {
        const note = rides
          ? rows.length
            ? "Each ride shows its position, cost and entrance link."
            : "No rides yet. Open the icons with Start and choose Rides."
          : "Pending costs still come out of cash. Mood score averages the visitors’ internal scores. The game shows a face.";
        box.append(el("p", "", note));
      }
    },
  };
}
export const pagePanels: PagePanels<TpViews> = {
  open: openPark,
  views: () => (r) => ({ park: park(r) }),
  oneScreenTabs: {},
  style: style + look.css,
  panels: [panel("park", "Park"), panel("rides", "Rides"), panel("bank", "Bank"), ...guidePanels].map((p) => look.wrap(p)),
  follow,
  margin: look.wrap(panel("dashboard", "Dashboard")),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
