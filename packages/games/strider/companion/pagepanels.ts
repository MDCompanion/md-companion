import type { PagePanels, PagePanel, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, base64ToBytes, recallArtPicture, decodeArtMap } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, foldRows, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { type Guardian, powerUps, REACH, thingName } from "../parts.ts";
import { observer, type Shown, type StriderView } from "../panels.ts";
import { look } from "./panelstyle.ts";

const style = `
.st-info{display:flex;flex-direction:column;align-items:center;gap:calc(var(--mm)*2);height:100%;overflow:auto;font-size:calc(var(--mm)*4.5)}
.st-info h3{color:#ffae56;margin:0;font-size:calc(var(--mm)*5)}
.st-info .values{display:grid;grid-template-columns:auto auto;gap:calc(var(--mm)*2);font-variant-numeric:tabular-nums}
.st-info b{color:#ffbc70;text-align:right}
.st-info .bars{display:flex;width:85%;gap:calc(var(--mm)*0.5)}
.st-info i{background:#333b51;flex:1;height:calc(var(--mm)*4)}
.st-info i.full{background:#54ed97}
.st-info i.last{background:#ff766b}
.st-foe{display:flex;flex-direction:column;gap:calc(var(--mm)*1);width:100%;box-sizing:border-box;font-size:calc(var(--mm)*5.2);line-height:1.15}
.st-foe .st-line{display:flex;justify-content:space-between;gap:calc(var(--mm)*2)}
.st-team{display:grid;grid-template-columns:1fr 1fr;gap:calc(.6*var(--mm)) calc(2*var(--mm));white-space:nowrap}
.st-foe .bars{width:100%}
.st-foe i.foe{background:#ff766b}
.st-foe.st-info{overflow:visible;height:auto}
.st-tap{min-height:max(40px,calc(12*var(--mm)));padding:0 calc(3*var(--mm));font:inherit;font-size:calc(5.2*var(--mm));color:#ffbc70;background:#2b1a14;border:2px solid #ffae56;border-radius:4px;cursor:pointer}
.st-tap[aria-pressed=true]{color:#5dff8a;border-color:#5dff8a}
.st-map{display:flex;flex-direction:column;height:100%}
.st-words{flex:none;padding-top:calc(1.2*var(--mm));font-size:calc(5.2*var(--mm));line-height:1.15;color:#ffbc70}
.st-taps{display:flex;gap:calc(2*var(--mm))}.st-taps button{flex:1;white-space:nowrap}
.st-key{display:grid;grid-template-columns:1fr 1fr;gap:calc(.4*var(--mm)) calc(2*var(--mm));padding-top:calc(1*var(--mm))}
.st-key span{white-space:nowrap}
.st-key b{display:inline-block;min-width:1.35em;margin-right:.35em;text-align:center;font-weight:bold;border-radius:1em}
.st-power{display:flex;flex-direction:column;gap:calc(1*var(--mm));font-size:calc(5.2*var(--mm));line-height:1.08;color:#ffbc70}
.st-now{display:grid;grid-template-columns:1fr auto;column-gap:calc(3*var(--mm))}
.st-now>:nth-child(even){text-align:right}
.st-shelf{display:grid;grid-template-columns:1fr 1fr;gap:calc(1.4*var(--mm)) calc(2*var(--mm))}
.st-thing{display:flex;align-items:center;gap:calc(1.2*var(--mm));min-width:0;white-space:nowrap}
.st-art{flex:none;display:flex;justify-content:center;width:calc(11*var(--mm))}.st-art canvas{display:block;image-rendering:pixelated}
.st-gain{color:#5dff8a}.st-plain{color:#e8e8e8}
`;
type Status = NonNullable<StriderView["status"]>;
export function figures(v: Status) {
  return [
    ["Health", v.health + " / " + v.max],
    ["Spare lives", v.spare],
    ["Time", v.time],
    ["Score", v.score],
  ];
}
const GUARDIANS: Record<Guardian["id"], { name: string; how: string }> = {
  strongman: { name: "Strongman", how: "After each blow wait until it moves again: a blow while it reels does not count." },
  ouroboros: { name: "Ouroboros", how: "Climb its back and cut the red front that stands up at the head. Nothing else counts." },
  gorilla: { name: "Mecha Pon", how: "Its head and chest count, and every blow does: stay close and keep cutting." },
  kuniang: { name: "Kuniang", how: "Each fighter has its own strength: finish one before you turn to the next." },
  core: { name: "Gravity core", how: "Only the big machine counts, not the balls that fly round it." },
  lago: { name: "Lago", how: "Only the top of its neck counts: cut there from a jump or from its back." },
  master: { name: "Grandmaster", how: "Only the figure itself counts, not what it sends at you." },
};
const blows = (n: number) => (n === 1 ? "1 blow" : n + " blows");
/** The guardians on the screen: name, blows left, a bar, and after a tap how it is beaten. */
function foes(v: Status, shown: Shown, tools?: PanelTools): HTMLElement {
  const box = el("div", "st-info st-foe");
  // A team of fighters: two to a line, so that all of them and the words fit.
  const team = v.guardians.length > 1;
  if (team) {
    const names = el("div", "st-team");
    for (const [i, g] of v.guardians.entries()) names.append(el("span", "", `${GUARDIANS[g.id].name} ${i + 1}: ${g.left} of ${g.all}`));
    box.append(names);
  }
  for (const g of team ? [] : v.guardians) {
    const line = el("div", "st-line");
    line.append(el("span", "", GUARDIANS[g.id].name), el("b", "", blows(g.left) + " of " + g.all));
    const bars = el("div", "bars");
    for (let i = 0; i < g.all; i++) bars.append(el("i", i < g.left ? "foe" : ""));
    box.append(line, bars);
  }
  const tap = el("button", "st-tap", shown.how ? "Hide how" : "How to beat it");
  tap.type = "button";
  tap.setAttribute("aria-pressed", String(shown.how));
  tap.onclick = () => tools?.act({ how: !shown.how } satisfies Partial<Shown>);
  if (shown.how) box.append(el("div", "st-how", GUARDIANS[v.guardians[0]!.id].how));
  box.append(tap);
  return box;
}
const foeStamp = (v: Status, shown: Shown) => v.guardians.length > 0 && [shown.how, v.guardians.map((g) => [g.id, g.left, g.all])];
const status: PagePanel<StriderView> = {
  id: "status",
  title: "Status",
  draw(root, { status: v, shown }, size, tools) {
    let box = root.querySelector<HTMLElement>(".st-info");
    if (!box) {
      box = el("div", "st-info");
      root.replaceChildren(box);
    }
    if (drewAlready(box, v ? [v.stage, v.phase, figures(v), foeStamp(v, shown)] : null, size)) return;
    box.replaceChildren(el("h3", "", v ? "Stage " + v.stage + "-" + v.phase : "Start a game."));
    if (!v) return;
    const bars = el("div", "bars");
    for (let i = 0; i < v.max; i++) bars.append(el("i", i < v.health ? (v.health === 1 ? "last" : "full") : ""));
    const grid = el("div", "values");
    for (const [label, n] of figures(v)) grid.append(el("span", "", label), el("b", "", n));
    box.append(bars, grid);
    if (v.guardians.length) box.append(foes(v, shown, tools));
  },
};

const pictures = new Map<string, HTMLCanvasElement>();
/** A pick-up as the game draws it, one canvas dot a game dot, or null before the game has shown its art. */
function picture(view: StriderView, kind: number): HTMLCanvasElement | null {
  const text = view.pictures[kind];
  if (!text) return null;
  let canvas = pictures.get(text);
  if (!canvas) {
    const [width, height, dots] = text.split(",");
    const rgb = base64ToBytes(dots!);
    if (!rgb) return null;
    canvas = el("canvas");
    [canvas.width, canvas.height] = [Number(width), Number(height)];
    const ctx = canvas.getContext("2d")!;
    for (let i = 0; i < rgb.length; i += 3) {
      if (!rgb[i] && !rgb[i + 1] && !rgb[i + 2]) continue;
      ctx.fillStyle = `#${[0, 1, 2].map((k) => rgb[i + k]!.toString(16).padStart(2, "0")).join("")}`;
      ctx.fillRect((i / 3) % canvas.width, Math.floor(i / 3 / canvas.width), 1, 1);
    }
    if (pictures.size > 60) pictures.clear();
    pictures.set(text, canvas);
  }
  return canvas;
}

/** The lines at the top of the page: the sword, the robots and what runs out. */
export function nowLines(v: Status): [string, string][] {
  const robots = v.panther ? `Panther ${v.panther} s` : v.robots === 1 ? "1 robot" : v.robots ? `${v.robots} robots` : "No robot";
  return [
    [v.blows ? `Sword reach ${REACH.long}, then ${REACH.now}` : `Sword reach ${REACH.now}`, v.blows ? `${blows(v.blows)} left` : robots],
    [v.blows ? robots : v.safe ? `Safe ${v.safe} s` : `Health ${v.health} of ${v.max}`, `Next life at ${v.nextLife}`],
  ];
}
const powers: PagePanel<StriderView> = {
  id: "powers",
  title: "Power-ups",
  draw(root, view, size) {
    const v = view.status;
    let box = root.querySelector<HTMLElement>(".st-power");
    if (!box) {
      box = el("div", "st-power");
      root.replaceChildren(box);
    }
    const all = v ? powerUps(v, Number(v.spare)) : [];
    if (drewAlready(box, v ? [nowLines(v), all, view.pictures] : null, size)) return;
    if (!v) {
      box.replaceChildren(el("div", "", "Start a game to see pick-up effects."));
      return;
    }
    const now = el("div", "st-now");
    for (const [a, b] of nowLines(v)) now.append(el("span", "", a), el("span", "", b));
    const shelf = el("div", "st-shelf");
    for (const p of all) {
      const thing = el("div", "st-thing");
      const art = el("span", "st-art");
      const drawn = picture(view, p.kind);
      if (drawn) {
        const own = el("canvas");
        [own.width, own.height] = [drawn.width, drawn.height];
        own.getContext("2d")!.drawImage(drawn, 0, 0);
        const k = Math.min(11 / drawn.width, 14 / drawn.height);
        own.style.cssText = `width:calc(${drawn.width * k} * var(--mm));height:calc(${drawn.height * k} * var(--mm))`;
        art.append(own);
      }
      const words = el("div");
      const change = p.good ? "st-gain" : "st-plain";
      words.append(el("div", "", p.name), el("div", change, p.gives), el("div", change, p.more));
      thing.append(art, words);
      shelf.append(thing);
    }
    box.replaceChildren(now, shelf);
  },
};
export function marks(o: ArtOverlayContext, v: Status) {
  const a = o.toCanvas(v.screenX, v.screenY),
    b = o.toCanvas(v.screenX + 320, v.screenY + 224);
  const c = o.ctx;
  c.strokeStyle = "white";
  c.lineWidth = 1.5 * o.dpr;
  c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  const player = o.toCanvas(v.x, v.y);
  // Hiryu: a ring, so that he shows on dark and light land and does not hide it.
  for (const [ink, wide] of [
    ["#000000", 8],
    ["#ffe25b", 4],
  ] as const) {
    c.beginPath();
    c.arc(player.x, player.y, 14 * o.dpr, 0, 2 * Math.PI);
    c.strokeStyle = ink;
    c.lineWidth = wide * o.dpr;
    c.stroke();
  }
}
const LETTERS = "ABCDEFGH";
const [WAY, THING_INK, HIDDEN] = ["#5dff8a", "#ffe25b", "#8adcff"];
/** What the page marks once asked, each with its letter, colour and words. */
export function told(v: Status): { letter: string; colour: string; text: string; x: number; y: number }[] {
  return [
    ...v.ways.map((w) => ({ letter: String(w.to), colour: WAY, text: `Way on to ${v.stage}-${w.to}`, x: w.x, y: w.y })),
    ...v.things.map((t, i) => ({
      letter: LETTERS[i % LETTERS.length]!,
      colour: t.hidden ? HIDDEN : THING_INK,
      text: thingName(t.kind) + (t.hidden ? ", unseen" : ""),
      x: t.x,
      y: t.y,
    })),
  ];
}
function drawTold(o: ArtOverlayContext, v: Status, letter: number) {
  const px = letter * o.dpr;
  const { ctx } = o;
  for (const t of told(v)) {
    const p = o.mark(t.x, t.y, 0.75 * px);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 0.72 * px, 0, 2 * Math.PI);
    ctx.fillStyle = t.colour;
    ctx.fill();
    ctx.lineWidth = 2 * o.dpr;
    ctx.strokeStyle = "#000000";
    ctx.stroke();
    ctx.font = `bold ${Math.round(px)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    ctx.fillText(t.letter, p.x, p.y);
  }
}
/** Stage dots across the page when the part opens round Hiryu: a little under three screens. */
const ACROSS = 900;
/** The marks' letters, in layout units. */
const LETTER = 5.2;

function fillWords(words: HTMLElement, view: StriderView, v: Status, s: ReturnType<typeof mapState>, folds: boolean, tools?: PanelTools) {
  const all = view.shown.marks ? told(v) : [];
  const said = JSON.stringify([view.shown, s.whole, folds, all.map((t) => [t.letter, t.text]), v.stage, v.phase, foeStamp(v, view.shown)]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  const taps = el("div", "st-taps");
  const tap = (text: string, pressed: boolean, press: () => void) => {
    const b = el("button", "st-tap", text);
    b.type = "button";
    b.setAttribute("aria-pressed", String(pressed));
    b.onclick = press;
    taps.append(b);
  };
  tap(view.shown.marks ? "Hide finds and ways" : "Show finds and ways", view.shown.marks, () =>
    tools?.act({ marks: !view.shown.marks } satisfies Partial<Shown>),
  );
  // Laid in rows, the part is on the page whole as it is.
  if (!folds)
    tap(s.whole ? "Near me" : "Whole map", false, () => {
      s.whole = !s.whole;
      s.controller.zoomTo(s.whole ? "all" : "default");
      tools?.redraw();
    });
  words.replaceChildren(taps);
  if (view.shown.marks) {
    const key = el("div", "st-key");
    for (const t of all) {
      const mark = el("b", "", t.letter);
      mark.style.background = t.colour;
      mark.style.color = "#000000";
      const line = el("span");
      line.append(mark, t.text);
      key.append(line);
    }
    if (!v.things.length) key.append(el("span", "", "No pick-up left here"));
    words.append(key);
    if (v.things.some((t) => t.hidden)) words.append(el("div", "", "Unseen: cut the air there and it appears."));
  }
  if (v.guardians.length) words.append(foes(v, view.shown, tools));
}
function mapState() {
  const canvas = el("canvas");
  const picture = null as HTMLCanvasElement | null;
  return { canvas, controller: new ArtMapCanvas(canvas, "fit"), mode: "", key: "", loading: "", whole: false, picture };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof mapState>>();
const map: PagePanel<StriderView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const v = view.status,
      key = view.art;
    if (!v || !key) {
      root.replaceChildren(el("div", "st-empty", v ? "Drawing the stage…" : "Start a game."));
      return;
    }
    const s = maps.get(root) ?? mapState();
    maps.set(root, s);
    if (s.key !== key) {
      const bytes = recallArtPicture(key);
      if (bytes) {
        s.picture = artMapCanvas(bytes);
        s.key = key;
      } else if (tools?.store && view.stored && s.loading !== key) {
        s.loading = key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading === key && data && decodeArtMap(data)?.key === key) {
              s.picture = artMapCanvas(data);
              s.key = key;
              tools.redraw();
            }
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!s.picture || s.key !== key) {
      root.replaceChildren(el("div", "st-empty", "Loading the stage…"));
      return;
    }
    const { width: mapW, height: mapH } = s.picture;
    const room = (words: HTMLElement) => Math.max(1, size.height - words.offsetHeight);
    let words = root.querySelector<HTMLElement>(".st-words") ?? el("div", "st-words");
    // A long low part is laid in rows, all of it; any other opens round Hiryu, large enough to read.
    const near = size.width / ACROSS;
    // Measured without the words a tap adds, so that a tap never lays the page out anew.
    const high = Math.max(1, size.height - 14 * size.mm);
    const folds = foldRows(mapW, mapH, size.width, high, "fit") !== null;
    const small = near < Math.min(size.width / mapW, high / mapH);
    const mode = folds || small ? "fit" : near;
    if (s.mode !== `${key}/${mode}` || !root.contains(s.canvas)) {
      // A canvas of its own for each view: two views on one would both answer a drag.
      s.canvas = el("canvas");
      // A block, or the line's descent under an inline canvas spills past the panel.
      s.canvas.style.display = "block";
      s.controller = new ArtMapCanvas(s.canvas, mode);
      s.mode = `${key}/${mode}`;
      s.whole = false;
      const box = el("div", "st-map");
      words = el("div", "st-words");
      box.append(s.canvas, words);
      root.replaceChildren(box);
    }
    fillWords(words, view, v, s, folds || small, tools);
    s.controller.update({
      areaKey: key,
      picture: s.picture,
      viewW: size.width,
      viewH: room(words),
      target: { x: v.x, y: v.y },
      holdMs: 4000,
      fold: true,
      overlay: (o) => {
        marks(o, v);
        if (view.shown.marks) drawTold(o, v, LETTER * size.mm);
      },
    });
  },
};
export const pagePanels: PagePanels<StriderView> = {
  first: "map",
  oneScreenTabs: {},
  style: look.css + style,
  observe: async (c) => observer(c.store, c.rom),
  panels: [status, map, powers].map((p) => look.wrap(p)),
  margin: look.wrap(status),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
};
