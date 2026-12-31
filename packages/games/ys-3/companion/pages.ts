// Ys III's Map, Foes, Rings and Goals pages. The Map lays each area out in the game's own art, a long one in
// rows and a tall one large; the rest are drawn letter by letter on a canvas in the look the panels wear.

import type { PagePanel, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { TallPen } from "../../landstalker/companion/pages.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import type { ArtOverlayContext } from "../../shared/artmappanel.ts";
import { GAIN, LOSS } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { fold, foldPoint, folded } from "../../shared/foldedmap.ts";
import type { Fold } from "../../shared/foldedmap.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { GOLD, SKY, penFor } from "../../sword-of-vermilion/companion/pages.ts";
import type { Pen } from "../../sword-of-vermilion/companion/pages.ts";
import type { FoeLine, FoesView, RingsView } from "../compare.ts";
import { QUIET } from "../companion.ts";
import type { Guide, MapView, Portrait, YsViews } from "../companion.ts";
import type { StoryView } from "../story.ts";

export const PAGES_CSS = `
.ys-page{display:flex;flex-direction:column;height:100%;gap:calc(var(--mm)*1.1);font-size:calc(var(--mm)*5);line-height:1.2;overflow:hidden}
.ys-page canvas{flex:1;min-height:0;width:100%;touch-action:none;display:block}
.ys-page .room{flex:1;min-height:0;min-width:0}
.ys-page .head{display:flex;justify-content:space-between;gap:1em;flex:none}
.ys-page .key{display:grid;grid-template-columns:1fr 1fr;gap:.15em 1em;flex:none}
.ys-page .key .all{grid-column:1 / -1}
.ys-page .key b{color:#ffe25b}
.ys-page .key .chest b{color:#5dff8a}
.ys-page .key .next{color:#5dff8a}
.ys-page .bar{display:flex;gap:calc(var(--mm)*1.5);flex:none}
.ys-page .bar button{min-height:calc(var(--mm)*12);padding:0 calc(var(--mm)*2);font:inherit;color:#fff;background:#0b3a2c;border:2px solid #ffffff;border-radius:calc(var(--mm)*1);white-space:nowrap;cursor:pointer}
.ys-page [hidden]{display:none !important}
`;

/** A button for something a tap opens or puts away, kept in the companion's record. */
function guideButton(key: keyof Guide, show: string, hide: string) {
  const button = el("button");
  button.type = "button";
  return Object.assign(button, {
    set(g: Guide, tools?: PanelTools) {
      button.textContent = g[key] ? hide : show;
      button.setAttribute("aria-pressed", String(g[key]));
      button.onclick = () => tools?.act({ guide: { [key]: !g[key] } });
    },
  });
}
type GuideButton = ReturnType<typeof guideButton>;
const START = "Start a game.";

/** A page drawn on a canvas over its row of buttons. */
function drawnPage(o: {
  id: string;
  title: string;
  buttons: () => GuideButton[];
  of(v: YsViews): unknown;
  /** False when something found no room: the letters are made smaller. */
  paint(p: Pen, v: YsViews, guide: Guide): boolean;
}): PagePanel<YsViews> {
  return {
    id: o.id,
    title: o.title,
    draw(root, views, size, tools) {
      let box = root.querySelector<HTMLElement>(`.ys-page.${o.id}`);
      if (!box) {
        box = el("div", `ys-page ${o.id}`);
        const bar = el("div", "bar");
        const buttons = o.buttons();
        bar.append(...buttons);
        bar.hidden = !buttons.length;
        box.append(el("canvas"), bar);
        root.replaceChildren(box);
      }
      const guide = views.guide ?? QUIET;
      for (const b of Array.from(box.querySelector(".bar")!.children)) (b as GuideButton).set(guide, tools);
      const shown = o.of(views);
      if (drewAlready(box, [shown, guide], size)) return;
      const plain = penFor(box, box.querySelector("canvas")!, size);
      if (!plain) return;
      for (let p: TallPen | null = TallPen.of(plain); p; p = p.smaller()) {
        p.ctx.clearRect(0, 0, p.w, p.h);
        p.y = 0;
        if (!shown) {
          p.para(START);
          return;
        }
        if (o.paint(p, views, guide)) return;
      }
    },
  };
}

const n = (v: number) => v.toLocaleString("en");

/** A foe as the game draws it, as large as whole dots allow in a box. */
function portrait(p: Pen, face: Portrait | undefined, x: number, y: number, w: number, h: number): void {
  if (!face) return;
  const k = Math.max(1, Math.floor(Math.min(w / face.width, h / face.height)));
  const left = x + Math.floor((w - k * face.width) / 2);
  const top = y + Math.floor((h - k * face.height) / 2);
  for (let i = 0; i < face.dots.length; i++) {
    const c = face.dots.charCodeAt(i) - 48;
    if (c > 0) p.fill(left + k * (i % face.width), top + k * Math.floor(i / face.width), k, k, `#${face.colours[c]}`);
  }
}

/** The guardian's strength and the fight with it, then every kind of foe here on a line of its own. */
export function drawFoes(p: Pen, v: FoesView, faces: Record<number, Portrait>): boolean {
  let fits = p.para(
    v.toNext === null ? `Level ${v.level}, the highest` : `Level ${v.level}, ${n(v.toNext)} experience to level ${v.level + 1}`,
    {
      px: p.head,
    },
  );
  p.gap(0.4);
  const falls = (harm: number | null) =>
    harm === null
      ? "Its touch ends you at once"
      : harm
        ? `Its hit costs ${harm} HP: you fall at hit ${Math.ceil(v.hp / harm)}`
        : "Its hit costs you no HP";
  if (v.guardian) {
    const g = v.guardian;
    const side = p.line * 4;
    portrait(p, faces[g.type], 0, p.y, side, side);
    const x = side + p.body * 0.6;
    const top = p.y;
    p.text(`${g.hp} / ${g.max}`, p.text("Guardian, strength ", x, p.y, GOLD), p.y);
    p.y += p.line;
    p.fill(x, p.y, p.w - x, p.body * 0.6, "#5a2020");
    p.fill(x, p.y, ((p.w - x) * g.hp) / g.max, p.body * 0.6, "#ff7a5c");
    p.y += p.line;
    const left = (by: number) => `takes ${by}: ${Math.ceil(g.hp / by)} to go`;
    fits = p.para(`A blow ${left(g.blow)}`, { x }) && fits;
    if (g.thrust > g.blow) fits = p.para(`From above it ${left(g.thrust)}`, { x }) && fits;
    fits = p.para(falls(g.harm), { x, colour: g.harm === null || g.harm * 4 >= v.hp ? LOSS : undefined }) && fits;
    p.y = Math.max(p.y, top + side) + p.body * 0.4;
  }
  if (!v.foes.length) {
    if (!v.guardian) fits = p.para("No foes here.") && fits;
    return fits;
  }
  const cells = (f: FoeLine) => [
    f.blows === null ? "none" : n(f.blows),
    f.harm === null ? "all" : n(f.harm),
    f.blows === null ? "" : n(f.experience),
    f.blows === null ? "" : n(f.gold),
    f.need === null ? "" : n(f.need),
  ];
  const heads = ["Blows", "Harm", "Exp", "Gold", "To level"];
  const rows = v.foes.map(cells);
  const picture = p.line * 1.9;
  const wide = heads.map((h, i) => Math.max(p.measure(h), ...rows.map((r) => p.measure(r[i]!))));
  const from = picture + p.measure("x9 ") + p.body * 0.4;
  const spare = (p.w - from - wide.reduce((a, b) => a + b, 0)) / heads.length;
  if (spare < p.body * 0.3) return false;
  const ends = wide.map((_, i) => from + wide.slice(0, i + 1).reduce((a, b) => a + b, 0) + spare * (i + 1));
  for (const [i, h] of heads.entries()) p.right(h, ends[i]!, p.y, GOLD);
  p.y += p.line;
  for (const [i, f] of v.foes.entries()) {
    portrait(p, faces[f.type], 0, p.y, picture, picture);
    const y = p.y + (picture - p.body) / 2;
    if (f.count > 1) p.text(`x${f.count}`, picture + p.body * 0.2, y);
    for (const [c, words] of rows[i]!.entries())
      p.right(words, ends[c]!, y, c === 1 && (f.harm === null || f.harm * 4 >= v.hp) ? LOSS : undefined);
    p.y += picture + p.body * 0.15;
  }
  p.gap(0.2);
  const ring = v.ring ? `, with the ${v.ring}` : "";
  fits =
    p.para(`Blows to beat one and HP its hit costs, with what you wear now${ring}. To level: how many bring level ${v.level + 1}.`) && fits;
  return fits && p.y <= p.h;
}

/** For a ring Adol does not have, told after a tap: what it does in a word, and where it comes from. */
const RINGS_AHEAD = [
  ["blows count twice", "Mine: a chest at the foot of the shaft, left."],
  ["hits cost half", "Town: from the old woman, for the pendant."],
  ["foes at quarter speed", "Town: from the mayor, after the ruin."],
  ["HP back for power", "Town: when you are back from the mountains."],
  ["hits cost nothing", "Castle: a chest at the top of clock tower 1."],
] as const;
export function drawRings(p: Pen, v: RingsView, guide: Guide): boolean {
  let fits = p.para(`Ring power ${v.power} of 255`, { px: p.head });
  p.gap(0.4);
  const mine = v.rings.filter((r) => r.owned || guide.rings);
  if (!mine.length) return p.para("You have no ring yet.") && fits;
  for (const r of mine) {
    fits = p.y + p.line <= p.h && fits;
    p.text(r.on ? `${r.name}, on` : r.name, 0, p.y, r.on ? GAIN : r.owned ? GOLD : SKY);
    const [does, where] = RINGS_AHEAD[v.rings.indexOf(r)]!;
    if (!r.owned) p.right(does, p.w, p.y);
    else if (r.now) p.right(`lasts ${r.now}, full ${r.full}`, p.w, p.y);
    p.y += p.line;
    fits = p.para(r.owned ? r.does : where, { x: p.body * 0.7 }) && fits;
    p.gap(0.15);
  }
  p.gap(0.1);
  return p.para("Foes give 1 power each, guardians none.") && fits;
}

export function drawGoals(p: Pen, v: StoryView, guide: Guide): boolean {
  const x = p.body * 0.7;
  let fits = p.para(v.done < v.total ? `Next, ${v.done} of ${v.total} done` : "All done", { colour: GOLD });
  fits = p.para(v.aim, { px: p.head }) && fits;
  p.gap(0.3);
  if (v.done < v.total) {
    if (!guide.how) fits = p.para("Tap Show how for the way there and what to do.", { x }) && fits;
    else {
      if (v.way) fits = p.para(v.way, { x, colour: SKY }) && fits;
      for (const line of v.how) fits = p.para(line, { x }) && fits;
    }
  }
  if (guide.missed) {
    p.gap(0.4);
    fits = p.para("Easily missed", { colour: GOLD }) && fits;
    if (!v.missed.length) fits = p.para("Nothing you can reach now.", { x }) && fits;
    // The newest first, as many as fit in letters of this size; the rest come up as these are found.
    let left = v.missed.length;
    for (const m of v.missed.toReversed()) {
      if (!p.para(`${m.name}: ${m.where}.`, { x, floor: p.h - (left > 1 ? p.line : 0) })) break;
      left--;
    }
    if (left) fits = p.para(`And ${left} more.`, { x }) && fits;
  }
  return fits;
}

/** The marks' letters, in layout units. */
const LETTER = 5;
const SEAM = "#143f30";
function marks(o: ArtOverlayContext, v: MapView, f: Fold, letter: number): void {
  const { ctx, dpr } = o;
  const r = letter * 0.72 * dpr;
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const sign = (x: number, y: number, words: string, fill: string, square: boolean) => {
    const at = foldPoint(f, Math.max(0, x), Math.max(0, y));
    const spot = o.toCanvas(at.x, at.y);
    // Whole on the page where its place is at the edge of what is shown; none for what is further off.
    const [right, foot] = [o.viewW * dpr, o.viewH * dpr];
    if (spot.x < -r || spot.y < -r || spot.x > right + r || spot.y > foot + r) return;
    const p = { x: Math.max(r + 2, Math.min(right - r - 2, spot.x)), y: Math.max(r + 2, Math.min(foot - r - 2, spot.y)) };
    ctx.beginPath();
    if (square) ctx.rect(p.x - r, p.y - r, 2 * r, 2 * r);
    else ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
    ctx.fillStyle = "#000";
    ctx.fillText(words, p.x, p.y);
  };
  for (const w of v.ways) sign(w.x, w.y, w.mark, w.next ? "#5dff8a" : w.shut ? "#ff8a7a" : "#ffe25b", false);
  for (const [i, c] of v.chests.entries()) sign(c.x, c.y, String(i + 1), c.open ? "#b8b8c4" : "#5dff8a", true);
  if (!o.target) return;
  const p = o.toCanvas(o.target.x, o.target.y);
  // Adol: a ring, so that what is under it stays in sight.
  for (const [colour, width] of [
    ["#000", 7],
    ["#ff4a3d", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, letter * 0.95 * dpr, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  fold: Fold | null;
  sheet: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  whole: boolean;
}
const states = new WeakMap<HTMLElement, Shown>();
const line = (cls: string, mark: string, words: string) => {
  const row = el("div", cls);
  row.append(el("b", "", mark), ` ${words}`);
  return row;
};

const map: PagePanel<YsViews> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, views, size, tools) {
    const v = views.map ?? null;
    const guide = views.guide ?? QUIET;
    let box = root.querySelector<HTMLElement>(".ys-page.map");
    if (!box) {
      box = el("div", "ys-page map");
      const bar = el("div", "bar");
      bar.append(guideButton("marks", "Show chests and ways", "Hide chests and ways"), guideButton("whole", "Whole map", "Large map"));
      const head = el("div", "head");
      head.append(el("b"), el("span"));
      box.append(head, el("div", "room"), el("div", "key"), bar);
      root.replaceChildren(box);
    }
    const part = (name: string) => box.querySelector<HTMLElement>(`.${name}`)!;
    const [head, room, key, bar] = [part("head"), part("room"), part("key"), part("bar")];
    const tall = !!v && v.height > 128;
    const buttons = Array.from(bar.children) as GuideButton[];
    for (const b of buttons) b.set(guide, tools);
    buttons[1]!.hidden = !tall;
    bar.hidden = !v;
    const words = JSON.stringify([v?.name, v?.dark, v?.place, v?.ways.map((w) => ({ ...w, x: 0, y: 0 })), v?.chests]);
    if (box.dataset.words !== words) {
      box.dataset.words = words;
      head.children[0]!.textContent = v?.name ?? "";
      head.children[1]!.textContent = v?.place ?? "";
      key.replaceChildren(
        ...(v?.ways ?? []).map((w) => line(w.next ? "next" : "", w.mark, w.name + (w.shut ? ", shut" : w.fall ? ", one way" : ""))),
        ...(v?.chests ?? []).map((c, i) => line("chest", String(i + 1), c.name)),
      );
      if (v?.dark) key.append(line("all", "Dark:", `choose the ${v.dark} on the Items line of EQUIPMENT.`));
      key.hidden = !key.children.length;
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, fold: null, sheet: null, map: null, whole: false };
    states.set(root, s);
    const wait = (text: string) => {
      s.map = null;
      room.replaceChildren(el("div", "", text));
    };
    if (!v) return wait(START);
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = v.art;
      s.fold = s.map = null;
    };
    if (v.art && s.key !== v.art) {
      const bytes = recallArtPicture(v.art);
      if (bytes) take(bytes);
      else if (tools?.store && v.stored && s.loading !== v.art) {
        s.loading = v.art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== v.art || !data || decodeArtMap(data)?.key !== v.art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!v.art || !s.picture || s.key !== v.art) return wait("Drawing the map...");
    const [width, height] = [Math.max(1, room.clientWidth), Math.max(1, room.clientHeight)];
    const flat = { width: s.picture.width, height: s.picture.height, pieces: 1, columns: false, gap: 0 };
    // A long area is folded into rows; the fold is chosen without the key, so that a tap does not lay it out anew.
    const f = tall ? flat : fold(s.picture.width, s.picture.height, width, Math.max(1, size.height - 22 * size.mm));
    const whole = !tall || guide.whole;
    if (!s.fold || !s.map || s.fold.pieces !== f.pieces || s.whole !== whole) {
      s.fold = f;
      s.whole = whole;
      s.sheet = folded(s.picture, f, SEAM);
      s.map = new ArtMapCanvas(el("canvas"), whole ? "fit" : { cover: 1 });
      room.replaceChildren(s.map.canvas);
    }
    s.map.update({
      // The words under the map take room from it: laid out anew then, so that nothing is cut off.
      areaKey: `${v.art}/${f.pieces}/${width}x${height}`,
      picture: s.sheet!,
      viewW: width,
      viewH: height,
      target: foldPoint(f, v.x, v.y),
      holdMs: 4000,
      overlay: (o) => marks(o, v, f, LETTER * size.mm),
    });
  },
};

export const PAGES: PagePanel<YsViews>[] = [
  map,
  drawnPage({
    id: "foes",
    title: "Foes",
    buttons: () => [],
    of: (v) => v.foes && [v.foes, Object.keys(v.portraits ?? {})],
    paint: (p, v) => drawFoes(p, v.foes!, v.portraits ?? {}),
  }),
  drawnPage({
    id: "rings",
    title: "Rings",
    buttons: () => [guideButton("rings", "Show all rings", "Hide the rest")],
    of: (v) => v.rings,
    paint: (p, v, guide) => drawRings(p, v.rings!, guide),
  }),
  drawnPage({
    id: "goals",
    title: "Goals",
    buttons: () => [guideButton("how", "Show how", "Hide how"), guideButton("missed", "Easily missed", "Hide missed")],
    of: (v) => v.story,
    paint: (p, v, guide) => drawGoals(p, v.story!, guide),
  }),
];
