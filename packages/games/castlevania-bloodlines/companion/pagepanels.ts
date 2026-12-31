// Status, Map, Weapons and Hunters. Status also fills the bar beside the picture, and comes forward with a
// guardian; the map shows the whole part of the stage; Hunters comes forward at the choice. What a player may
// want to find alone (what candles and walls hold, how a guardian is beaten) shows only after a tap.
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { comparePanel, type CompareTable } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { fold, type Fold, folded, foldPoint } from "../../shared/foldedmap.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { BEATEN, type Guardian, HUNTERS, hunterTable, SPECIALS, weaponTable } from "../facts.ts";
import { METER } from "../gamestyle.ts";
import { type Mark, observer, type PanelView, type Shown, type Sign, SIGNS } from "../map.ts";
import type { Status } from "../status.ts";
import { look } from "./panelstyle.ts";

const css = `
.cv { display:grid; align-content:start; gap:.32em; font-size:calc(4.6 * var(--mm)); line-height:1.34; }
.cv h3 { margin:0 0 .15em; color:#e5c691; font-size:1.25em; line-height:1.4; }
.cv .stat { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 .65em; justify-content:space-between; }
.cv b { font-variant-numeric:tabular-nums; }
.cv .meter { --fill:#e16a60; --empty:#58606c; display:grid; grid-template-columns:repeat(20,1fr); gap:3px; height:.56em; }
.cv .meter i { background:var(--fill); }
.cv .meter i.empty { background:transparent; box-shadow:inset 0 0 0 1px var(--empty); }
.cv.narrow { gap:.32em; }
.cv.narrow .stat { flex-direction:column; }
.cv.narrow .meter { gap:1px; }
.cv .foe .meter { height:.9em; }
.cv .hits { display:flex; flex-wrap:wrap; gap:0 1.2em; }
.cv-map { display:flex; flex-direction:column; height:100%; }
.cv-line { flex:none; display:flex; justify-content:space-between; gap:calc(2 * var(--mm)); height:calc(7 * var(--mm)); font-size:calc(5 * var(--mm)); white-space:nowrap; }
.cv-words { flex:none; font-size:calc(5 * var(--mm)); line-height:1.15; }
.cv-taps { display:flex; gap:calc(2 * var(--mm)); padding-top:calc(1.2 * var(--mm)); }
.cv-tap { flex:1; min-height:max(40px, calc(11 * var(--mm))); font:inherit; font-size:calc(5 * var(--mm)); color:#e5c691; background:#1c1a10; border:2px solid #e5c691; border-radius:4px; cursor:pointer; white-space:nowrap; }
.cv-key { display:flex; flex-wrap:wrap; gap:calc(.4 * var(--mm)) calc(3 * var(--mm)); padding-top:var(--mm); }
.cv-key span { white-space:nowrap; }
.cv-key b { display:inline-block; min-width:1.35em; margin-right:.35em; text-align:center; border-radius:1em; color:#000; background:#ffe25b; }
`;

export function rows(s: Status): [string, string, number?][] {
  return [
    ["Stage", s.stage + "-" + s.area],
    ["Health", s.health + " / 80", Math.ceil(s.health / 4)],
    ["Enemy", s.enemy + " / 20", s.enemy],
    ["Special", s.special],
    ["Jewels", String(s.jewels)],
    ["Lives", String(s.lives)],
    ["Score", String(s.score)],
  ];
}

function meter(lit: number, of: number): HTMLElement {
  const box = el("div", "meter");
  for (let i = 0; i < 20; i++) box.append(el("i", i < Math.ceil((lit * 20) / of) ? "" : "empty"));
  return box;
}

/** A row of buttons under a page. */
function tapRow(taps: [text: string, pressed: boolean, press: () => void][]): HTMLElement {
  const row = el("div", "cv-taps");
  for (const [text, pressed, press] of taps) {
    const b = el("button", "cv-tap", text);
    b.type = "button";
    b.setAttribute("aria-pressed", String(pressed));
    b.onclick = press;
    row.append(b);
  }
  return row;
}

/** What still fells a guardian: blows of the weapon in hand, hits of the special carried. */
export function hits(g: Guardian, view: PanelView): string[] {
  const { hunter, special } = view.arms;
  const name = SPECIALS[special]?.name ?? "";
  const out: string[] = [];
  if (g.blows) out.push(`${HUNTERS[hunter]!.weapon}: ${g.blows}`);
  if (g.throws) out.push(`${name}: ${g.throws}`);
  if (g.strongThrows) out.push(`Strong: ${g.strongThrows}`);
  return out;
}
function foe(g: Guardian, view: PanelView): HTMLElement {
  const box = el("div", "foe");
  const line = el("div", "stat");
  line.append(el("span", "", g.name), el("b", "", `${g.left} / ${g.all}`));
  box.append(line, meter(g.left, g.all));
  const left = hits(g, view);
  if (left.length) {
    const row = el("div", "hits");
    row.append(el("span", "", "Hits left"), ...left.map((words) => el("span", "", words)));
    box.append(row);
  }
  return box;
}

/** The lines that give way to a guardian. */
const WAIT = new Set(["Stage", "Enemy", "Score"]);

const statusPanel: PagePanel<PanelView> = {
  id: "status",
  title: "Status",
  draw(root, view, size, tools) {
    let box = root.querySelector<HTMLElement>(".cv");
    if (!box) {
      box = el("div", "cv");
      root.replaceChildren(box);
    }
    const { status, guardians: foes, shown } = view;
    if (drewAlready(box, [status, foes, view.arms, shown.beaten], size)) return;
    const narrow = size.width / size.mm < 55;
    box.classList.toggle("narrow", narrow);
    const told = foes.length > 0 && !narrow && shown.beaten;
    box.replaceChildren();
    if (!told) box.append(el("h3", "", status.on ? status.character : "Outside a stage"));
    if (!status.on) return;
    // With a guardian there, its own lines stand first and those that can wait give way.
    box.append(...foes.map((g) => foe(g, view)));
    if (foes.length && !narrow) {
      const how = foes.map((g) => BEATEN[g.id]).filter((words) => words !== undefined);
      if (shown.beaten) box.append(...[...new Set(how)].map((words) => el("div", "how", words)));
      box.append(
        tapRow([
          [
            shown.beaten ? "Hide how" : "How to beat it",
            shown.beaten,
            () => tools?.act({ beaten: !shown.beaten } satisfies Partial<Shown>),
          ],
        ]),
      );
    }
    for (const [name, value, bars] of rows(status)) {
      if (foes.length && !narrow && (WAIT.has(name) || (told && name === "Special"))) continue;
      const line = el("div", "stat");
      line.append(el("span", "", name), el("b", "", value));
      box.append(line);
      if (bars !== undefined) box.append(meter(bars, 20));
    }
  },
};

/** The signs' letters, in layout units. */
const LETTER = 5;
/** Dots across the page when the map opens round the hunter: a little over two screens. */
const ACROSS = 760;
const SEAM = "#5a4a30";
/** A picture larger than this is halved for the whole view, which shows it far smaller still. */
const LARGE = 3_000_000;
const WAYS = new Set<Sign>([">", "S", "J", "E"]);
const colour = (sign: Sign) => (WAYS.has(sign) ? "#5dff8a" : "#ffe25b");
type Place = (x: number, y: number) => { x: number; y: number };

function drawMarks(o: ArtOverlayContext, all: readonly Mark[], place: Place, letter: number) {
  const { ctx } = o;
  const px = letter * o.dpr;
  const edge = 0.75 * px;
  for (const m of all) {
    const at = place(m.x, m.y);
    const to = o.toCanvas(at.x, at.y);
    if (to.x < -edge || to.y < -edge || to.x > o.viewW * o.dpr + edge || to.y > o.viewH * o.dpr + edge) continue;
    // A sign at the map's rim is kept whole on the page.
    const x = Math.max(edge, Math.min(o.viewW * o.dpr - edge, to.x));
    const y = Math.max(edge, Math.min(o.viewH * o.dpr - edge, to.y));
    ctx.beginPath();
    ctx.arc(x, y, 0.72 * px, 0, 2 * Math.PI);
    ctx.fillStyle = colour(m.sign);
    ctx.fill();
    ctx.lineWidth = (m.wall ? 4 : 2) * o.dpr;
    ctx.strokeStyle = m.wall ? "#ff6b5e" : "#000000";
    ctx.stroke();
    ctx.font = `bold ${Math.round(px * (m.sign.length > 1 ? 0.8 : 1))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    ctx.fillText(m.sign, x, y);
  }
}
/** `k` is the scale of the picture shown: 1, or a half for the whole view of a large part. */
function drawHunter(o: ArtOverlayContext, view: PanelView, place: Place, k: number) {
  const { ctx } = o;
  const at = view.at!;
  const p = place(at.x, at.y);
  const own = o.toCanvas(p.x, p.y);
  // The console's screen under the status window, from the hunter's own piece of a folded map.
  const wide = o.toCanvas(p.x + 320 * k, p.y + 192 * k);
  const [w, h] = [wide.x - own.x, wide.y - own.y];
  ctx.lineWidth = 1.5 * o.dpr;
  ctx.strokeStyle = "#ffffff";
  ctx.strokeRect(own.x - ((at.x - at.screenX) / 320) * w, own.y - ((at.y - at.screenY - 32) / 192) * h, w, h);
  // A ring, so that the hunter shows on dark and light ground and is not hidden.
  for (const [ink, line] of [
    ["#000000", 8],
    ["#ffce39", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(own.x, own.y, 14 * o.dpr, 0, 2 * Math.PI);
    ctx.strokeStyle = ink;
    ctx.lineWidth = line * o.dpr;
    ctx.stroke();
  }
}

interface MapState {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** The picture as the whole view lays it: rows of a long part, columns of a tall one, and its scale. */
  sheet: { canvas: HTMLCanvasElement; fold: Fold; k: number } | null;
  whole: boolean;
  map: ArtMapCanvas | null;
}
const maps = new WeakMap<HTMLElement, MapState>();

function sheetFor(picture: HTMLCanvasElement, width: number, height: number): NonNullable<MapState["sheet"]> {
  let from = picture;
  let k = 1;
  if (picture.width * picture.height > LARGE) {
    k = 0.5;
    from = el("canvas");
    from.width = picture.width * k;
    from.height = picture.height * k;
    from.getContext("2d")!.drawImage(picture, 0, 0, from.width, from.height);
  }
  const f = fold(from.width, from.height, width, height);
  return { canvas: folded(from, f, SEAM), fold: f, k };
}

const secretsTap = (shown: Shown, tools?: PanelTools): [string, boolean, () => void] => [
  shown.hidden ? "Hide secrets" : "Show secrets",
  shown.hidden,
  () => tools?.act({ hidden: !shown.hidden } satisfies Partial<Shown>),
];

/** What stands under the map: the buttons and, once asked, the key. */
function fillWords(words: HTMLElement, view: PanelView, s: MapState, small: boolean, tools?: PanelTools) {
  const { shown, marks } = view;
  const signs = (Object.keys(SIGNS) as Sign[]).filter((sign) => marks.some((m) => m.sign === sign));
  const walls = marks.some((m) => m.wall);
  const said = JSON.stringify([shown.hidden, s.whole, small, signs, walls]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  const taps = [secretsTap(shown, tools)];
  // A part no larger than the page is on it whole as it is.
  if (!small)
    taps.push([
      s.whole ? "Near me" : "Whole map",
      false,
      () => {
        s.whole = !s.whole;
        s.map = null;
        tools?.redraw();
      },
    ]);
  words.replaceChildren(tapRow(taps));
  if (!shown.hidden) return;
  const key = el("div", "cv-key");
  for (const sign of signs) {
    const line = el("span");
    const mark = el("b", "", sign);
    mark.style.background = colour(sign);
    line.append(mark, SIGNS[sign]);
    key.append(line);
  }
  if (walls) key.append(el("span", "", "Red ring: in a wall, strike it"));
  if (!signs.length) key.append(el("span", "", "Only jewels and points here."));
  words.append(key);
}

const say = (root: HTMLElement, words: string) => root.replaceChildren(el("div", "cv-empty", words));

const mapPanel: PagePanel<PanelView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const { at, art, status } = view;
    if (!at) {
      maps.delete(root);
      say(root, status.on ? "No map for this moving section." : "Enter a stage to see the current section.");
      return;
    }
    const s: MapState = maps.get(root) ?? { key: "", loading: "", picture: null, sheet: null, whole: false, map: null };
    maps.set(root, s);
    const take = (bytes: Uint8Array) => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.sheet = null;
      s.map = null;
    };
    if (art && s.key !== art) {
      const bytes = recallArtPicture(art);
      if (bytes) take(bytes);
      else if (tools?.store && view.stored && s.loading !== art) {
        s.loading = art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== art || !data || decodeArtMap(data)?.key !== art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!art || !s.picture || s.key !== art) {
      say(root, "Drawing the map…");
      return;
    }
    let box = root.querySelector<HTMLElement>(".cv-map");
    if (!box) {
      box = el("div", "cv-map");
      box.append(el("div", "cv-line"), el("div"), el("div", "cv-words"));
      root.replaceChildren(box);
      s.map = null;
    }
    const [line, room, words] = [...box.children] as HTMLElement[];
    const facts = [`Stage ${status.stage}-${status.area}`, `Health ${status.health}`, `Jewels ${status.jewels}`, `Lives ${status.lives}`];
    if (!drewAlready(line!, facts, size)) line!.replaceChildren(...facts.map((words) => el("span", "", words)));
    const { width: mapW, height: mapH } = s.picture;
    // The room without the words a tap adds, so that a tap never lays the page out anew.
    const high = Math.max(1, size.height - 20 * size.mm);
    const near = size.width / ACROSS;
    const small = near <= Math.min(size.width / mapW, high / mapH);
    const whole = s.whole && !small;
    if (whole && !s.sheet) s.sheet = sheetFor(s.picture, size.width, high);
    if (!s.map) {
      // A canvas of its own for each view: two views on one would both answer a drag.
      const canvas = el("canvas");
      canvas.style.display = "block";
      s.map = new ArtMapCanvas(canvas, whole || small ? "fit" : near);
      room!.replaceChildren(canvas);
    }
    fillWords(words!, view, s, small, tools);
    const sheet = whole ? s.sheet : null;
    const place: Place = (x, y) => (sheet ? foldPoint(sheet.fold, x * sheet.k, y * sheet.k) : { x, y });
    s.map.update({
      areaKey: `${art} ${whole}`,
      picture: sheet?.canvas ?? s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height - 7 * size.mm - words!.offsetHeight),
      target: place(at.x, at.y),
      baseScale: whole || small ? "fit" : near,
      holdMs: 4000,
      overlay(o) {
        if (view.shown.hidden) drawMarks(o, view.marks, place, LETTER * size.mm);
        drawHunter(o, view, place, sheet?.k ?? 1);
      },
    });
  },
};

const weapons = comparePanel<CompareTable>({ id: "weapons", title: "Weapons", tab: () => "Weapons", noDim: true });
/** The table with a row of buttons and a line under it. */
const weaponsPanel: PagePanel<PanelView> = {
  id: "weapons",
  title: "Weapons",
  draw(root, view, size, tools) {
    if (!view.status.on) return say(root, "Enter a stage to see weapons and special items.");
    const { arms, shown } = view;
    weapons.draw(root, { compare: weaponTable(arms, shown.hidden) }, { ...size, height: size.height - 13 * size.mm }, tools);
    let words = root.querySelector<HTMLElement>(".cv-words");
    if (!words) root.append((words = el("div", "cv-words")));
    if (!drewAlready(words, shown.hidden, size)) words.replaceChildren(tapRow([secretsTap(shown, tools)]));
  },
};

const hunters = comparePanel<CompareTable>({ id: "hunters", title: "Hunters", tab: () => "Hunters", noDim: true });
const huntersPanel: PagePanel<PanelView> = {
  id: "hunters",
  title: "Hunters",
  draw: (root, view, size, tools) => hunters.draw(root, { compare: hunterTable(view.hunter) }, size, tools),
};

export const pagePanels: PagePanels<PanelView> = {
  first: "map",
  oneScreenTabs: {},
  observe: async (c) => observer(c.store, c.rom, METER),
  style: css + look.css,
  panels: [statusPanel, mapPanel, weaponsPanel, huntersPanel].map((p) => look.wrap(p)),
  // The hunters at the choice, a guardian's strength in its fight, then the map again.
  follow: (v) => v.wants,
  margin: statusPanel,
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
