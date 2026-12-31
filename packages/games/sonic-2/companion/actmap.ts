// The Map page: the act in the game's own art, large round the player, or whole and folded into rows, with
// the rings, monitors, star posts and the end on it; what is easily missed after one tap.
import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, base64ToBytes, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext, type Point } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { type Fold, fold, foldedSize, foldPoint } from "../../shared/foldedmap.ts";
import { type ActMap, CHUNK, type Mark, signAt } from "../act.ts";
import type { PanelView } from "./pagepanels.ts";

/** Pixels of the act across the page as it opens: under four screens. */
const ACROSS = 1200;
/** The marks' letters, in layout units. */
const LETTER = 5;
/** Shrunk once well, the chunks stay clear on a page that shows the whole act. */
const SMALL = 4;
const SKY = "#002244";
const [GOLD, POST, STAGE_POST, USED, END, BREAKS, BEHIND] = ["#ffe13e", "#ffe13e", "#ff9cf0", "#8d97aa", "#5dff8a", "#ffa35c", "#66e0ff"];

/** Where a sign may go when its own place is taken: beside, above, below, then the corners. */
const SIDES = [
  [1, 0],
  [-1, 0],
  [0, -1],
  [0, 1],
  [1, -1],
  [-1, -1],
  [1, 1],
  [-1, 1],
] as const;

interface Shown {
  key: string;
  loading: string;
  atlas: HTMLCanvasElement | null;
  small: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  mode: string;
  whole: boolean;
}
const states = new WeakMap<HTMLElement, Shown>();

function shrink(atlas: HTMLCanvasElement): HTMLCanvasElement {
  let from = atlas;
  for (let k = 2; k <= SMALL; k *= 2) {
    const to = el("canvas");
    to.width = atlas.width / k;
    to.height = atlas.height / k;
    const ctx = to.getContext("2d")!;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(from, 0, 0, from.width, from.height, 0, 0, to.width, to.height);
    from = to;
  }
  return from;
}

/** The pieces of the act on the page: one, or the rows it is folded into. */
function pieces(m: ActMap, f: Fold | null): { x: number; y: number; w: number; h: number }[] {
  if (!f) return [{ x: 0, y: 0, w: m.width, h: m.height }];
  return Array.from({ length: f.pieces }, (_, n) => {
    const [x, y] = f.columns ? [0, n * f.height] : [n * f.width, 0];
    return { x, y, w: Math.min(f.width, m.width - x), h: Math.min(f.height, m.height - y) };
  });
}

function drawLand(o: ArtOverlayContext, s: Shown, m: ActMap, chunks: Uint8Array, f: Fold | null): void {
  const { ctx } = o;
  const scale = o.scale * o.dpr;
  const [from, shrunk] = scale < 0.5 ? [s.small!, SMALL] : [s.atlas!, 1];
  const [right, bottom] = [o.viewW * o.dpr, o.viewH * o.dpr];
  ctx.imageSmoothingEnabled = scale % 1 !== 0;
  for (const p of pieces(m, f)) {
    const corner = f ? foldPoint(f, p.x, p.y) : { x: p.x, y: p.y };
    const at = o.toCanvas(corner.x, corner.y);
    const [x0, y0] = [Math.round(at.x), Math.round(at.y)];
    const [x1, y1] = [Math.round(at.x + p.w * scale), Math.round(at.y + p.h * scale)];
    if (x1 <= 0 || y1 <= 0 || x0 >= right || y0 >= bottom) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
    ctx.fillStyle = SKY;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // Places in the act, chunk by chunk; each side on a whole pixel, so that no seam shows.
    const [left, top] = [m.left + p.x, m.top + p.y];
    const px = (x: number) => Math.round(at.x + (x - left) * scale);
    const py = (y: number) => Math.round(at.y + (y - top) * scale);
    for (let row = Math.floor(top / CHUNK); row * CHUNK < top + p.h; row++) {
      const [y, next] = [py(row * CHUNK), py((row + 1) * CHUNK)];
      if (next <= 0 || y >= bottom) continue;
      for (let column = Math.floor(left / CHUNK); column * CHUNK < left + p.w; column++) {
        const id = chunks[(row & 15) * 128 + (column & 127)]!;
        const [x, end] = [px(column * CHUNK), px((column + 1) * CHUNK)];
        if (!id || end <= 0 || x >= right) continue;
        const side = CHUNK / shrunk;
        ctx.drawImage(from, (id & 15) * side, (id >> 4) * side, side, side, x, y, end - x, next - y);
      }
    }
    if (m.water !== null && m.water < top + p.h) {
      const y = Math.max(y0, py(m.water));
      ctx.fillStyle = "rgba(40,130,255,.3)";
      ctx.fillRect(x0, y, x1 - x0, y1 - y);
      ctx.fillStyle = "#9ad4ff";
      ctx.fillRect(x0, y, x1 - x0, Math.max(2, Math.round(2 * scale)));
    }
    ctx.restore();
  }
}

/** What the page marks: everything, or without the easily missed until it is asked for. */
export const inSight = (list: readonly Mark[], secrets: boolean): Mark[] => list.filter((m) => secrets || !m.secret);

function drawMarks(o: ArtOverlayContext, s: Shown, m: ActMap, f: Fold | null, secrets: boolean, hunting: boolean, unit: number): void {
  const { ctx, dpr } = o;
  const place = (x: number, y: number): Point => {
    const [ax, ay] = [Math.max(0, Math.min(m.width - 1, x - m.left)), Math.max(0, Math.min(m.height - 1, y - m.top))];
    const p = f ? foldPoint(f, ax, ay) : { x: ax, y: ay };
    return o.toCanvas(p.x, p.y);
  };
  const [right, bottom] = [o.viewW * dpr, o.viewH * dpr];
  const near = (p: Point) => p.x > -60 * dpr && p.y > -60 * dpr && p.x < right + 60 * dpr && p.y < bottom + 60 * dpr;
  const scale = o.scale * dpr;
  // Large enough to read near the player; smaller where the whole act is on the page.
  const letter = Math.round(LETTER * unit * dpr * (scale < 0.5 ? 0.7 : 1));
  const dots = (list: readonly number[], edge: string) => {
    const r = Math.max(2 * dpr, 6 * scale);
    for (let i = 0; i < list.length; i += 2) {
      const p = place(list[i]!, list[i + 1]!);
      if (!near(p)) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = GOLD;
      ctx.fill();
      if (r < 4 && edge === "#3a2600") continue;
      ctx.lineWidth = Math.max(1, r / 3);
      ctx.strokeStyle = edge;
      ctx.stroke();
    }
  };
  dots(m.rings, "#3a2600");
  if (secrets) dots(m.behind, BEHIND);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${letter}px system-ui, sans-serif`;
  const sign = (p: Point, words: string, fill: string) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 0.72 * letter, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = "#000000";
    ctx.stroke();
    ctx.fillStyle = "#000000";
    ctx.fillText(words, p.x, p.y);
  };
  // Signs that would cover each other stand side by side, those that matter most in their own places.
  const taken: { x: number; y: number; r: number }[] = [];
  const free = (p: Point, r: number): Point => {
    const clear = (at: Point) => taken.every((t) => Math.abs(t.x - at.x) >= t.r + r || Math.abs(t.y - at.y) >= t.r + r);
    let at = p;
    for (let away = 1; !clear(at) && away < 24; away++)
      for (const [x, y] of SIDES) {
        at = { x: p.x + (x * away * r) / 3, y: p.y + (y * away * r) / 3 };
        if (clear(at)) break;
      }
    taken.push({ ...at, r });
    return at;
  };
  const order = ["breaks", "post", "end", "monitor"];
  for (const mark of inSight(m.marks, secrets).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
    const p = place(mark.x, mark.y);
    if (!near(p)) continue;
    if (mark.kind === "monitor") {
      const side = 16 * Math.max(1, Math.round(letter / 16));
      const edge = Math.max(2, Math.round(3 * dpr));
      const at = free(p, side / 2 + edge);
      const [x, y] = [Math.round(at.x - side / 2), Math.round(at.y - side / 2)];
      ctx.fillStyle = mark.behind ? BEHIND : mark.secret ? END : "#ffffff";
      ctx.fillRect(x - edge, y - edge, side + 2 * edge, side + 2 * edge);
      const [sx, sy] = signAt(mark.n);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(s.atlas!, sx, sy, 16, 16, x, y, side, side);
    } else if (mark.kind === "post") sign(free(p, 0.8 * letter), String(mark.n), mark.used ? USED : secrets && hunting ? STAGE_POST : POST);
    else if (mark.kind === "breaks") {
      // Many in some acts: small where the whole act is shown, and under the other signs.
      if (scale >= 0.5) sign(p, "!", BREAKS);
      else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 0.3 * letter, 0, 2 * Math.PI);
        ctx.fillStyle = BREAKS;
        ctx.fill();
        ctx.lineWidth = 2 * dpr;
        ctx.strokeStyle = "#000000";
        ctx.stroke();
      }
    } else {
      const [w, h] = [2.4 * letter, 1.2 * letter];
      const [x, y] = [Math.max(0, Math.min(right - w, p.x - w / 2)), p.y - h];
      taken.push({ x: x + w / 2, y: y + h / 2, r: h });
      ctx.fillStyle = "#000000";
      ctx.fillRect(x - 2 * dpr, y - 2 * dpr, w + 4 * dpr, h + 4 * dpr);
      ctx.fillStyle = END;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#000000";
      ctx.fillText("END", x + w / 2, y + h / 2);
    }
  }
  // The console's picture, cut where a row of the page ends.
  ctx.strokeStyle = "#ff9cb5";
  ctx.lineWidth = 2 * Math.max(1, Math.round(dpr));
  for (let x = Math.max(m.left, m.view.x), end = Math.min(m.left + m.width, m.view.x + 320); x < end; ) {
    const stop = f && !f.columns ? Math.min(end, m.left + (Math.floor((x - m.left) / f.width) + 1) * f.width) : end;
    const [a, y0] = [place(x, m.view.y), Math.min(m.view.y + 224, m.top + m.height) - Math.max(m.top, m.view.y)];
    ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round((stop - x) * scale), Math.round(y0 * scale));
    x = stop;
  }
  if (!o.target) return;
  // The player: a ring, so that nothing under it is lost.
  const p = o.toCanvas(o.target.x, o.target.y);
  for (const [colour, width] of [
    ["#00153a", 8],
    ["#ffffff", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 0.6 * letter, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

/** The key: what each sign means, and after the tap what else is there. */
export function keyOf(m: ActMap, secrets: boolean, hunting: boolean): { sign: string; colour: string; text: string }[] {
  const posts = m.marks.filter((k) => k.kind === "post");
  const out = [{ sign: "", colour: GOLD, text: "Ring" }];
  if (posts.length) out.push({ sign: "1", colour: POST, text: "Star post" });
  if (!secrets) return out;
  const open = posts.some((k) => !k.used);
  if (open && hunting) out[1] = { sign: "1", colour: STAGE_POST, text: "With 50 rings: special stage" };
  if (m.behind.length || m.marks.some((k) => k.behind)) out.push({ sign: "", colour: BEHIND, text: "Behind the scenery" });
  if (m.marks.some((k) => k.kind === "breaks")) out.push({ sign: "!", colour: BREAKS, text: "Breaks under a jump" });
  return out;
}

function fillWords(words: HTMLElement, m: ActMap, s: Shown, secrets: boolean, hunting: boolean, tools?: PanelTools): void {
  const key = keyOf(m, secrets, hunting);
  const said = JSON.stringify([key, s.whole, secrets]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  let taps = words.querySelector<HTMLElement>(".s2-taps");
  if (!taps) {
    // The buttons stay the same elements, so that a pad or a finger on one keeps it.
    taps = el("div", "s2-taps");
    const button = (press: () => void) => {
      const b = el("button", "s2-tap");
      b.type = "button";
      b.onclick = press;
      return b;
    };
    taps.append(
      button(() => {
        s.whole = !s.whole;
        tools?.redraw();
      }),
      button(() => tools?.act({ show: "secrets" })),
    );
    words.append(taps, el("div", "s2-key"));
  }
  const [first, second] = [...taps.children] as HTMLElement[];
  first!.textContent = s.whole ? "Near me" : "Whole map";
  second!.textContent = secrets ? "Hide secrets" : "Show secrets";
  second!.setAttribute("aria-pressed", String(secrets));
  words.querySelector(".s2-key")!.replaceChildren(
    ...key.map((k) => {
      const mark = el("b", k.sign ? "" : "dot", k.sign);
      mark.style.background = k.colour;
      const line = el("span");
      line.append(mark, el("span", "", k.text));
      return line;
    }),
  );
}

function loadArt(s: Shown, view: PanelView, tools?: PanelTools): void {
  const { art } = view;
  if (!art || s.key === art) return;
  const take = (bytes: Uint8Array) => {
    s.atlas = artMapCanvas(bytes);
    s.small = s.atlas && shrink(s.atlas);
    s.key = art;
    s.mode = "";
  };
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

export const mapPanel: PagePanel<PanelView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size: PanelSize, tools) {
    const { act, map: m } = view;
    const s: Shown = states.get(root) ?? { key: "", loading: "", atlas: null, small: null, map: null, mode: "", whole: false };
    states.set(root, s);
    loadArt(s, view, tools);
    if (!act || !m || !s.atlas || s.key !== view.art) {
      let box = root.querySelector<HTMLElement>(".s2-run");
      if (!box || box.classList.contains("s2-act")) root.replaceChildren((box = el("div", "s2-run")));
      const text = !act ? (view.stage ? "The special stage has no map" : "Play in one-player mode") : act.title;
      if (box.textContent !== text) box.replaceChildren(el("h3", "", text));
      s.mode = "";
      return;
    }
    let box = root.querySelector<HTMLElement>(".s2-act");
    if (!box) {
      box = el("div", "s2-run s2-act");
      box.append(el("div", "s2-top"), el("div", "s2-room"), el("div", "s2-words"));
      root.replaceChildren(box);
      s.mode = "";
    }
    const [top, room, words] = [...box.children] as HTMLElement[];
    const lying = (m.rings.length + m.behind.length) / 2;
    const said = JSON.stringify([act.title, act.air, lying]);
    if (top!.dataset.said !== said) {
      top!.dataset.said = said;
      const low = act.air !== null && act.air <= 10;
      const right = act.air !== null ? (low ? "Low air " : "Air ") + act.air + " s" : `${lying} rings left`;
      top!.replaceChildren(el("h3", "", act.title), el("span", act.air === null ? "" : low ? "air low" : "air", right));
    }
    const hunting = !!view.hunt && view.hunt.emeralds.some((e) => !e);
    fillWords(words!, m, s, view.shown.secrets, hunting, tools);
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height - top!.offsetHeight - words!.offsetHeight);
    // Folded for the room without the longer key, so that a tap on a button does not lay the act out anew.
    const f = s.whole ? fold(m.width, m.height, width, Math.max(1, size.height - 28 * size.mm)) : null;
    // The whole act is fitted anew when the words above or below take more room or less.
    const mode = `${s.key}/${f ? `${f.pieces}/${width}x${height}` : "near"}/${m.width}x${m.height}`;
    if (s.mode !== mode || !s.map) {
      s.mode = mode;
      s.map = new ArtMapCanvas(el("canvas"), f ? "fit" : width / ACROSS);
      s.map.canvas.style.display = "block";
      room!.replaceChildren(s.map.canvas);
    }
    const [mapW, mapH] = f ? foldedSize(f) : [m.width, m.height];
    const at = { x: Math.max(0, Math.min(m.width, m.x - m.left)), y: Math.max(0, Math.min(m.height, m.y - m.top)) };
    const chunks = base64ToBytes(m.chunks)!;
    s.map.update({
      areaKey: mode,
      picture: { width: mapW, height: mapH },
      viewW: width,
      viewH: height,
      target: f ? foldPoint(f, at.x, at.y) : at,
      holdMs: 4000,
      glideMs: f ? 0 : 150,
      overlay: (o) => {
        drawLand(o, s, m, chunks, f);
        drawMarks(o, s, m, f, view.shown.secrets, hunting, size.mm);
      },
    });
  },
};
