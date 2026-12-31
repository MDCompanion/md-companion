import type { PagePanels, PagePanel, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import {
  ART_STORE_KEY,
  ART_SCENE_EVENT,
  artPictureFromEvent,
  recallArtPicture,
  rememberArtPicture,
  decodeArtMap,
  pictureViewFromEvent,
  screenRect,
  type PictureView,
  bytesToBase64,
  base64ToBytes,
} from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { comparePanel } from "../../shared/comparetable.ts";
import { word, level } from "../wideview.ts";

import { s16, u16, u32 } from "../../shared/bytes.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { look } from "./panelstyle.ts";
import { far, marks, puzzles, things, type Mark, type Spot, type Thing } from "./puzzles.ts";
import { carried, compare, known, pointed, shop as readShop, WEAPON, type GodsCompare, type Shop } from "./shop.ts";

// $3F48 reads four packed decimal pairs, highest address first.
function points(r: Uint8Array) {
  let score = 0;
  for (let i = 0xef87; i >= 0xef81; i -= 2) score = score * 100 + 10 * (r[i] >> 4) + (r[i] & 15);
  return score;
}
// $8534 and $85C6. Slot 17 leaves the shop. Other actions have no purchase price.
export function price(r: Uint8Array) {
  const slot = word(r, 0xeee0);
  if (slot >= 17) return null;
  const pos = slot + word(r, 0xf294);
  if (pos >= word(r, 0xf2a2)) return null;
  const id = word(r, 0x894 + pos * 2);
  return id < 0xc0 ? word(r, 0xf8c8 + 10 * id) : null;
}

export function status(r: Uint8Array) {
  const energy = word(r, 0xef3c);
  return {
    cameraX: word(r, 0xea38),
    cameraY: word(r, 0xea3a),
    level: level(r),
    score: points(r),
    carried: [0, 2, 4, 6].filter((i) => word(r, 0xf22e + i) !== 0xffff).length,
    gold: u32(r, 0xf296),
    price: price(r),
    energy: energy > 32767 ? 0 : energy,
    lives: word(r, 0xf1cc),
    x: word(r, 0xf18c) + 16,
    y: word(r, 0xf18e) + 24,
  };
}
// The repeated $22 blocks at the first climb are specific to the City.
export function cityLadders(r: Uint8Array) {
  const result: { x: number; top: number; bottom: number }[] = [];
  if (level(r) !== 1) return result;
  for (let x = 0; x < 128; x++)
    for (let y = 0; y < 64; ) {
      const top = y;
      while (y < 64 && r[0x685e + 128 * y + x] === 0x22) y++;
      if (y - top >= 3) result.push({ x: x * 32 + 16, top: top * 16, bottom: y * 16 });
      y++;
    }
  return result;
}
type View = ReturnType<typeof status> & {
  gameStyle: GameStyleView | null;
  ladders: ReturnType<typeof cityLadders>;
  shop: boolean;
  hintRevision: number;
  key: string;
  stored: boolean;
  screen: ReturnType<typeof screenRect>;
  shelf: Shop | null;
  bag: ReturnType<typeof carried>;
  compare: GodsCompare | null;
  /** The page of the shop that suits the moment, or null outside one. */
  wants: string | null;
  guide: Guide;
  spots: Spot[];
  things: Thing[];
  /** The game's own pictures of the things shown: width and height in tiles, then the tiles. */
  art: Record<number, string>;
};
/** What the map tells, each at a tap of its own and kept. */
interface Guide {
  puzzles: boolean;
  secrets: boolean;
}
const GUIDE_KEY = "gods-guide.bin";
type Asked = { guide: Guide } | { look: number };

// $18C8 and $8A1C: the picture of a thing has its number, a weapon's follow from $84 on.
export function artOf(rom: Uint8Array, id: number): string {
  const n = id >= WEAPON ? id - WEAPON + 0x84 : id;
  const frame = 0x66794 + s16(rom, 0x19d2 + n * 2);
  const at = u32(rom, frame);
  const length = u16(rom, frame + 4);
  const size = rom[frame + 12]!;
  const [w, h] = [(size >> 2) + 1, (size & 3) + 1];
  return size < 16 && length === w * h * 32 && at + length <= rom.length ? `${w}${h}${bytesToBase64(rom.subarray(at, at + length))}` : "";
}
const drawn = new Map<string, HTMLCanvasElement>();
/** A thing's picture in the colours the game last showed it in, one canvas pixel a game pixel. */
function picture(v: View, id: number): HTMLCanvasElement | null {
  const art = v.art[id];
  const colours = v.gameStyle?.palette.split(",");
  if (!art || !colours) return null;
  const key = `${id}/${v.gameStyle!.palette}`;
  const known = drawn.get(key);
  if (known) return known;
  const tiles = base64ToBytes(art.slice(2));
  if (!tiles) return null;
  const [w, h] = [Number(art[0]), Number(art[1])];
  const canvas = el("canvas");
  canvas.width = w * 8;
  canvas.height = h * 8;
  const ctx = canvas.getContext("2d")!;
  for (let x = 0; x < w * 8; x++)
    for (let y = 0; y < h * 8; y++) {
      const two = tiles[((x >> 3) * h * 8 + y) * 4 + ((x & 7) >> 1)]!;
      const colour = x & 1 ? two & 15 : two >> 4;
      if (!colour) continue;
      ctx.fillStyle = colours[colour]!;
      ctx.fillRect(x, y, 1, 1);
    }
  if (drawn.size > 200) drawn.clear();
  drawn.set(key, canvas);
  return canvas;
}
const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, v, size) {
    const box = root.querySelector<HTMLElement>(".temple") ?? el("div", "temple ledger");
    if (drewAlready(box, [v.level, v.energy, v.lives, v.score, v.gold, v.carried, v.shop, v.price], size)) return;
    box.replaceChildren();
    root.replaceChildren(box);
    if (v.shop) {
      box.append(el("strong", "", "Shop"), el("div", "", "Gold " + v.gold));
      if (v.price !== null)
        box.append(
          el("div", "", "Price " + v.price),
          el("b", "", v.price > v.gold ? "Need " + (v.price - v.gold) : "Left " + (v.gold - v.price)),
        );
      return;
    }
    if (!v.level) {
      box.textContent = "Start a level to see this.";
      return;
    }
    const meter = el("progress");
    meter.max = 24;
    meter.value = v.energy;
    box.append(
      el("strong", "", "Level " + v.level),
      el("div", "", "Energy " + v.energy + " / 24"),
      meter,
      el("div", "", "Spare lives " + v.lives),
      el("div", "", "Score " + v.score),
      el("b", "", "Gold " + v.gold),
      el("div", "", "Carried " + v.carried + " / 4"),
    );
  },
};
// Puzzle hints in our words from TheSpelunker's Genesis guide, section III and appendix IV.
export const hints = [
  [
    "Take the gold key up the ladder to the exit.",
    "Return a pot to the stores. Look for a second pot for a bonus.",
    "Save lightning for the guardian.",
  ],
  [
    "Give the thieves time to carry things to you.",
    "Bring the chalices to the ship room to reveal a key.",
    "Mend the mosaic and find the candle. Reset the levers for the cross.",
  ],
  [
    "Use the mace to reach the gold key. Bomb the traps.",
    "Get to the top at full energy for a key.",
    "Pull the right lever early. Take the vessels up with you.",
  ],
  [
    "Use the first switch twice. Search the trap room for the key.",
    "Bring all three tools to the hidden study for the alchemist’s key.",
    "Let the thief fetch the key from the spikes. Use the switch twice for the left door.",
  ],
];
const goals: PagePanel<View> = {
  id: "goals",
  title: "Goals",
  draw(root, v) {
    const box = root.querySelector<HTMLElement>(".godsGoals") ?? el("div", "temple ledger godsGoals");
    const revision = v.level + "/" + v.hintRevision;
    if (box.dataset.revision === revision) return;
    box.dataset.revision = revision;
    box.replaceChildren();
    if (box.parentElement !== root) root.replaceChildren(box);
    if (!v.level) {
      box.textContent = "Start a level to see this.";
      return;
    }

    const tips = hints[v.level - 1];
    const heading = el("strong", "", "Choose a world for a hint");
    const worlds = el("div", "godsWorlds");
    const clues = el("div", "godsClues");
    const replay = el("button", "godsGoalButton", "Show all for replay");
    replay.type = "button";
    replay.setAttribute("aria-expanded", "false");
    const buttons = tips.map((_, index) => {
      const button = el("button", "godsGoalButton", "World " + v.level + "-" + (index + 1));
      button.type = "button";
      button.setAttribute("aria-expanded", "false");
      worlds.append(button);
      return button;
    });

    const reveal = (selection: number | "all" | null) => {
      clues.replaceChildren();
      heading.hidden = worlds.hidden = selection === "all";
      for (const [index, button] of buttons.entries()) {
        button.setAttribute("aria-expanded", String(selection === index));
        if (selection === index || selection === "all")
          clues.append(el("strong", "", button.textContent!), el("div", "godsClue", tips[index]));
      }
      replay.setAttribute("aria-expanded", String(selection === "all"));
      replay.textContent = selection === "all" ? "Hide replay hints" : "Show all for replay";
    };
    buttons.forEach((button, index) => {
      button.onclick = () => reveal(button.getAttribute("aria-expanded") === "true" ? null : index);
    });
    replay.onclick = () => reveal(replay.getAttribute("aria-expanded") === "true" ? null : "all");
    box.append(heading, worlds, replay, clues);
  },
};
/** Level pixels across the map as it opens: a little under four screens of the game. */
const ACROSS = 1200;
const LETTERS = "ABCDEFGH";
const [PUZZLE, SECRET, READY, NEED] = ["#ffe25b", "#8adcff", "#5dff8a", "#ffa35c"];
interface Shown {
  viewport: ArtMapCanvas;
  pic: HTMLCanvasElement;
  key: string;
  words: HTMLElement;
  /** The whole level instead of the part round the hero. */
  whole: boolean;
  /** The mark the player tapped and which of its spots; without one, the mark nearest the hero. */
  picked: { at: readonly number[]; n: number } | null;
  /** Where the map was last drawn, to find what a tap meant. */
  view: ArtOverlayContext | null;
  hero: readonly number[];
  marks: Mark[];
}
const maps = new WeakMap<HTMLElement, Shown>();
let fetching = "";

const shownSpots = (v: View) => v.spots.filter((s) => (s.secret ? v.guide.secrets : v.guide.puzzles));
/** The spot the words are about. */
export function chosen(all: Mark[], picked: Shown["picked"], hero: readonly number[]): { mark: Mark; spot: Spot; n: number } | null {
  const near = (to: readonly number[]) =>
    all.reduce<Mark | null>((best, m) => (!best || far(m.at, to) < far(best.at, to) ? m : best), null);
  const tapped = picked && near(picked.at);
  const mark = tapped && far(tapped.at, picked.at) < 40 ? tapped : near(hero);
  if (!mark) return null;
  const n = mark === tapped ? picked!.n % mark.spots.length : 0;
  return { mark, spot: mark.spots[n]!, n };
}

function fillWords(words: HTMLElement, v: View, map: Shown, tools: PanelTools | undefined, redraw: () => void): void {
  const pick = map.marks.length ? chosen(map.marks, map.picked, [v.x, v.y]) : null;
  const say = [v.guide, map.whole, v.ladders.length > 0, pick && [pick.spot, pick.n, pick.mark.spots.length]];
  const text = JSON.stringify(say);
  if (words.dataset.said === text) return;
  words.dataset.said = text;
  // The buttons stay the same elements, so that a pad or a finger on one keeps it.
  let row = words.querySelector<HTMLElement>(".godsPick");
  if (!row) {
    row = el("div", "godsPick");
    const button = (press: () => void) => {
      const b = el("button", "godsGoalButton");
      b.type = "button";
      b.onclick = press;
      return b;
    };
    const ask = (part: keyof Guide) =>
      button(() => {
        const now = JSON.parse(row!.dataset.guide!) as Guide;
        tools?.act({ guide: { ...now, [part]: !now[part] } } satisfies Asked);
      });
    row.append(
      ask("puzzles"),
      ask("secrets"),
      button(() => {
        map.whole = !map.whole;
        redraw();
      }),
    );
    words.append(row, el("div", "godsLines"));
  }
  row.dataset.guide = JSON.stringify(v.guide);
  const [first, second, third] = [...row.children] as HTMLElement[];
  first!.textContent = v.guide.puzzles ? "Puzzles on" : "Puzzles off";
  second!.textContent = v.guide.secrets ? "Secrets on" : "Secrets off";
  first!.setAttribute("aria-pressed", String(v.guide.puzzles));
  second!.setAttribute("aria-pressed", String(v.guide.secrets));
  third!.textContent = map.whole ? "Near me" : "Whole map";
  const lines: HTMLElement[] = [];
  if (pick) {
    const { spot, mark, n } = pick;
    const head = el("div", "godsLine godsHead");
    head.append(el("span", "", spot.title), el("span", "", mark.spots.length > 1 ? `${n + 1} of ${mark.spots.length}, tap` : ""));
    lines.push(head);
    let letter = 0;
    for (const need of spot.needs) {
      const line = el("div", `godsLine ${need.ok ? "godsYes" : "godsNo"}`);
      line.append(el("span", "", `${need.at ? `${LETTERS[letter++]}  ` : ""}${need.text}`), el("span", "", need.ok ? "yes" : "not yet"));
      lines.push(line);
    }
    if (!spot.needs.length) lines.push(el("div", "godsLine", "Go past the ring, that is all."));
  } else {
    const key = el("div", "map-key");
    if (v.guide.puzzles || v.guide.secrets) key.append(el("span", "", "Nothing left to do here"));
    else {
      key.append(el("span", "godsHero", "● Hero"), el("span", "", "□ View"));
      if (v.ladders.length) key.append(el("span", "godsRung", "H Ladder"));
    }
    lines.push(key);
  }
  const list = words.querySelector(".godsLines")!;
  list.replaceChildren(...lines);
  // Room for a heading and three conditions, so that the map keeps its size from mark to mark.
  list.classList.toggle("godsFull", v.guide.puzzles || v.guide.secrets);
}

function drawGuide(o: ArtOverlayContext, v: View, map: Shown, letter: number): void {
  const { ctx, dpr } = o;
  const px = letter * dpr;
  const [right, bottom] = [o.viewW * dpr, o.viewH * dpr];
  const spot = (at: readonly number[]) => o.toCanvas(at[0]!, at[1]!);
  /** At the edge, on the way there, when the place itself is out of sight. */
  const held = (at: readonly number[]) => {
    const p = spot(at);
    return { x: Math.max(px, Math.min(right - px, p.x)), y: Math.max(px, Math.min(bottom - px, p.y)) };
  };
  if (o.scale > 0.5)
    for (const t of v.things) {
      if (!(t.secret ? v.guide.secrets : v.guide.puzzles)) continue;
      const art = picture(v, t.id);
      if (!art) continue;
      const p = spot(t.at);
      const k = Math.max(1, Math.round(o.scale * dpr * 1.6));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        art,
        p.x - (k * art.width - o.scale * dpr * art.width) / 2,
        p.y - k * art.height + o.scale * dpr * art.height,
        art.width * k,
        art.height * k,
      );
    }
  const disc = (p: { x: number; y: number }, r: number, fill: string, words = "") => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = "#000000";
    ctx.stroke();
    if (!words) return;
    ctx.font = `bold ${Math.round(px)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    ctx.fillText(words, p.x, p.y);
  };
  const line = (a: readonly number[], b: readonly number[], colour: string) => {
    const [from, to] = [spot(a), spot(b)];
    for (const [c, w] of [
      ["#000000", 7],
      [colour, 3.5],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.strokeStyle = c;
      ctx.lineWidth = w * dpr;
      ctx.stroke();
    }
  };
  const ready = (s: Spot) => s.needs.every((n) => n.ok);
  const small = o.scale > 0.5 ? 0.62 : 0.4;
  for (const m of map.marks) {
    const colour = m.spots.some(ready) ? READY : m.spots.some((s) => !s.secret) ? PUZZLE : SECRET;
    disc(spot(m.at), small * px, colour, o.scale > 0.5 ? (m.spots.length > 1 ? String(m.spots.length) : "?") : "");
  }
  const pick = chosen(map.marks, map.picked, [v.x, v.y]);
  if (!pick) return;
  const from = pick.mark.at;
  if (pick.spot.leads) line(pick.spot.to!, pick.spot.leads, READY);
  if (pick.spot.to) line(from, pick.spot.to, READY);
  for (const need of pick.spot.needs) if (need.at) line(from, need.at, NEED);
  // Beside the ring and beside each other, never one on top of another.
  const ring = spot(from);
  const taken = [{ ...ring, r: 1.15 * px }];
  const badge = (at: readonly number[], colour: string, words: string) => {
    const r = 0.8 * px;
    const p = held(at);
    const free = (q: { x: number; y: number }) => taken.every((t) => Math.hypot(t.x - q.x, t.y - q.y) >= t.r + r);
    let best = p;
    const first = Math.atan2(p.y - ring.y, p.x - ring.x);
    for (let away = 0; !free(best) && away < 6; away++)
      for (let turn = 0; turn < 12 && !free(best); turn++) {
        const angle = first + ((turn % 2 ? -1 : 1) * Math.ceil(turn / 2) * Math.PI) / 6;
        const far = (2 + away * 0.8) * px;
        const q = { x: ring.x + Math.cos(angle) * far, y: ring.y + Math.sin(angle) * far };
        if (q.x >= r && q.y >= r && q.x <= right - r && q.y <= bottom - r) best = q;
      }
    taken.push({ ...best, r });
    disc(best, r, colour, words);
  };
  let n = 0;
  for (const need of pick.spot.needs) if (need.at) badge(need.at, NEED, LETTERS[n++]!);
  if (pick.spot.to) badge(pick.spot.to, READY, "!");
  if (pick.spot.leads) badge(pick.spot.leads, READY, ">");
  for (const [c, w] of [
    ["#000000", 9],
    ["#ffffff", 5],
  ] as const) {
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, 1.05 * px, 0, 2 * Math.PI);
    ctx.strokeStyle = c;
    ctx.lineWidth = w * dpr;
    ctx.stroke();
  }
}

const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, v, size, tools) {
    if (!v.key) {
      root.textContent = v.level ? "Loading map" : "Start a level to see this.";
      maps.delete(root);
      return;
    }
    let map = maps.get(root);
    if (map?.key !== v.key || !root.querySelector("canvas")) {
      const bytes = recallArtPicture(v.key);
      if (!bytes && v.stored && tools?.store && fetching !== v.key) {
        fetching = v.key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((b) => {
            if (b && decodeArtMap(b)?.key === v.key) {
              rememberArtPicture(v.key, b);
              tools.redraw();
            }
          })
          .catch(() => {})
          .finally(() => {
            if (fetching === v.key) fetching = "";
          });
      }
      const pic = bytes && artMapCanvas(bytes);
      if (!pic) {
        root.textContent = "Loading map";
        return;
      }
      const canvas = el("canvas");
      canvas.style.display = "block";
      const words = el("div", "godsWords");
      const box = el("div", "godsMap");
      box.append(canvas, words);
      root.replaceChildren(box);
      const made: Shown = {
        key: v.key,
        pic,
        words,
        viewport: new ArtMapCanvas(canvas, size.width / ACROSS),
        whole: map?.whole ?? false,
        picked: null,
        view: null,
        hero: [0, 0],
        marks: [],
      };
      // A tap that is no drag: the mark under it, and the next of its spots at a tap on the same one.
      let down: { x: number; y: number } | null = null;
      canvas.addEventListener("pointerdown", (e) => {
        down = e.isPrimary ? { x: e.offsetX, y: e.offsetY } : null;
      });
      canvas.addEventListener("pointerup", (e) => {
        const o = made.view;
        if (!down || !o || Math.hypot(e.offsetX - down.x, e.offsetY - down.y) > 12) return;
        const reach = 6 * size.mm * o.dpr;
        let best: Mark | null = null;
        let least = reach;
        for (const m of made.marks) {
          const p = o.toCanvas(m.at[0], m.at[1]);
          const away = Math.hypot(p.x - e.offsetX * o.dpr, p.y - e.offsetY * o.dpr);
          if (away < least) [best, least] = [m, away];
        }
        const was = chosen(made.marks, made.picked, made.hero);
        made.picked = best && { at: best.at, n: was?.mark === best ? was.n + 1 : 0 };
        tools?.redraw();
      });
      map = made;
      maps.set(root, map);
    }
    const shown = map;
    shown.hero = [v.x, v.y];
    shown.marks = v.guide.puzzles || v.guide.secrets ? marks(shownSpots(v)) : [];
    fillWords(shown.words, v, shown, tools, () => tools?.redraw());
    shown.viewport.update({
      picture: shown.pic,
      areaKey: v.key,
      viewW: size.width,
      viewH: Math.max(1, size.height - shown.words.offsetHeight),
      baseScale: shown.whole ? "fit" : size.width / ACROSS,
      pixelAspect: v.screen.pixelAspect,
      target: { x: v.x, y: v.y },
      overlay: (o) => {
        shown.view = o;
        const { ctx, toCanvas, dpr } = o;
        const { x, y, width, height } = v.screen;
        const a = toCanvas(Math.max(0, x), Math.max(0, y)),
          b = toCanvas(Math.min(4096, x + width), Math.min(1024, y + height));
        ctx.lineWidth = 2 * dpr;
        ctx.strokeStyle = "white";
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        for (const ladder of v.ladders) {
          const t = toCanvas(ladder.x, ladder.top),
            b = toCanvas(ladder.x, ladder.bottom);
          ctx.strokeStyle = "#70edff";
          ctx.beginPath();
          for (const side of [-3, 3]) {
            ctx.moveTo(t.x + side * dpr, t.y);
            ctx.lineTo(b.x + side * dpr, b.y);
          }
          for (let h = t.y + 2 * dpr; h < b.y; h += 5 * dpr) {
            ctx.moveTo(t.x - 3 * dpr, h);
            ctx.lineTo(t.x + 3 * dpr, h);
          }
          ctx.stroke();
        }
        if (shown.marks.length || v.guide.puzzles || v.guide.secrets) drawGuide(o, v, shown, LETTER * size.mm);
        const pt = toCanvas(v.x, v.y);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 8 * dpr, 0, 2 * Math.PI);
        ctx.lineWidth = 3 * dpr;
        ctx.strokeStyle = "black";
        ctx.stroke();
        ctx.fillStyle = "#ffe082";
        ctx.fill();
      },
    });
  },
};
/** The marks' letters, in layout units. */
const LETTER = 4.6;

/** Room for one thing in the shop's list, and for a line under it, in layout units. */
const [OFFER, UNDER] = [11.2, 6];
/** Under the list: the gold and the weapons in hand, and what the shop does not show, in as many lines as there is room for. */
export function under(shelf: Shop, gold: number, lines: number, letters: number): string[] {
  const out: string[] = [];
  const say = (head: string, all: string[]) => {
    if (!all.length || out.length >= lines) return;
    const text = [head];
    for (const [i, one] of all.entries()) {
      const next = one + (i < all.length - 1 ? "," : "");
      if ((text.at(-1) + " " + next).length <= letters) text[text.length - 1] += ` ${next}`;
      else text.push(next);
    }
    const room = lines - out.length;
    out.push(...text.slice(0, room));
    if (text.length > room) out[out.length - 1] = `${out[out.length - 1]!.slice(0, letters - 9).replace(/,?[^,]*$/, "")} and more`;
  };
  if (shelf.hands.length) say(`Gold ${gold}, you have:`, shelf.hands);
  else if (lines > 0) out.push(`Gold ${gold}`);
  say(
    "Too dear, so not shown:",
    shelf.dear.map((d) => `${d.name} ${d.price}`),
  );
  say("No room to show:", shelf.crowded);
  return out;
}

const shopPanel: PagePanel<View> = {
  id: "shop",
  title: "Shop",
  draw(root, v, size, tools) {
    const box = root.querySelector<HTMLElement>(".godsShop") ?? el("div", "ledger godsShop");
    const colours = v.gameStyle?.palette;
    if (drewAlready(box, [v.shelf, v.bag, v.gold, colours], size)) return;
    box.replaceChildren();
    if (box.parentElement !== root) root.replaceChildren(box);
    const line = (tag: "button" | "div", id: number, name: string, right: string, does: string, kind: string) => {
      const part = el(tag, `godsThing ${kind}`);
      const holder = el("span", "godsArt");
      const art = picture(v, id);
      if (art) {
        // The one picture may stand on more than one line, so each line has a copy.
        const own = el("canvas");
        [own.width, own.height] = [art.width, art.height];
        own.getContext("2d")!.drawImage(art, 0, 0);
        const k = Math.min(9 / art.height, 9 / art.width);
        own.style.cssText = `width:calc(${art.width * k} * var(--mm));height:calc(${art.height * k} * var(--mm))`;
        holder.append(own);
      }
      const top = el("span", "godsLine");
      top.append(el("span", "", name), el("span", "", right));
      const words = el("span", "godsSays");
      words.append(top, el("span", "godsDoes", does));
      part.append(holder, words);
      return part;
    };
    if (!v.shelf) {
      if (!v.bag.length)
        box.append(el("div", "", v.level ? "You carry nothing yet. In a shop its goods stand here." : "Start a level to see this."));
      else box.append(el("strong", "", "You carry"), ...v.bag.map((t) => line("div", t.id, t.name, "", t.does, "")));
      return;
    }
    const { offers } = v.shelf;
    const rows = Math.ceil(offers.length / 2);
    const grid = el("div", "godsShelf");
    grid.style.gridTemplateRows = `repeat(${rows},auto)`;
    for (const o of offers) {
      const part = line(
        "button",
        o.id,
        o.name.replace(/^throwing /, ""),
        String(o.price),
        o.does,
        `${o.on ? "godsOn" : ""}${o.good ? " godsBetter" : ""}`,
      ) as HTMLButtonElement;
      part.type = "button";
      part.onclick = () => {
        tools?.act({ look: o.id } satisfies Asked);
        tools?.show("compare");
      };
      grid.append(part);
    }
    const lines = Math.floor((size.height / size.mm - rows * OFFER) / UNDER);
    const letters = Math.floor(size.width / size.mm / 3.5);
    box.append(grid, ...under(v.shelf, v.gold, lines, letters).map((text) => el("div", "", text)));
  },
};

const table = comparePanel<GodsCompare>({ tab: (c) => c.title, title: "Before and after" });
const beforePanel: PagePanel<View> = {
  ...table,
  draw(root, v, size, tools) {
    if (v.compare) return table.draw(root, v, size, tools);
    const box = root.querySelector<HTMLElement>(".godsShop") ?? el("div", "ledger godsShop");
    if (drewAlready(box, 0, size)) return;
    box.textContent = "Visit a shop to compare items before buying.";
    if (box.parentElement !== root) root.replaceChildren(box);
  },
};
export const pagePanels: PagePanels<View> = {
  first: "map",
  oneScreenTabs: { top: true },
  quick: { panel: "map", label: "Map", key: "n" },
  panels: [statusPanel, mapPanel, goals, shopPanel, beforePanel].map((p) => look.wrap(p)),
  // The list as the shop opens, then the thing the cursor goes to. Outside a shop the page on show stays.
  follow: (v) => v.wants,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  margin: look.wrap(statusPanel),
  style:
    look.css +
    `.map-key{display:flex;justify-content:space-evenly;align-items:center;height:calc(8 * var(--mm));font-size:calc(5 * var(--mm));color:white}
    .godsHero{color:#ffe082}.godsRung{color:#70edff}
    .godsWords{box-sizing:border-box;padding-top:calc(1.5 * var(--mm));font-size:calc(5.2 * var(--mm));line-height:1.1;color:white}
    .godsPick{display:grid;grid-template-columns:repeat(3,1fr);gap:calc(1.5 * var(--mm))}.godsPick button{white-space:nowrap}
    .godsLine{display:flex;justify-content:space-between;gap:calc(2 * var(--mm))}.godsLine>:last-child{white-space:nowrap}
    .godsFull{min-height:calc(24.2 * var(--mm))}.godsLines>.godsLine{padding-top:calc(.6 * var(--mm))}.godsWords .godsHead,.godsShop strong{color:#ffe25b}
    .godsWords .godsYes,.godsPick [aria-pressed=true]{color:#5dff8a}.godsWords .godsNo{color:#ffb27a}
    .godsShop{display:flex;flex-direction:column;gap:calc(.6 * var(--mm));font-size:calc(5.2 * var(--mm));line-height:1.05}
    .godsShelf{display:grid;grid-auto-flow:column;grid-template-columns:1fr 1fr;gap:calc(.7 * var(--mm)) calc(1.4 * var(--mm))}
    .godsThing{display:flex;align-items:center;gap:calc(.9 * var(--mm));min-width:0;box-sizing:border-box;height:calc(10.5 * var(--mm));padding:0 calc(.6 * var(--mm));font:inherit;color:inherit;text-align:left;background:none;border:2px solid transparent;border-radius:4px}
    button.godsThing{cursor:pointer}.godsThing.godsOn{border-color:#ffe25b}
    .godsArt{flex:none;width:calc(9 * var(--mm));display:flex;justify-content:center}.godsArt canvas{image-rendering:pixelated;display:block}
    .godsSays .godsLine{gap:calc(1 * var(--mm))}.godsSays{flex:1;min-width:0;white-space:nowrap}.godsDoes{display:block;color:#a9d8ff}.godsBetter .godsDoes{color:#5dff8a}
    .temple{display:grid;gap:calc(2 * var(--mm));font-size:calc(5 * var(--mm));font-variant-numeric:tabular-nums}.temple strong{color:#ffe082}.temple progress{accent-color:#eeb552;width:100%;max-width:18em}
    .godsWorlds{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9em),1fr));gap:calc(2 * var(--mm))}
    .godsGoalButton{min-height:max(40px,calc(12 * var(--mm)));font:inherit;color:inherit;background:#292b38;border:1px solid #8c8291;border-radius:4px;padding:calc(1 * var(--mm));white-space:normal;cursor:pointer}
    .godsGoalButton[aria-expanded=true]{outline:2px solid currentColor;outline-offset:-3px}
    .godsGoals [hidden]{display:none}.godsClues{display:grid;gap:calc(2 * var(--mm));overflow-wrap:anywhere}`,
  async observe({ rom, store }) {
    let area = "",
      key = "",
      stored = "",
      scene = "";
    let ladders: ReturnType<typeof cityLadders> = [];
    let gameStyle: GameStyleView | null = null,
      shop = false;
    let hintRevision = 0;
    let picture: PictureView | null = null;
    let state = status(new Uint8Array(65536));
    let last: Uint8Array | null = null;
    const kept = await store.get(GUIDE_KEY).catch(() => null);
    let guide: Guide = { puzzles: !!kept?.[0], secrets: !!kept?.[1] };
    /** The cursor as the shop opened, where it is now, whether it has moved, and a thing tapped on the list. */
    let cursor = { first: -2, at: -2, moved: false, tapped: -1 };
    /** The frame the level came back after a shop (-1 in one): its map comes forward for some seconds. */
    let left = 0;
    let now = 0;
    const knows = known(rom);
    const pictures = new Map<number, string>();
    const artFor = (ids: Iterable<number>): Record<number, string> => {
      const out: Record<number, string> = {};
      for (const id of ids) {
        if (!pictures.has(id)) pictures.set(id, artOf(rom, id));
        out[id] = pictures.get(id)!;
      }
      return out;
    };
    return {
      act(action) {
        const asked = action as Partial<{ guide: Guide; look: number }> | null;
        if (typeof asked?.look === "number") cursor.tapped = asked.look;
        if (typeof asked?.guide?.puzzles !== "boolean" || typeof asked.guide.secrets !== "boolean") return;
        guide = { puzzles: asked.guide.puzzles, secrets: asked.guide.secrets };
        void store.set(GUIDE_KEY, Uint8Array.of(Number(guide.puzzles), Number(guide.secrets))).catch(() => {});
      },
      take(frame, ram, events) {
        last = ram ?? last;
        const nextState = ram ? status(ram) : state;
        if (nextState.level !== state.level || events.some((ev) => ev.kind === "jump")) hintRevision++;
        state = nextState;
        for (const ev of events) {
          gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
          if (ev.kind === "gods_shop") shop = ev.fields.on === "1";
          picture = pictureViewFromEvent(ev) ?? picture;
          if (ev.kind === ART_SCENE_EVENT) scene = ev.fields.on === "1" ? ev.fields.key : "";
          const pic = artPictureFromEvent(ev);
          if (!pic) continue;
          area = ev.fields.areaKey;
          ladders = ram ? cityLadders(ram) : [];
          key = pic.key;
          rememberArtPicture(key, pic.bytes);
          void store
            .set(ART_STORE_KEY, pic.bytes)
            .then(() => {
              stored = pic.key;
            })
            .catch(() => {});
        }
        if (shop) left = -1;
        else if (left < 0 && scene) left = frame;
        now = frame;
        if (!shop) cursor = { first: -2, at: -2, moved: false, tapped: -1 };
        else if (ram) {
          const at = pointed(ram);
          if (cursor.first === -2) cursor.first = at;
          else if (at !== cursor.at) cursor = { ...cursor, moved: cursor.moved || at !== cursor.first, tapped: -1 };
          cursor.at = at;
        }
      },
      views() {
        const on = scene === "gods-" + state.level;
        const screen = screenRect(state.cameraX, state.cameraY, picture);
        // The bottom four window rows cover the counters, outside the playfield.
        screen.height -= 32;
        const shelf = shop && last && knows ? readShop(rom, last) : null;
        const bag = !shelf && on && last && knows ? carried(rom, last) : [];
        const thing = cursor.tapped >= 0 ? cursor.tapped : cursor.at;
        const told = on && !shop && last !== null && knows && (guide.puzzles || guide.secrets);
        const spots = told ? puzzles(rom, last!).filter((s) => (s.secret ? guide.secrets : guide.puzzles)) : [];
        const lying = told ? things(last!) : [];
        return {
          ...state,
          gameStyle,
          ladders,
          shop,
          hintRevision,
          screen,
          level: on ? state.level : 0,
          key: on && area === scene ? key : "",
          stored: !!key && stored === key,
          shelf,
          bag,
          compare: shelf && thing >= 0 ? compare(rom, last!, thing) : null,
          wants: !shelf ? (left > 0 && on && now - left < 300 ? "map" : null) : cursor.moved ? "compare" : "shop",
          guide,
          spots,
          things: lying,
          art: artFor([...(shelf?.offers ?? []), ...bag, ...lying].map((t) => t.id)),
        };
      },
    };
  },
};
