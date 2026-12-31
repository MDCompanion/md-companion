// The Map page: the level in the game's own art, large round Aladdin, or whole and folded into rows, with what still
// lies in it; what is easily missed, the hidden things and the way out after one tap.
import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext, type Point } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { type Fold, fold, foldedSize, foldPoint } from "../../shared/foldedmap.ts";
import { FIND_IDS, type FindId, isSecret, type LevelMap, type Sign } from "../level.ts";
import type { AladdinPanelView } from "./pagepanels.ts";

/** Pixels of the level across the page as it opens: under three screens. */
const ACROSS = 860;
/** The marks' letters, in layout units. */
const LETTER = 5;
const BEHIND = "#000060";
/** Behind a picture: some of them are black. */
const GROUND = "#46587c";
const [CALL, WAY, HERE] = ["#ffa35c", "#5dff8a", "#ffffff"];
const NAMES: Record<FindId, string> = {
  apple: "Apple",
  gem: "Gem",
  heart: "Health",
  pot: "Restart pot",
  pedlar: "Pedlar",
  genie: "Genie: a bonus try",
  life: "Extra life",
  abu: "Abu's bonus game",
  flute: "Flute",
  scarab: "Scarab",
  lamp: "Lamp: clears foes",
  carpet: "Carpet: a ride on",
  spare: "4, if you have none",
};
/** In this order in the key; the plain things need no words. */
const IN_KEY: FindId[] = ["flute", "scarab", "life", "genie", "abu", "carpet", "lamp"];

interface Shown {
  key: string;
  loading: string;
  /** The level with the shelf of pictures under it; the shelf again, clear where nothing is drawn. */
  level: HTMLCanvasElement | null;
  shelf: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  mode: string;
  whole: boolean;
}
const states = new WeakMap<HTMLElement, Shown>();

/** The shelf's pictures, clear where their colour is 0. */
export function clearShelf(bytes: Uint8Array, top: number): HTMLCanvasElement | null {
  const pic = decodeArtMap(bytes);
  if (!pic || top >= pic.height) return null;
  const canvas = el("canvas");
  [canvas.width, canvas.height] = [pic.width, pic.height - top];
  const image = new ImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++)
    for (let x = 0; x < canvas.width; x++) {
      const tile = pic.grid[((y + top) >> 3) * pic.cellsX + (x >> 3)]!;
      const colour = pic.tiles[tile * 64 + (y & 7) * 8 + (x & 7)]!;
      if (!(colour & 15)) continue;
      const v = pic.cram[colour & 63]!;
      const part = (shift: number) => Math.round((((v >> shift) & 7) * 255) / 7);
      image.data.set([part(1), part(5), part(9), 255], (y * canvas.width + x) * 4);
    }
  canvas.getContext("2d")!.putImageData(image, 0, 0, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The stored picture for this view, once it is there; also for the Foes page. */
export function loadArt(s: Shown, view: AladdinPanelView, tools?: PanelTools): void {
  const { art } = view;
  if (!art || s.key === art.key) return;
  const take = (bytes: Uint8Array) => {
    s.level = artMapCanvas(bytes);
    s.shelf = clearShelf(bytes, art.top);
    s.key = art.key;
    s.mode = "";
  };
  const bytes = recallArtPicture(art.key);
  if (bytes) take(bytes);
  else if (tools?.store && art.stored && s.loading !== art.key) {
    s.loading = art.key;
    void tools.store
      .get(ART_STORE_KEY)
      .then((data) => {
        if (s.loading !== art.key || !data || decodeArtMap(data)?.key !== art.key) return;
        take(data);
        tools.redraw();
      })
      .catch(() => {
        s.loading = "";
      });
  }
}

const fresh = (): Shown => ({ key: "", loading: "", level: null, shelf: null, map: null, mode: "", whole: false });
export const artOf = (root: HTMLElement): Shown => {
  let s = states.get(root);
  if (!s) states.set(root, (s = fresh()));
  return s;
};

function drawLand(o: ArtOverlayContext, s: Shown, m: LevelMap, f: Fold | null): void {
  const { ctx } = o;
  const scale = o.scale * o.dpr;
  ctx.imageSmoothingEnabled = scale % 1 !== 0;
  for (let n = 0; n < (f?.pieces ?? 1); n++) {
    const [px, py] = f ? (f.columns ? [0, n * f.height] : [n * f.width, 0]) : [0, 0];
    const [w, h] = [Math.min(f?.width ?? m.width, m.width - px), Math.min(f?.height ?? m.height, m.height - py)];
    const corner = f ? foldPoint(f, px, py) : { x: 0, y: 0 };
    const at = o.toCanvas(corner.x, corner.y);
    // Only what is on the page is asked for: a level is up to thirty screens long.
    const from = Math.max(0, Math.floor(-at.x / scale));
    const to = Math.min(w, Math.ceil((o.viewW * o.dpr - at.x) / scale));
    if (to <= from) continue;
    ctx.fillStyle = BEHIND;
    ctx.fillRect(at.x + from * scale, at.y, (to - from) * scale, h * scale);
    ctx.drawImage(s.level!, px + from, py, to - from, h, at.x + from * scale, at.y, (to - from) * scale, h * scale);
  }
}

/** Every sign of the map that this view shows: what, where, and how it is framed. */
export function signsOf(
  m: LevelMap,
  secrets: boolean,
): { id: FindId | "call" | "statue" | "end"; x: number; y: number; hidden: boolean }[] {
  const out: ReturnType<typeof signsOf> = [];
  const each = (list: readonly number[], hidden: boolean, as?: "call") => {
    for (let i = 0; i < list.length; i += 3) {
      const id = FIND_IDS[list[i + 2]!]!;
      if (secrets || (!hidden && !isSecret(id))) out.push({ id: as ?? id, x: list[i]!, y: list[i + 1]!, hidden });
    }
  };
  each(m.things, false);
  if (!secrets) return out;
  each(m.hidden, true);
  each(m.calls, false, "call");
  for (let i = 0; i < m.statues.length; i += 2) out.push({ id: "statue", x: m.statues[i]!, y: m.statues[i + 1]!, hidden: false });
  if (m.end) out.push({ id: "end", x: m.end[0], y: m.end[1], hidden: false });
  return out;
}

function drawSigns(o: ArtOverlayContext, s: Shown, m: LevelMap, f: Fold | null, view: AladdinPanelView, unit: number): void {
  const { ctx, dpr } = o;
  const signs = view.art!.signs;
  const place = (x: number, y: number): Point => {
    const [ax, ay] = [Math.max(0, Math.min(m.width - 1, x)), Math.max(0, Math.min(m.height - 1, y))];
    const p = f ? foldPoint(f, ax, ay) : { x: ax, y: ay };
    return o.toCanvas(p.x, p.y);
  };
  const [right, bottom] = [o.viewW * dpr, o.viewH * dpr];
  const scale = o.scale * dpr;
  const letter = Math.round(LETTER * unit * dpr * (scale < 0.7 ? 0.75 : 1));
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${letter}px system-ui, sans-serif`;
  const word = (p: Point, text: string, fill: string) => {
    const [w, h] = [Math.max(1.4, 0.8 * text.length) * letter, 1.3 * letter];
    const [x, y] = [Math.max(0, Math.min(right - w, p.x - w / 2)), Math.max(0, Math.min(bottom - h, p.y - h / 2))];
    ctx.fillStyle = "#000000";
    ctx.fillRect(x - 2 * dpr, y - 2 * dpr, w + 4 * dpr, h + 4 * dpr);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#000000";
    ctx.fillText(text, x + w / 2, y + h / 2);
  };
  const rank = (id: string) => (id === "apple" ? 0 : isSecret(id as FindId) || id.length < 4 ? 2 : 1);
  const all = signsOf(m, view.shown.secrets).sort((a, b) => rank(a.id) - rank(b.id));
  for (const { id, x, y, hidden } of all) {
    const p = place(x, y);
    if (p.x < -60 * dpr || p.y < -60 * dpr || p.x > right + 60 * dpr || p.y > bottom + 60 * dpr) continue;
    if (id === "end") word(p, "END", WAY);
    else if (id === "call" || id === "statue") word(p, id === "call" ? "?" : "!", CALL);
    else {
      const from: Sign | undefined = signs[id === "spare" ? "apple" : id];
      if (!from || !s.shelf) continue;
      // As large as in the game, but never too small to know: the big ones shrink more on the whole level.
      const least = (id === "apple" || id === "gem" ? 11 : 22) * dpr;
      const k = Math.max(scale, Math.min(least / Math.min(from[2], from[3]), 1.5 * dpr));
      const [w, h] = [from[2] * k, from[3] * k];
      const [dx, dy] = [Math.round(p.x - w / 2), Math.round(p.y - h / 2)];
      if (hidden || isSecret(id)) {
        const edge = 3 * dpr;
        ctx.fillStyle = "#000000";
        ctx.fillRect(dx - 2 * edge, dy - 2 * edge, w + 4 * edge, h + 4 * edge);
        ctx.fillStyle = GROUND;
        ctx.fillRect(dx - edge, dy - edge, w + 2 * edge, h + 2 * edge);
        ctx.strokeStyle = hidden || id === "spare" ? CALL : WAY;
        ctx.lineWidth = edge;
        ctx.strokeRect(dx - edge, dy - edge, w + 2 * edge, h + 2 * edge);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(s.shelf, from[0], from[1] - view.art!.top, from[2], from[3], dx, dy, w, h);
    }
  }
  // Where a lost life starts again: a flag.
  const g = place(m.again[0], m.again[1]);
  const [pole, wide, high] = [1.7 * letter, 0.8 * letter, 0.6 * letter];
  ctx.fillStyle = "#000000";
  ctx.fillRect(g.x - 3 * dpr, g.y - pole - 2 * dpr, 6 * dpr, pole + 2 * dpr);
  ctx.fillRect(g.x - 3 * dpr, g.y - pole - 2 * dpr, wide + 6 * dpr, high + 4 * dpr);
  ctx.fillStyle = HERE;
  ctx.fillRect(g.x - dpr, g.y - pole, 2 * dpr, pole);
  ctx.fillStyle = "#ff6a5a";
  ctx.fillRect(g.x + dpr, g.y - pole, wide, high);
  if (!o.target) return;
  const p = o.toCanvas(o.target.x, o.target.y);
  for (const [colour, width] of [
    ["#000000", 9],
    [HERE, 4],
  ] as const) {
    ctx.beginPath();
    // Round his middle: his place is at his feet.
    ctx.arc(p.x, p.y - 22 * scale, Math.max(0.7 * letter, 30 * scale), 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

/** The key's words after the tap: only what this level still has. */
export function keyOf(m: LevelMap): { id: FindId | ""; sign: string; text: string }[] {
  const there = new Set(m.things.filter((_, i) => i % 3 === 2).map((n) => FIND_IDS[n]!));
  for (const [i, n] of m.hidden.entries()) if (i % 3 === 2 && FIND_IDS[n] === "life") there.add("life");
  const out: ReturnType<typeof keyOf> = [];
  if (m.calls.length) out.push({ id: "", sign: "?", text: "Touch: hidden things appear" });
  if (m.statues.length) out.push({ id: "", sign: "!", text: "Hit it: the way opens" });
  for (const id of IN_KEY) if (there.has(id)) out.push({ id, sign: "", text: NAMES[id] });
  if (there.has("spare")) out.push({ id: "spare", sign: "", text: NAMES.spare });
  return out;
}

function fillWords(words: HTMLElement, m: LevelMap, s: Shown, view: AladdinPanelView, mm: number, tools?: PanelTools): void {
  const { secrets } = view.shown;
  // The whole level has all the room there is: the key stands beside the near view.
  const key = secrets && !s.whole ? keyOf(m) : [];
  const said = JSON.stringify([key, s.whole, secrets, s.key, mm]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  let taps = words.querySelector<HTMLElement>(".al-taps");
  if (!taps) {
    // The buttons stay the same elements, so that a pad or a finger on one keeps it.
    taps = el("div", "al-taps");
    const button = (press: () => void) => {
      const b = el("button", "al-tap");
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
    words.append(taps, el("div", "al-key"));
  }
  const [first, second] = [...taps.children] as HTMLElement[];
  first!.textContent = s.whole ? "Near me" : "Whole map";
  second!.textContent = secrets ? "Hide secrets" : "Show secrets";
  second!.setAttribute("aria-pressed", String(secrets));
  words.querySelector(".al-key")!.replaceChildren(
    ...key.map((k) => {
      const line = el("span");
      const art = k.id ? picture(s, view, k.id === "spare" ? "apple" : k.id, 6 * mm, 9 * mm) : null;
      line.append(art ?? el("b", "", k.sign), el("span", "", k.text));
      return line;
    }),
  );
}

/** One picture of the shelf on a canvas of its own, as large as fits `high` by `wide` page pixels. */
export function picture(s: Shown, view: AladdinPanelView, name: string, high: number, wide: number): HTMLCanvasElement | null {
  const from = view.art?.signs[name];
  if (!from || !s.shelf || s.key !== view.art!.key) return null;
  const dpr = globalThis.devicePixelRatio || 1;
  const k = Math.min(high / from[3], wide / from[2]);
  const canvas = el("canvas");
  [canvas.width, canvas.height] = [Math.max(1, Math.round(from[2] * k * dpr)), Math.max(1, Math.round(from[3] * k * dpr))];
  canvas.style.width = `${canvas.width / dpr}px`;
  canvas.style.height = `${canvas.height / dpr}px`;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(s.shelf, from[0], from[1] - view.art!.top, from[2], from[3], 0, 0, canvas.width, canvas.height);
  return canvas;
}

export const mapPanel: PagePanel<AladdinPanelView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size: PanelSize, tools) {
    const { map: m, art } = view;
    const s = artOf(root);
    loadArt(s, view, tools);
    if (!m || !art || !s.level || s.key !== art.key) {
      let box = root.querySelector<HTMLElement>(".al");
      if (!box || box.classList.contains("al-map")) root.replaceChildren((box = el("div", "al")));
      const [head, note] = view.on
        ? [view.level, view.ride ? "No map on the straight carpet ride." : "Loading map."]
        : ["Not in a level", "Enter a level to see the map."];
      if (box.textContent !== head + note) box.replaceChildren(el("h3", "", head), el("div", "note", note));
      s.mode = "";
      return;
    }
    let box = root.querySelector<HTMLElement>(".al-map");
    if (!box) {
      box = el("div", "al al-map");
      box.append(el("div", "al-top"), el("div", "al-room"), el("div", "al-words"));
      root.replaceChildren(box);
      s.mode = "";
    }
    const [top, room, words] = [...box.children] as HTMLElement[];
    const count = (id: FindId) => m.things.filter((v, i) => i % 3 === 2 && FIND_IDS[v] === id).length;
    const some = (n: number, one: string, more: string) => (n ? `${n} ${n === 1 ? one : more}` : "");
    const left = [
      some(count("flute"), "flute", "flutes"),
      some(m.halves, "scarab half", "scarab halves"),
      `${count("gem")} gems`,
      `${count("apple")} apples`,
    ];
    const said = JSON.stringify([view.level, left]);
    if (top!.dataset.said !== said) {
      top!.dataset.said = said;
      top!.replaceChildren(el("h3", "", view.level), el("span", "", left.filter(Boolean).join(", ")));
    }
    fillWords(words!, m, s, view, size.mm, tools);
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height - top!.offsetHeight - words!.offsetHeight);
    const f = s.whole ? fold(m.width, m.height, width, height) : null;
    const mode = `${s.key}/${f ? `${f.pieces}/${width}x${height}` : "near"}`;
    if (s.mode !== mode || !s.map) {
      s.mode = mode;
      s.map = new ArtMapCanvas(el("canvas"), f ? "fit" : Math.max(width / ACROSS, Math.min(2, height / m.height)));
      s.map.canvas.style.display = "block";
      room!.replaceChildren(s.map.canvas);
    }
    const [mapW, mapH] = f ? foldedSize(f) : [m.width, m.height];
    const at = { x: Math.max(0, Math.min(m.width, m.x)), y: Math.max(0, Math.min(m.height, m.y)) };
    s.map.update({
      areaKey: mode,
      picture: { width: mapW, height: mapH },
      viewW: width,
      viewH: height,
      target: f ? foldPoint(f, at.x, at.y) : at,
      holdMs: 4000,
      glideMs: f ? 0 : 150,
      overlay: (o) => {
        drawLand(o, s, m, f);
        drawSigns(o, s, m, f, view, size.mm);
      },
    });
  },
};
