// Speedball 2's pages, on the second screen, over the game and beside it. Squad: three men of a line and
// their eight figures. Next match: your nine against theirs, and what that comes to in a tackle. Season:
// the division, what is left and what it takes. Match: the whole pitch in the game's own art with both
// sides, the ball and what lies there. Market: who is for sale. Figures: what each one does. Before and
// after comes forward in the gym and on the market (../compare.ts). Browser only.

import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { artMapCanvas } from "../../shared/artmappanel.ts";
import { GAIN, LOSS, comparePanel } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { credits, line as lineOf } from "../compare.ts";
import type { SpeedballCompare } from "../compare.ts";
import { SpeedballObserver, pageFor } from "../companion.ts";
import type { SpeedballViews, SquadMan } from "../companion.ts";
import { FIGURES, GROUPS, PITCH, PLACES } from "../facts.ts";
import type { Match, Player } from "../facts.ts";
import { FULL, MEANINGS, slideWins, tacklesToPutOff } from "../rules.ts";
import { SPEEDBALL_PANEL_STYLE as look } from "./panelstyle.ts";

/** The sides in the game's own colours: yours blue, theirs red; light enough to read as words. */
const MINE = "#8cc8ff";
const THEIRS = "#ffa070";
const [MY_MEN, THEIR_MEN] = ["#1850ff", "#ff4010"];
const STYLE = `
  .sb2 { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.25; color: #f2f4f8; }
  .sb2 > * { flex: none; }
  .sb2 h3 { margin: 0; font-size: calc(var(--mm) * 6.4); line-height: 1.15; font-weight: 650; }
  .sb2 p { margin: 0; }
  .sb2.figures { gap: calc(var(--mm) * 0.4); }
  .sb2 .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
  .sb2 .line > :last-child { white-space: nowrap; text-align: right; }
  .sb2 .good { color: ${GAIN}; }
  .sb2 .bad { color: ${LOSS}; }
  .sb2 .me { color: ${MINE}; }
  .sb2 .them { color: ${THEIRS}; }
  .sb2 table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  .sb2 th, .sb2 td { padding: calc(var(--mm) * 0.35) 0 calc(var(--mm) * 0.35) calc(var(--mm) * 2); text-align: right; white-space: nowrap; font-weight: 400; }
  .sb2 th:first-child, .sb2 td:first-child { text-align: left; padding-left: 0; }
  .sb2 tr + tr td { border-top: 1px solid #6a6a88; }
  .sb2 .pick { display: flex; gap: calc(var(--mm) * 1.2); }
  .sb2 button { flex: 1; min-height: calc(var(--mm) * 11); box-sizing: border-box; border: 2px solid #6a6a88; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: inherit; font: inherit; padding: 0 calc(var(--mm) * 1.5); cursor: pointer; }
  .sb2 button.on { color: ${MINE}; border-color: ${MINE}; }
  .sb2.match { flex-direction: row; gap: calc(var(--mm) * 2.5); overflow: hidden; }
  .sb2.match canvas { display: block; }
  .sb2.match .side { flex: 1 1 0; min-width: 0; height: 100%; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); }
  .sb2.match .side > * { flex: none; }
`;

function box(root: HTMLElement, kind: string): HTMLElement {
  let b = root.querySelector<HTMLElement>(`.sb2.${kind}`);
  if (!b) {
    b = el("div", `sb2 ${kind}`);
    root.replaceChildren(b);
  }
  return b;
}
function line(left: string, right: string, rightClass = "", leftTag: "span" | "h3" = "span"): HTMLElement {
  const d = el("div", "line");
  d.append(el(leftTag, "", left), el("span", rightClass, right));
  return d;
}
/** A table; `classes` colours whole columns, `mine` one row. */
function table(heads: string[], rows: string[][], classes: string[] = [], mine = -1): HTMLElement {
  const t = el("table");
  const row = (cells: string[], tag: "th" | "td", kind = "") => {
    const tr = el("tr", kind);
    for (const [i, c] of cells.entries()) tr.append(el(tag, classes[i] ?? "", c));
    return tr;
  };
  t.append(row(heads, "th"));
  for (const [i, r] of rows.entries()) t.append(row(r, "td", i === mine ? "me" : ""));
  return t;
}
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n] ?? "th"}`;
const percent = (n: number) => `${Math.round(n * 100)}%`;

/** A page that needs a team: what it says without one, and no second drawing of the same figures. */
function panel(
  id: string,
  title: string,
  of: (v: SpeedballViews) => unknown,
  fill: (b: HTMLElement, v: SpeedballViews, redraw: () => void) => HTMLElement[],
  empty = "Start a league or cup.",
): PagePanel<SpeedballViews> {
  const self: PagePanel<SpeedballViews> = {
    id,
    title,
    draw(root, views, size, tools) {
      const b = box(root, id);
      const shown = views.known ? of(views) : null;
      if (drewAlready(b, [views.known, shown, picked.get(b)], size)) return;
      const redraw = () => {
        delete b.dataset.drawn;
        if (tools) tools.redraw();
        else self.draw(root, views, size);
      };
      b.replaceChildren(...(shown ? fill(b, views, redraw) : [el("p", "", views.known ? empty : "These panels need the US version.")]));
    },
  };
  return self;
}

/** The line of three picked on the Squad page, and the game's own line when it was: the game's next move wins. */
const picked = new WeakMap<HTMLElement, { group: number; row: number }>();
const SHORT_PLACES = ["Goal", "Left", "Right", "Left", "Right", "Centre", "Left wing", "Right wing", "Centre", "Sub 1", "Sub 2", "Sub 3"];

const menTable = (men: SquadMan[], more: string[][]): HTMLElement =>
  table(["", ...men.map((m) => m.name)], [...FIGURES.map((name, i) => [name, ...men.map((m) => String(m.figures[i]))]), ...more]);

const squadPanel = panel(
  "squad",
  "Squad",
  (v) => v.squad && [v.squad, v.row, v.money?.bank],
  (b, v, redraw) => {
    const chosen = picked.get(b);
    const group = chosen && chosen.row === v.row ? chosen.group : Math.min(3, v.row);
    const pick = el("div", "pick");
    for (const [g, name] of ["Defence", "Midfield", "Attack", "Bench"].entries()) {
      const button = el("button", g === group ? "on" : "", name);
      button.type = "button";
      button.addEventListener("click", () => {
        picked.set(b, { group: g, row: v.row });
        redraw();
      });
      pick.append(button);
    }
    const men = lineOf(v.squad!, group) as SquadMan[];
    return [
      pick,
      menTable(men, [
        ["Place", ...men.map((_, i) => SHORT_PLACES[group * 3 + i]!)],
        ["Worth", ...men.map((m) => credits(m.worth))],
      ]),
      line(`The gym trains to ${v.squad![0]!.limit} now.`, `Bank ${credits(v.money!.bank)}`),
    ];
  },
);

const marketPanel = panel(
  "market",
  "Market",
  (v) => v.squad && [v.market, v.money?.bank],
  (_b, v) =>
    v.market.length
      ? [
          menTable(v.market, [
            ["Line", ...v.market.map((m) => GROUPS[m.group]!)],
            ["Worth", ...v.market.map((m) => credits(m.worth))],
          ]),
          line("You pay his worth less that of the man he replaces.", `Bank ${credits(v.money!.bank)}`),
        ]
      : [
          el("h3", "", "Nobody is for sale now."),
          el("p", "", "Men come and go between matches. The key TRA on the manager's page opens the market when somebody is there."),
          line("Bank", credits(v.money!.bank)),
        ],
);

const nextPanel = panel(
  "next",
  "Next match",
  (v) => v.next,
  (_b, v) => {
    const { rival, mine, theirs } = v.next!;
    const [, ATT, DEF, , , POW, STA] = [0, 1, 2, 3, 4, 5, 6];
    const rows = [
      ...FIGURES.map((name, i) => [name, String(mine[i]), String(theirs[i])]),
      ["Slide tackle wins", percent(slideWins(mine[ATT!]!, theirs[DEF!]!)), percent(slideWins(theirs[ATT!]!, mine[DEF!]!))],
      ["Tackles to put one off", String(tacklesToPutOff(mine[POW!]!, theirs[STA!]!)), String(tacklesToPutOff(theirs[POW!]!, mine[STA!]!))],
    ];
    return [
      line(rival.name, v.division ? `${ordinal(rival.place)}, ${rival.points} points` : "", "", "h3"),
      table(["The nine on the pitch", "You", "They"], rows, ["", "me", "them"]),
    ];
  },
  "Waiting for the next fixture.",
);

const MATCHES = 14;
const seasonPanel = panel(
  "season",
  "Season",
  (v) => v.division,
  (_b, v) => {
    const clubs = v.division!;
    const me = clubs.find((c) => c.mine)!;
    const at = me.place - 1;
    const left = Math.max(0, MATCHES - me.played);
    const gap = (at ? clubs[0]! : clubs[1]!).points - me.points;
    const rows = clubs.map((c) => [`${c.place} ${c.name}`, ...[c.played, c.won, c.drawn, c.lost, c.points].map(String)]);
    const from = gap > 0 ? `${gap} behind 1st` : gap ? `${-gap} ahead` : `level with ${at ? "1st" : "2nd"}`;
    return [
      line(`Division ${me.division}`, `${from}, ${left} to play`, "", "h3"),
      table(["", "Pl", "W", "D", "L", "Pts"], rows, [], at),
      el("p", "", "Win 10, draw 5. Each 10 you score: 1."),
      el(
        "p",
        "",
        me.division === 2
          ? "First goes up. Second plays off for it. Any lower: game over."
          : "First wins the league. Any lower: game over.",
      ),
    ];
  },
  "Start a league season to see the table.",
);

const figuresPanel = panel(
  "figures",
  "Figures",
  () => true,
  () =>
    FIGURES.map((name, i) => {
      const p = el("p");
      p.append(el("span", "me", `${name}: `), el("span", "", MEANINGS[i]!));
      return p;
    }),
);

/** The pitch's picture, by key: from this page's memory, or from the store when the game runs in another window. */
const art = { key: "", asked: "", canvas: null as HTMLCanvasElement | null };
function pitchArt(key: string, tools?: PanelTools): HTMLCanvasElement | null {
  if (!key || art.key === key) return art.canvas;
  const bytes = recallArtPicture(key);
  if (bytes) [art.key, art.canvas] = [key, artMapCanvas(bytes)];
  else if (tools?.store && art.asked !== key) {
    art.asked = key;
    void tools.store.get(ART_STORE_KEY).then((kept) => {
      if (!kept || decodeArtMap(kept)?.key !== key) return;
      [art.key, art.canvas] = [key, artMapCanvas(kept)];
      tools.redraw();
    });
  }
  return art.canvas;
}

/** The whole pitch at `k` device pixels a game pixel. */
export function drawPitch(ctx: CanvasRenderingContext2D, m: Match, picture: CanvasImageSource | null, k: number): void {
  const [w, h] = [PITCH.width * k, PITCH.height * k];
  ctx.fillStyle = "#30343c";
  ctx.fillRect(0, 0, w, h);
  if (picture) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(picture, 0, 0, w, h);
  }
  const disc = (x: number, y: number, r: number, fill: string, edge = "#000000", thick = 2) => {
    ctx.beginPath();
    ctx.arc(x * k, y * k, r, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = thick;
    ctx.strokeStyle = edge;
    ctx.stroke();
  };
  const r = Math.max(5, 16 * k);
  // What the top screen shows now.
  ctx.lineWidth = Math.max(1, 3 * k);
  ctx.strokeStyle = "#ffffff";
  ctx.strokeRect(m.camera.x * k, m.camera.y * k, 320 * k, 184 * k);
  for (const [side, lit] of m.stars.entries()) {
    const left = (side === 0) === m.leftIsMine;
    for (const [i, on] of lit.entries())
      if (on) disc(left ? 10 : PITCH.width - 10, (left ? 0x180 : 0x260) + i * 32 + 16, r * 0.8, side ? THEIR_MEN : MY_MEN, "#ffffff");
  }
  for (const d of m.domes) {
    disc(d.x, d.y, r * 1.3, "#181830", "#c8d0dc", Math.max(2, 4 * k));
    disc(d.x, d.y, r * 0.5, "#c8d0dc");
  }
  const names = powersOf(m);
  for (const thing of m.lying) {
    const [x, y, s] = [thing.x * k, thing.y * k, r * (thing.kind === "money" ? 0.8 : 1.5)];
    ctx.fillStyle = "#000000";
    ctx.fillRect(x - s - 2, y - s - 2, 2 * s + 4, 2 * s + 4);
    ctx.fillStyle = thing.kind === "money" ? "#ffffff" : GAIN;
    ctx.fillRect(x - s, y - s, 2 * s, 2 * s);
    if (thing.kind === "money") continue;
    // The number it has in the words beside the pitch.
    ctx.fillStyle = "#000000";
    ctx.font = `bold ${Math.round(s * 2)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(names.indexOf(thing) + 1), x, y);
  }
  const man = (p: Player, colour: string) => {
    if (p.steered) disc(p.x, p.y, r * 1.7, "#ffffff");
    disc(p.x, p.y, r, colour, p.energy * 4 < FULL ? "#ffe040" : "#ffffff", Math.max(2, (p.energy * 4 < FULL ? 7 : 3) * k));
  };
  for (const p of m.away) man(p, THEIR_MEN);
  for (const p of m.home) man(p, MY_MEN);
  disc(m.ball.x, m.ball.y, r * 0.75, "#ffffff", "#000000", Math.max(2, 4 * k));
}

/** What lies there besides money, in the order the words number it. */
const powersOf = (m: Match) => m.lying.filter((t) => t.kind !== "money");

const TIMES = ["x1", "x1.5", "x2"];
const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;

/** The words beside the pitch. */
export function matchLines(v: SpeedballViews): HTMLElement[] {
  const m = v.match!;
  const lit = (list: boolean[]) => list.filter(Boolean).length;
  const score = el("div", "line");
  score.append(el("h3", "me", `You ${m.score[0]}`), el("h3", "them", `${m.score[1]} They`));
  const weakest = (side: Player[]) =>
    side
      .map((p, i) => ({ ...p, place: PLACES[i]! }))
      .filter((p) => p.energy < FULL)
      .sort((a, b) => a.energy - b.energy);
  const [hurt, theirs] = [weakest(m.home), weakest(m.away)];
  const lying = powersOf(m);
  const coins = m.lying.length - lying.length;
  const points = (side: 0 | 1) => `${TIMES[m.multiplier[side]]!}   stars ${lit(m.stars[side])}/5`;
  return [
    score,
    line(m.half ? "Second half" : "First half", clock(m.time), m.time <= 15 && m.time ? "bad" : ""),
    line("Your points", points(0), m.multiplier[0] ? "good" : ""),
    line("Theirs", points(1), m.multiplier[1] ? "bad" : ""),
    ...(m.practice || !v.money
      ? []
      : [line("Money", `${credits(v.money.picked)} of ${credits(v.money.pool)}`, v.money.picked >= v.money.pool ? "good" : "")]),
    ...(coins ? [line("Coins out", String(coins))] : []),
    ...(m.working ? [el("div", m.workingMine ? "good" : "bad", `${m.workingMine ? "Yours" : "Theirs"}: ${m.working}`)] : []),
    ...lying.map((t, i) => el("div", "good", `${i + 1} ${t.name}`)),
    ...(hurt.length || theirs.length ? [el("div", "", "Least energy:")] : []),
    // The two worst of yours, and what a man carried off now would lose for good.
    ...hurt
      .slice(0, 2)
      .flatMap((p) => [
        line(p.place, percent(p.energy / FULL), p.energy * 4 < FULL ? "bad" : ""),
        ...(p.loses ? [el("div", "bad", `Off now: loses ${p.loses} for good`)] : []),
      ]),
    ...theirs.slice(0, 1).map((p) => {
      const worst = line(p.place, percent(p.energy / FULL));
      worst.className += " them";
      return worst;
    }),
  ];
}

const matchPanel: PagePanel<SpeedballViews> = {
  id: "match",
  title: "Match",
  draw(root, views, size, tools) {
    const b = box(root, "match");
    const m = views.known ? views.match : null;
    if (drewAlready(b, m ? [m, views.pitch, art.key, views.money] : [views.known], size)) return;
    if (!m) {
      b.replaceChildren(el("p", "", views.known ? "Start a match to see the pitch." : "These panels need the US version."));
      return;
    }
    let canvas = b.querySelector<HTMLCanvasElement>("canvas");
    let side = b.querySelector<HTMLElement>(".side");
    if (!canvas || !side) {
      canvas = el("canvas");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", "The whole pitch with both sides and the ball");
      side = el("div", "side");
      b.replaceChildren(canvas, side);
    }
    const dpr = window.devicePixelRatio || 1;
    // The whole pitch in the height there is, and never more than half a narrow page's width.
    const k = Math.min((size.height * dpr) / PITCH.height, (size.width * dpr * 0.5) / PITCH.width);
    const [w, h] = [Math.floor(PITCH.width * k), Math.floor(PITCH.height * k)];
    if (canvas.width !== w || canvas.height !== h) {
      [canvas.width, canvas.height] = [w, h];
      canvas.style.width = `${w / dpr}px`;
      canvas.style.height = `${h / dpr}px`;
    }
    const ctx = canvas.getContext("2d");
    if (ctx) drawPitch(ctx, m, pitchArt(views.pitch, tools), k);
    side.replaceChildren(...matchLines(views));
  },
};

const TABS = { gym: "Training", market: "Trade" };
const compare = look.wrap<SpeedballViews>(
  comparePanel<SpeedballCompare>({ tab: (view) => TABS[view.kind], title: "Before and after", noDim: true }),
);

export const pagePanels: PagePanels<SpeedballViews> = {
  oneScreenTabs: {},
  observe: async (context) => new SpeedballObserver(context),
  style: STYLE + look.css,
  panels: [squadPanel, nextPanel, matchPanel, seasonPanel, marketPanel, figuresPanel].map((p) => look.wrap(p)),
  // While the player chooses what to train in the gym, or a man on the market.
  temporary: (views) => (views.compare ? compare : null),
  follow: (views) => pageFor(views),
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
  quick: { label: "Squad", panel: "squad", key: "n" },
};
