import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";
import type { PagePanel, PagePanels, PanelLogic, PanelSetup, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artPictureFromEvent,
  decodeArtMap,
  recallArtPicture,
  rememberArtPicture,
} from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { type Fold, fold, foldPoint, folded } from "../../shared/foldedmap.ts";
import { type Ground, type Point, type View, follow, ground } from "../status.ts";
import { type Arms, HARMS, JITSU, POWER_NOTE, POWER_ON, arms, moves, now } from "../weapons.ts";
const style = `
.shi{display:flex;flex-direction:column;height:100%;gap:.55em;overflow:auto;font:calc(4 * var(--mm))/1.3 system-ui;color:#e6eeff;font-variant-numeric:tabular-nums}
.shi strong{font-size:1.25em;color:#ffcd75}
.shi .row{display:flex;justify-content:space-between;gap:.3em;flex-wrap:wrap;border-bottom:1px solid #3a485d}
.shi .meter{height:.55em;background:#293344;flex:none}
.shi .meter i{display:block;height:100%;background:#7ed3c6}
.shi .key{display:flex;gap:.45em 1.2em;flex-wrap:wrap;align-items:center}
.shi .key span::before{content:"";display:inline-block;width:.6em;height:.6em;margin-right:.35em;box-sizing:border-box}
.shi .here::before{border:.1em solid white;border-radius:50%}
.shi .hurt::before{background:#ff8678}
.shi .camera::before{border:.08em solid #91a3b6}
.shi>canvas{width:100%;height:auto;min-height:0;object-fit:contain;flex:0 1 auto}
.shi.ground{gap:0;overflow:hidden;font-size:calc(5.2 * var(--mm));line-height:1.15;color:#fff}
.shi .room{flex:1;min-height:0;min-width:0}
.shi .room canvas{display:block}
.shi .words{flex:none;padding:calc(1 * var(--mm)) .3em 0}
.shi .bar{display:flex;align-items:center;justify-content:space-between;gap:.6em;min-height:calc(12 * var(--mm))}
.shi .words button{min-height:calc(11 * var(--mm));padding:0 .7em;font:inherit;font-weight:bold;color:#fff;background:#23406b;border:2px solid #9cc3ff;border-radius:.3em}
.shi .words button.on{background:#1c4a2c;border-color:#5dff8a}
.shi .signs{display:flex;flex-wrap:wrap;gap:.15em .8em;padding-top:.15em}
.shi .signs span{display:flex;align-items:center;gap:.35em}
.shi .signs i{font-style:normal;font-weight:bold;min-width:1.5em;height:1.4em;line-height:1.4em;text-align:center;color:#000;border-radius:.3em}
.shi.text{gap:0;justify-content:space-between;font-size:calc(5.2 * var(--mm));line-height:1.12;color:#fff}
.shi.text h3{margin:0;font-size:1.1em;color:#ffcd75}
.shi.text p{margin:0}
.shi .harm{display:grid;grid-template-columns:1fr auto auto;column-gap:1em}
.shi .harm>*{padding:.08em .4em}
.shi .harm .n{text-align:center;font-weight:bold}
.shi .harm .is{background:#1c4a2c;color:#fff}
.shi .jitsu{padding:.12em .4em;border-left:.25em solid transparent}
.shi.text .name{color:#ffcd75}
.shi .jitsu.is{border-color:#5dff8a;background:#1c4a2c}
.shi .jitsu em{font-style:normal;font-weight:bold;color:#ff9a8c}
`;
function box(root: HTMLElement) {
  let b = root.querySelector<HTMLElement>(".shi");
  if (!b) {
    b = el("div", "shi");
    root.replaceChildren(b);
  }
  return b;
}
const panel: PagePanel<PanelsView> = {
  id: "status",
  title: "Status",
  draw(root, { stats: s }, size) {
    const b = box(root);
    if (drewAlready(b, s, size)) return;
    if (!s) {
      b.textContent = "Waiting for a round";
      return;
    }
    function row(name: string, value: number | string) {
      const r = el("div", "row");
      r.append(el("span", "", name), el("b", "", String(value)));
      return r;
    }
    const bar = el("div", "meter"),
      fill = el("i");
    fill.style.width = (100 * s.health) / s.max + "%";
    if (4 * s.health <= s.max) fill.style.background = "#ff8678";
    bar.append(fill);
    b.replaceChildren(
      el("strong", "", "Round " + s.round),
      row("Health", s.health + " / " + s.max),
      bar,
      row("Lives left", s.lives),
      row("Shuriken", s.stars),
      row("Ninjitsu", s.magic),
    );
  },
};
/** On the horse and on the board the ground goes round and round: only the movement is drawn there. */
export function drawTrail(c: CanvasRenderingContext2D, { trail, camera }: Pick<View, "trail" | "camera">) {
  if (!camera || !trail.length) return;
  c.fillStyle = "#0c1422";
  c.fillRect(0, 0, 640, 448);
  c.strokeStyle = "#91a3b6";
  c.lineWidth = 3;
  c.strokeRect(160, 112, 320, 224);
  const x = (n: number) => n - camera.x + 160,
    y = (n: number) => n - camera.y + 112;
  c.beginPath();
  for (const p of trail) c.lineTo(x(p.x), y(p.y));
  c.lineWidth = 4;
  c.strokeStyle = PATH;
  c.stroke();
  c.fillStyle = HURT;
  for (const p of trail) if (p.hit) c.fillRect(x(p.x) - 6, y(p.y) - 6, 12, 12);
  const here = trail.at(-1)!;
  c.beginPath();
  c.arc(x(here.x), y(here.y), 9, 0, Math.PI * 2);
  c.strokeStyle = "#ffffff";
  c.stroke();
}

const PATH = "#7ed3c6";
const HURT = "#ff8678";
/** The marks' letters, in layout units: Size 4 on the handheld's second screen. */
const LETTER = 5.2;
/** Between two rows of a folded scene. */
const SEAM = "#91a3b6";
/** By what a crate holds. */
export const HOLDS: readonly { mark: string; text: string; fill: string }[] = [
  { mark: "5", text: "Shuriken", fill: "#e8e8e8" },
  { mark: "20", text: "Shuriken", fill: "#ffe25b" },
  { mark: "P", text: "Power pack", fill: "#ffa04d" },
  { mark: "UP", text: "Extra life", fill: "#5dff8a" },
  { mark: "N", text: "Ninjitsu", fill: "#6fe0ff" },
  { mark: "+4", text: "Life", fill: "#ff9ade" },
  { mark: "+", text: "Full life", fill: "#ff9ade" },
  { mark: "!", text: "Bomb", fill: "#ff6a5a" },
];
/** Where a mark may go when its own place is taken, the nearest first, in steps of a mark. */
const NEAR: readonly (readonly [number, number])[] = [-3, -2, -1, 0, 1, 2, 3]
  .flatMap((i) => [-3, -2, -1, 0, 1].map((j) => [i, j] as const))
  .sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);
const DOORS = "#ffffff";
const WAY = "#5dff8a";
export const doorMark = (to: number): string => (to ? String(to) : "E");

export interface Sign {
  mark: string;
  text: string;
  fill: string;
}
/** The key under the map: a line for each kind of mark on it. */
export function signs(g: Ground): Sign[] {
  const all: Sign[] = [];
  for (const [i, h] of HOLDS.entries()) if (g.crates.some((c) => c.holds === i) && !all.some((s) => s.text === h.text)) all.push(h);
  if (g.doors.some((d) => !d.way)) all.push({ mark: "1", text: "Door to room", fill: DOORS });
  if (g.doors.some((d) => d.way)) all.push({ mark: doorMark(g.doors.find((d) => d.way)!.to), text: "Way out", fill: WAY });
  return all;
}
export const where = (g: Ground): string => `Round ${g.round}, ${g.doors.length ? "room" : "part"} ${g.part}`;

export function marks(
  o: ArtOverlayContext,
  g: Ground,
  trail: readonly Point[],
  camera: { x: number; y: number },
  show: boolean,
  f: Fold,
  letter: number,
): void {
  const { ctx, dpr } = o;
  const spot = (x: number, y: number): { x: number; y: number } => {
    const p = foldPoint(f, x, y);
    return o.toCanvas(p.x, p.y);
  };
  const piece = (x: number, y: number): number => Math.floor(f.columns ? y / f.height : x / f.width);
  // The console's picture, in every row it reaches into.
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2 * dpr;
  const left = camera.x - g.area.left;
  const top = camera.y - g.area.top;
  for (let n = 0; n < f.pieces; n++) {
    const x0 = Math.max(left, f.columns ? 0 : n * f.width);
    const x1 = Math.min(left + 320, f.columns ? f.width : (n + 1) * f.width);
    const y0 = Math.max(top, f.columns ? n * f.height : 0);
    const y1 = Math.min(top + 224, f.columns ? (n + 1) * f.height : f.height);
    if (x1 <= x0 || y1 <= y0) continue;
    const a = spot(x0, y0);
    ctx.strokeRect(a.x, a.y, (x1 - x0) * o.scale * dpr, (y1 - y0) * o.scale * dpr);
  }
  const at = trail.map((p) => ({ x: p.x - g.area.left, y: Math.max(0, p.y - g.area.top - 24), hit: p.hit }));
  ctx.strokeStyle = PATH;
  ctx.lineWidth = 3 * dpr;
  for (let i = 1; i < at.length; i++) {
    if (piece(at[i].x, at[i].y) !== piece(at[i - 1].x, at[i - 1].y)) continue;
    const a = spot(at[i - 1].x, at[i - 1].y);
    const b = spot(at[i].x, at[i].y);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.fillStyle = HURT;
  const half = letter * 0.25 * dpr;
  for (const p of at) {
    if (!p.hit) continue;
    const a = spot(p.x, p.y);
    ctx.fillRect(a.x - half, a.y - half, 2 * half, 2 * half);
  }
  if (show) {
    ctx.font = `bold ${letter * dpr}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const placed: { x: number; y: number; w: number }[] = [];
    const sign = (x: number, y: number, mark: string, fill: string): void => {
      const p = spot(x, y);
      const w = Math.max(letter * 1.3 * dpr, ctx.measureText(mark).width + letter * 0.4 * dpr);
      const h = letter * 1.25 * dpr;
      // Crates stand in piles: a mark that would cover another goes to the nearest free place beside or above it.
      p.x = Math.max(w / 2, Math.min(ctx.canvas.width - w / 2, p.x));
      p.y = Math.max(h / 2, Math.min(ctx.canvas.height - h / 2, p.y));
      const free = NEAR.map(([i, j]) => ({ x: p.x + i * (w + 4 * dpr), y: p.y + j * (h + 4 * dpr) })).find(
        (q) =>
          q.y >= h / 2 &&
          q.y <= ctx.canvas.height - h / 2 &&
          q.x >= w / 2 &&
          q.x <= ctx.canvas.width - w / 2 &&
          !placed.some((o) => Math.abs(o.x - q.x) < (o.w + w) / 2 + 3 * dpr && Math.abs(o.y - q.y) < h + 3 * dpr),
      );
      if (free) Object.assign(p, free);
      placed.push({ x: p.x, y: p.y, w });
      ctx.fillStyle = "#000";
      ctx.fillRect(p.x - w / 2 - 2 * dpr, p.y - h / 2 - 2 * dpr, w + 4 * dpr, h + 4 * dpr);
      ctx.fillStyle = fill;
      ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
      ctx.fillStyle = "#000";
      ctx.fillText(mark, p.x, p.y);
    };
    // The doors first: they keep their places.
    for (const d of g.doors) sign(d.x, d.y, doorMark(d.to), d.way ? WAY : DOORS);
    for (const c of g.crates) sign(c.x, c.y, HOLDS[c.holds].mark, HOLDS[c.holds].fill);
  }
  if (!o.target) return;
  // The player: a ring, so that nothing under it is lost.
  const p = o.toCanvas(o.target.x, o.target.y);
  for (const [colour, width] of [
    ["#000", 7],
    ["#ff4a3d", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, letter * 0.7 * dpr, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

/** What the map's button asks for. */
export interface SwitchShow {
  show: boolean;
}
const SHOW_KEY = "crates-shown";

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  fold: Fold | null;
  sheet: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
}
const states = new WeakMap<HTMLElement, Shown>();

/** Writes into an element only when what it says has changed. */
function once(at: HTMLElement, said: unknown, fill: () => void): void {
  const text = JSON.stringify(said);
  if (at.dataset.text === text) return;
  at.dataset.text = text;
  fill();
}

function fillWords(words: HTMLElement, g: Ground, show: boolean, tools?: PanelTools): void {
  const bar = el("div", "bar");
  bar.append(el("span", "", where(g)));
  const list = signs(g);
  if (list.length) {
    const what = !g.doors.length ? "crates" : g.crates.length ? "crates and doors" : "doors";
    const button = el("button", show ? "on" : "", (show ? "Hide " : "Show ") + what);
    button.addEventListener("click", () => tools?.act({ show: !show } satisfies SwitchShow));
    bar.append(button);
  }
  words.replaceChildren(bar);
  if (!show || !list.length) return;
  const key = el("div", "signs say");
  for (const { mark, text, fill } of list) {
    const line = el("span");
    const sign = el("i", "", mark);
    sign.style.background = fill;
    line.append(sign, text);
    key.append(line);
  }
  words.append(key);
}

/** The scene's ground with the movement on it. */
function drawGround(root: HTMLElement, v: PanelsView, g: Ground, size: PanelSize, tools?: PanelTools): void {
  let box = root.querySelector<HTMLElement>(".shi.ground");
  if (!box) {
    box = el("div", "shi ground");
    box.append(el("div", "room"), el("div", "words"));
    root.replaceChildren(box);
    states.delete(root);
  }
  const room = box.querySelector<HTMLElement>(".room")!;
  const words = box.querySelector<HTMLElement>(".words")!;
  const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, fold: null, sheet: null, map: null };
  states.set(root, s);
  once(words, [v.show, where(g), signs(g)], () => fillWords(words, g, v.show, tools));
  const { art } = v;
  const take = (bytes: Uint8Array): void => {
    s.picture = artMapCanvas(bytes);
    s.key = art;
    s.fold = s.map = null;
  };
  if (art && s.key !== art) {
    const bytes = recallArtPicture(art);
    if (bytes) take(bytes);
    else if (tools?.store && v.stored && s.loading !== art) {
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
    if (!room.querySelector(".wait")) room.replaceChildren(el("div", "wait", "Drawing the map…"));
    s.map = s.fold = null;
    return;
  }
  const width = Math.max(1, size.width);
  const height = Math.max(1, size.height - words.offsetHeight);
  // Folded for the room without the key, so that a tap on the button does not lay the scene out anew.
  const f = fold(s.picture.width, s.picture.height, width, Math.max(1, size.height - 13 * size.mm));
  if (!s.fold || !s.map || s.fold.pieces !== f.pieces || !room.contains(s.map.canvas)) {
    s.fold = f;
    s.sheet = folded(s.picture, f, SEAM);
    // The scene is shown whole. A pinch or the wheel changes that until the next one.
    s.map = new ArtMapCanvas(el("canvas"), "fit");
    room.replaceChildren(s.map.canvas);
  }
  const here = v.trail.at(-1);
  s.map.update({
    areaKey: art + "/" + f.pieces,
    picture: s.sheet!,
    viewW: width,
    viewH: height,
    target: here ? foldPoint(f, here.x - g.area.left, Math.max(0, here.y - g.area.top - 24)) : null,
    holdMs: 4000,
    overlay: (o) => marks(o, g, v.trail, v.camera!, v.show, f, LETTER * size.mm),
  });
}

const trail: PagePanel<PanelsView> = {
  id: "trail",
  title: "Trail",
  ownDrags: true,
  draw(root, v, size, tools) {
    if (v.camera && v.ground) {
      drawGround(root, v, v.ground, size, tools);
      return;
    }
    if (root.querySelector(".shi.ground")) root.replaceChildren();
    const b = box(root);
    if (drewAlready(b, [v.trail, v.camera], size)) return;
    if (!v.camera) {
      b.textContent = "Start a round to see the map and your path.";
      return;
    }
    let canvas = b.querySelector("canvas");
    if (!canvas) {
      canvas = el("canvas");
      canvas.width = 640;
      canvas.height = 448;
      const key = el("div", "key");
      key.append(el("span", "here", "You"), el("span", "hurt", "Health lost"), el("span", "camera", "Console view"));
      b.replaceChildren(el("strong", "", "Movement trail"), canvas, key);
    }
    drawTrail(canvas.getContext("2d")!, v);
  },
};

const weapons: PagePanel<PanelsView> = {
  id: "weapons",
  title: "Weapons",
  draw(root, { arms: a }, size) {
    const b = box(root);
    if (drewAlready(b, a, size)) return;
    b.classList.toggle("text", a !== null);
    if (!a) {
      b.textContent = "Waiting for a round";
      return;
    }
    const table = el("div", "harm");
    table.append(el("h3", "", "Harm per hit"), el("h3", a.power ? "n" : "n is", "Plain"), el("h3", a.power ? "n is" : "n", "Power"));
    for (const h of HARMS)
      table.append(el("span", "", h.name), el("span", a.power ? "n" : "n is", h.plain), el("span", a.power ? "n is" : "n", h.power));
    const parts: HTMLElement[] = [table, el("p", "say", a.power ? POWER_ON : POWER_NOTE), el("h3", "", `Ninjitsu: ${a.magic} left`)];
    JITSU.forEach((j, i) => {
      const line = el("div", i === a.chosen ? "jitsu is" : "jitsu");
      const say = el("span", "say", j.does);
      const more = now(a, i);
      if (more) say.append(". ", el("em", "", more));
      line.append(el("span", "name", j.name + ": "), say);
      parts.push(line);
    });
    b.replaceChildren(...parts);
  },
};

const how: PagePanel<PanelsView> = {
  id: "moves",
  title: "Moves",
  draw(root, { arms: a }, size) {
    const b = box(root);
    if (drewAlready(b, a?.buttons, size)) return;
    b.classList.toggle("text", a !== null);
    if (!a) {
      b.textContent = "Waiting for a round";
      return;
    }
    b.replaceChildren(
      ...moves(a.buttons).map((m) => {
        const line = el("div", "move");
        line.append(el("span", "name", m.name + ": "), el("span", "say", m.how));
        return line;
      }),
    );
  },
};

export interface PanelsView extends View {
  ground: Ground | null;
  /** The key of the ground's picture, or "" while there is none; whether the store has it. */
  art: string;
  stored: boolean;
  /** The player has asked for the crates and doors. */
  show: boolean;
  arms: Arms | null;
  gameStyle?: GameStyleView | null;
}
export function open({ rom, kept, keep, store }: PanelSetup): PanelLogic<PanelsView> {
  const read = follow();
  let gameStyle: GameStyleView | null = null;
  let show = kept[SHOW_KEY] === true;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  return {
    event(ev) {
      if (ev.kind === ART_SCENE_EVENT) scene = ev.fields.on === "1" ? ev.fields.key : "";
      const picture = artPictureFromEvent(ev);
      if (picture) {
        built = ev.fields.areaKey;
        art = picture.key;
        rememberArtPicture(art, picture.bytes);
        void store
          ?.set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (art === picture.key) stored = picture.key;
          })
          .catch(() => {});
      }
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    act(action) {
      const to = (action as Partial<SwitchShow> | null)?.show;
      if (typeof to !== "boolean") return;
      show = to;
      keep(SHOW_KEY, to);
    },
    observe(ram, frame = 0) {
      const v = read(ram, frame);
      const g = rom && v.camera ? ground(rom, ram) : null;
      const key = g && scene === built && built === "scene " + g.scene ? art : "";
      return { ...v, ground: g, art: key, stored: key !== "" && stored === key, show, arms: arms(ram), gameStyle };
    },
  };
}
export const pagePanels: PagePanels<PanelsView> = {
  open,
  style: style + look.css,
  first: "trail",
  oneScreenTabs: {},
  panels: [panel, trail, weapons, how].map((p) => look.wrap(p)),
  margin: panel,
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
