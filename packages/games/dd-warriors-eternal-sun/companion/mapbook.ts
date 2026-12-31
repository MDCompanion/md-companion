// Warriors of the Eternal Sun's map book on the Map panel: a sheet of graph paper that fills in as
// the party walks, the ground close by, the journal with its goals, the guide notes and the player's own
// pins. Browser only; what it shows is worked out in ../companion.ts.

import type { PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { PIN_LENGTH } from "../companion.ts";
import type { Book, SheetView } from "../companion.ts";
import { placeName } from "../guide.ts";
import { CELLS } from "../places.ts";
import { snapToParty } from "../../shared/snaptoparty.ts";
import {
  aheadOf,
  aheadWords,
  crawlKey,
  drawCrawl,
  headingKept,
  keepHeading,
  turnBack,
  turnFor,
  turnSheet,
  wayBack,
  WAYS,
} from "../../shared/crawlmap.ts";
import type { CrawlLook, CrawlSheet, Heading } from "../../shared/crawlmap.ts";
import { FloorMap } from "./floormap.ts";
import { LandMap } from "./landmap.ts";
import type { Place } from "./landmap.ts";
import type { LandArt } from "./landstore.ts";

/** What the page knows of the land above ground: the pictures the game has sent, and the party's own place on it in pixels. */
export interface LandNow {
  art: LandArt;
  at: Place | null;
}
/** The name the Track box keeps its choice under. */
const GAME = "dd-warriors-eternal-sun";
/** The room the map has on its page: the panel less the side column and the lines under it. */
const mapRoom = (size: PanelSize, lines = 0) => ({
  width: size.width - 33 * size.mm,
  height: size.height - (13.5 + 8.5 * lines) * size.mm,
});

/**
 * Whether the parts of the line under the sheet stand beside each other at Size 5 in the game's
 * letters (about 7.3 dots a letter, 4 a space, 3 a mark, in a letter of 6.4 mm and ten dots), with
 * a letter's width between them. Else the second goes under the first, and the map leaves room.
 */
export function onOneLine(parts: string[], size: PanelSize): boolean {
  const dots = (text: string) => [...text].reduce((n, ch) => n + (ch === " " ? 4 : /[A-Za-z0-9]/.test(ch) ? 7.3 : 3), 0);
  const dot = Math.floor((size.mm * 6.4) / 10);
  return parts.reduce((n, part) => n + dots(part) * dot, 0) + (parts.length - 1) * 10 * dot <= size.width;
}

/**
 * The colours of a floor's sheet. What was never seen is the paper, far darker than a square only
 * seen, so that nobody takes one for the other.
 */
export const FLOOR_LOOK: CrawlLook = {
  paper: "#080b10",
  line: "#1b2630",
  walked: "#486568",
  seen: "#263a40",
  layout: "#1c2a34",
  wall: "#efe4c7",
  faintWall: "#8d8a80",
  door: "#efab50",
  hidden: "#c79bf0",
  stairs: "#7fd6a2",
  pin: "#fc886a",
  party: "#ffdc62",
  letter: "#ffffff",
  way: "#ffdc62",
};

/** A floor's sheet as the shared first-person map takes it. */
export function crawlOf(sheet: SheetView, notes: Book["notes"]): CrawlSheet {
  return {
    w: sheet.w,
    h: sheet.h,
    squares: sheet.squares.map((q) => ({ x: q.x, y: q.y, how: q.how, sides: q.sides })),
    party: sheet.party,
    stairs: sheet.ways,
    pins: sheet.pins,
    letters: notes.map((n, i) => ({ x: n.x - sheet.left, y: n.y - sheet.top, text: letterOf(i) })),
  };
}

/**
 * The two things said under a floor's sheet, in few words so that they stand large on one line:
 * what stands ahead, and the way back to the stairs (how far, which way first, and the doors on it).
 */
export function crawlLines(crawl: CrawlSheet): string[] {
  if (!crawl.party || crawl.party.facing < 0) return [];
  const out = [`Ahead: ${aheadWords(aheadOf(crawl))}`];
  const way = wayBack(crawl);
  if (way && !way.steps) out.push("At the stairs");
  else if (way) {
    const doors = way.doors ? `, ${way.doors} ${way.doors === 1 ? "door" : "doors"}` : "";
    out.push(`Way back: ${way.steps} ${way.steps === 1 ? "step" : "steps"}, ${WAYS[way.first]}${doors}`);
  }
  return out;
}

export const INK = {
  paper: "#101620",
  line: "#24303c",
  walked: "#486568",
  seen: "#2c4148",
  layout: "#273845",
  wall: "#efe4c7",
  faintWall: "#8d8a80",
  door: "#efab50",
  hidden: "#c79bf0",
  way: "#7fd6a2",
  blocked: "#22303a",
  faintBlocked: "#111820",
  pin: "#fc886a",
  party: "#ffdc62",
  letter: "#ffffff",
};

/** The letter each note has on the sheet and in the list. */
export const letterOf = (i: number): string => String.fromCharCode(65 + (i % 26));

/** Draws a sheet, `s` canvas pixels a square: squares, paper lines, walls, ways out, pins, notes, party. */
export function drawSheet(ctx: CanvasRenderingContext2D, sheet: SheetView, notes: Book["notes"], s: number): void {
  const thin = Math.max(1, Math.round(s / 24));
  const thick = Math.max(2, Math.round(s / 8));
  ctx.fillStyle = INK.paper;
  ctx.fillRect(0, 0, sheet.w * s, sheet.h * s);
  for (const q of sheet.squares) {
    ctx.fillStyle = INK[q.how];
    ctx.fillRect(q.x * s, q.y * s, s, s);
    if (!q.ground) continue;
    ctx.fillStyle = q.how === "walked" ? INK.blocked : INK.faintBlocked;
    const edge = (i: number) => Math.round((i * s) / CELLS);
    for (let i = 0; i < q.ground.length; i++) {
      if (q.ground[i] !== "#") continue;
      const x = i % CELLS;
      const y = Math.floor(i / CELLS);
      ctx.fillRect(q.x * s + edge(x), q.y * s + edge(y), edge(x + 1) - edge(x), edge(y + 1) - edge(y));
    }
  }
  ctx.fillStyle = INK.line;
  for (let x = 0; x <= sheet.w; x++) ctx.fillRect(Math.min(x * s, sheet.w * s - thin), 0, thin, sheet.h * s);
  for (let y = 0; y <= sheet.h; y++) ctx.fillRect(0, Math.min(y * s, sheet.h * s - thin), sheet.w * s, thin);
  // The walked squares last: their walls lie on top of the paler ones.
  for (const q of [...sheet.squares].sort((a, b) => Number(a.how === "walked") - Number(b.how === "walked"))) {
    if (!q.sides) continue;
    for (let d = 0; d < 4; d++) {
      const side = q.sides[d];
      if (side === "o") continue;
      const x = q.x * s + (d === 1 ? s - thick : 0);
      const y = q.y * s + (d === 2 ? s - thick : 0);
      const bar = (from: number, long: number) => (d % 2 ? ctx.fillRect(x, y + from, thick, long) : ctx.fillRect(x + from, y, long, thick));
      ctx.fillStyle = q.how === "layout" ? INK.faintWall : INK.wall;
      if (side === "w") bar(0, s);
      else {
        // A door, or a wall that lets the party through, stands in the middle of the side.
        const post = Math.round(s / 4);
        bar(0, post);
        bar(s - post, post);
        ctx.fillStyle = side === "d" ? INK.door : INK.hidden;
        bar(post, s - 2 * post);
      }
    }
  }
  ctx.fillStyle = INK.way;
  for (const [x, y] of sheet.ways)
    for (let i = 0; i < 3; i++)
      ctx.fillRect(
        Math.round((x + 0.2 + 0.2 * i) * s),
        Math.round((y + 0.62 - 0.2 * i) * s),
        Math.round(s * 0.2),
        Math.round(s * (0.18 + 0.2 * i)),
      );
  ctx.font = `700 ${Math.round(s * 0.8)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = INK.letter;
  for (const [i, n] of notes.entries()) ctx.fillText(letterOf(i), (n.x - sheet.left + 0.5) * s, (n.y - sheet.top + 0.54) * s);
  // On the land's small squares a pin and the party are drawn over more than one.
  const big = sheet.w > 16 ? 1.8 : 1;
  ctx.fillStyle = INK.pin;
  for (const p of sheet.pins) {
    const at = (x: number, y: number) => [(p.x + 0.5 + x * big) * s, (p.y + 0.5 + y * big) * s] as const;
    ctx.beginPath();
    ctx.moveTo(...at(0, 0.42));
    ctx.lineTo(...at(-0.26, -0.1));
    ctx.lineTo(...at(0, -0.38));
    ctx.lineTo(...at(0.26, -0.1));
    ctx.fill();
  }
  if (!sheet.party) return;
  ctx.save();
  ctx.translate((sheet.party.x + 0.5) * s, (sheet.party.y + 0.5) * s);
  ctx.fillStyle = INK.party;
  if (sheet.party.facing < 0) {
    const half = Math.round(s * 0.35 * big);
    ctx.fillRect(-half, -half, 2 * half, 2 * half);
  } else {
    ctx.rotate((sheet.party.facing * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(0, -0.42 * s);
    ctx.lineTo(0.34 * s, 0.34 * s);
    ctx.lineTo(0, 0.18 * s);
    ctx.lineTo(-0.34 * s, 0.34 * s);
    ctx.fill();
  }
  ctx.restore();
}

/** Marks that need no typing, so that a controller can set one. */
export const PINS = ["Danger", "Treasure", "Locked", "Stairs", "Shop", "Come back"];

type Page = "sheet" | "near" | "journal" | "notes" | "pin";
interface Local {
  page: Page;
  /** The square a pin is for, by its own place in its place (not by where the sheet's window stands). */
  picked: { key: string; x: number; y: number } | null;
  draw(): void;
  /** The land's picture with its view, kept while the page is drawn again, and the Track box beside it. */
  land?: LandMap;
  track?: ReturnType<typeof snapToParty>;
  /** A floor's sheet with its closer look, kept likewise. */
  floor?: FloorMap;
  /** North up, or the way the party faces. */
  heading?: Heading;
  /** True while the land's picture is what the sheet page shows. */
  onLand?: boolean;
}
const locals = new WeakMap<HTMLElement, Local>();

/** The place shown before or after this one in the order they were first entered. */
export function placeBeside(book: Pick<Book, "places" | "sheet">, step: 1 | -1): string | null {
  const at = book.places.findIndex((p) => p.key === book.sheet?.key);
  return at < 0 ? null : (book.places[at + step]?.key ?? null);
}

/** The line under the sheet: what is on it, and what is not. */
export function footOf(sheet: SheetView): string {
  const walked = `${sheet.walked} ${sheet.walked === 1 ? "square" : "squares"} walked${sheet.key === "land" ? " above ground" : ""}.`;
  if (sheet.layer !== "full" || sheet.full) return `${walked}${sheet.full ? " Full layout shown." : ""}`;
  return `${walked} ${sheet.checked ? "The full layout shows while you are here." : "Full layout unavailable. This area is not checked yet."}`;
}

/** What a floor's sheet says of the full layout, when the player asked for it; "" otherwise. */
export function layoutNote(sheet: SheetView): string {
  if (sheet.layer !== "full") return "";
  if (sheet.full) return "Full layout shown.";
  return sheet.checked ? "The full layout shows while you are here." : "Full layout unavailable. This area is not checked yet.";
}

/** What the marks on this sheet mean: only the ones that are on it. */
export function keyOf(sheet: SheetView): string {
  const has = (test: (q: SheetView["squares"][number]) => boolean) => sheet.squares.some(test);
  const key = ["Gold: the party"];
  if (has((q) => q.sides?.includes("d") ?? false)) key.push("amber: a door");
  if (has((q) => q.sides?.includes("h") ?? false)) key.push("violet: a way through a wall");
  if (sheet.ways.length) key.push("green: stairs");
  if (has((q) => q.how === "seen")) key.push("darker: seen, not walked");
  if (sheet.pins.length) key.push("red: your pins");
  return `${key.join(", ")}.`;
}

/** The same for the land's picture. */
export function landKeyOf(sheet: SheetView): string {
  const key = ["Gold: the party", "dark: not seen yet"];
  if (sheet.ways.length) key.push("green: stairs");
  if (sheet.pins.length) key.push("red: your pins");
  return `${key.join(", ")}.`;
}

/** What the player should know about gaps in the record. */
const missing = (book: Book): HTMLElement[] => [
  ...(book.partial ? [el("small", "", "Some steps are not on record. Squares may be missing or from another walk.")] : []),
  ...(book.unread ? [el("small", "", "Part of the map could not be read. It is left as it is. New visits go in a separate record.")] : []),
];

/**
 * Draws the book into `b`. False while no game is under way: the panel then shows what it always
 * showed. `near` draws the ground close by, `nearShown` says whether there is any.
 */
export function bookPage(
  b: HTMLElement,
  book: Book,
  near: { view: unknown; draw(into: HTMLElement, room: PanelSize): void },
  size: PanelSize,
  tools?: PanelTools,
  land?: LandNow,
): boolean {
  if (!book.on) return false;
  let local = locals.get(b);
  if (!local) locals.set(b, (local = { page: "sheet", picked: null, draw() {} }));
  const my = local;
  my.draw = () => void bookPage(b, book, near, size, tools, land);
  // Between two drawings of the page the party walks on within its square: the picture follows.
  my.track ??= snapToParty(GAME, () => {
    my.land?.tracked();
    my.draw();
  });
  const track = my.track;
  my.land ??= new LandMap(() => track.on());
  // The land's picture, where there is one: asked before anything is drawn, since it comes in its own time.
  const redraw = () => (tools ? tools.redraw() : my.draw());
  my.onLand = !!land && my.land.ready(book.sheet, land.art, tools?.store, redraw);
  // Between two drawings of the page the party walks on within its square: the picture follows.
  if (my.page === "sheet" && my.onLand && land) my.land.move(book.sheet?.key === book.here ? land.at : null);
  if (my.page === "notes" && book.noteLevel === "off") my.page = "sheet";
  if (my.page === "near" && !near.view) my.page = "sheet";
  if (my.page === "pin" && my.picked?.key !== book.sheet?.key) my.page = "sheet";
  // What is being typed is not swept away by the game running on.
  const typing = b.querySelector<HTMLInputElement>("input");
  if (my.page === "pin" && typing && globalThis.document.activeElement === typing) return true;
  if (
    drewAlready(
      b,
      [my.page, my.picked, my.page === "near" ? near.view : book, !!near.view, !!tools, my.land.stamp, track.on(), my.heading],
      size,
    )
  )
    return true;

  const held = globalThis.document.activeElement as HTMLElement | null;
  const focus = held && b.contains(held) ? held.dataset.k : undefined;
  const scroll = b.scrollTop;

  const button = (k: string, text: string, press: () => void, label = text) => {
    const e = el("button", "", text);
    e.type = "button";
    e.dataset.k = k;
    e.setAttribute("aria-label", label);
    e.addEventListener("click", press);
    return e;
  };
  const turn = (page: Page) => () => {
    my.page = page;
    b.scrollTop = 0;
    my.draw();
  };
  const head = (text: string) => {
    const row = el("div", "bookhead");
    row.append(button("back", "Map", turn("sheet"), "Back to the map"), el("b", "", text));
    return row;
  };
  const part: Record<Page, () => HTMLElement[]> = {
    sheet: () => sheetPage(book, my, size, tools, button, turn, !!near.view, land),
    near: () => {
      const into = el("div");
      near.draw(into, { ...size, height: size.height - 14 * size.mm });
      return [head("Close by"), into];
    },
    journal: () => {
      const out: HTMLElement[] = [head("Journal")];
      if (book.goals.length) {
        const goals = el("section");
        for (const g of book.goals) goals.append(el("div", g.done ? "done" : "", `${g.done ? "Done: " : "To do: "}${g.text}`));
        out.push(goals);
      }
      for (const line of [...book.journal].reverse()) {
        const row = el("section", "", line.text);
        if (line.place !== "land") row.append(el("small", "", placeName(line.place)));
        out.push(row);
      }
      if (!book.journal.length) out.push(el("div", "", "Nothing has happened yet."));
      // What the map's colours mean, and how much of this place is walked.
      const { sheet } = book;
      if (sheet) {
        const crawl = sheet.key !== "land" && !my.onLand ? crawlOf(sheet, book.notes) : null;
        const key = crawl ? crawlKey(crawl, wayBack(crawl)) : my.onLand ? landKeyOf(sheet) : keyOf(sheet);
        // Below ground only what is on the sheet is explained, and nothing is counted.
        out.push(el("section", "", `The map. ${key}${crawl ? "" : ` ${footOf(sheet)}`}`));
      }
      out.push(...missing(book));
      return out;
    },
    notes: () => {
      const out: HTMLElement[] = [head(book.sheet?.title ?? "Notes")];
      book.notes.forEach((n, i) => {
        const row = el("section");
        row.append(el("b", "", `${letterOf(i)}  `), n.text);
        if (!n.walked) row.append(el("small", "", `Column ${n.x}, row ${n.y}. Not walked yet.`));
        out.push(row);
      });
      if (book.hint) out.push(el("section", "", `Hint: ${book.hint}`));
      if (!book.notes.length && !book.hint)
        out.push(
          el(
            "div",
            "",
            book.sheet?.checked && book.sheet.key !== "land"
              ? "No notes for the squares walked so far."
              : "There are no notes for this place.",
          ),
        );
      return out;
    },
    pin: () => pinPage(book.sheet!, my, head, button, turn, tools),
  };
  b.replaceChildren(...part[my.page]());
  b.scrollTop = scroll;
  if (focus) b.querySelector<HTMLElement>(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  return true;
}

type MakeButton = (k: string, text: string, press: () => void, label?: string) => HTMLButtonElement;

function sheetPage(
  book: Book,
  my: Local,
  size: PanelSize,
  tools: PanelTools | undefined,
  button: MakeButton,
  turn: (page: Page) => () => void,
  near: boolean,
  land?: LandNow,
): HTMLElement[] {
  const { sheet } = book;
  const row = el("div", "bookrow");
  const side = el("div", "bookside");
  my.heading ??= headingKept(GAME);
  // Below ground the sheet is the first-person map; the squares above ground, where there is no picture, stay as they were.
  const crawl = sheet && sheet.key !== "land" && !my.onLand ? crawlOf(sheet, book.notes) : null;
  const lines = crawl ? crawlLines(crawl) : [];
  if (sheet && my.onLand && land && my.land && my.track) {
    // Above ground: the land in the game's own art. Drag and pinch move it; Track brings it back to the party.
    // A tap on a seen square pins a note there, as on the squares.
    my.land.show(
      sheet,
      sheet.key === book.here ? land.at : null,
      mapRoom(size),
      size,
      tools
        ? (x, y) => {
            my.picked = { key: sheet.key, x, y };
            turn("pin")();
          }
        : null,
    );
    row.append(my.land.canvas);
    side.append(my.track.el);
  } else if (sheet && my.track) {
    // Below ground: the squares walked. A pinch or the wheel looks closer and a drag moves; Track brings it back.
    my.floor ??= new FloorMap();
    const turned = crawl ? turnFor(crawl, my.heading) : 0;
    const shown = crawl ? turnSheet(crawl, turned) : null;
    const dots = shown ? wayBack(shown) : null;
    my.floor.show(
      shown ? { key: sheet.key, w: shown.w, h: shown.h, party: shown.party, turn: turned } : sheet,
      // The sheet fills the room up to the buttons; under it stand the lines of small print.
      mapRoom(size, !lines.length ? 0 : onOneLine(lines, size) ? 1 : lines.length),
      (ctx, cell) => (shown ? drawCrawl(ctx, shown, FLOOR_LOOK, cell, dots) : drawSheet(ctx, sheet, book.notes, cell)),
      tools
        ? (x, y) => {
            const at = turnBack(x, y, sheet.w, sheet.h, turned);
            if (!sheet.squares.some((q) => q.x === at.x && q.y === at.y)) return;
            my.picked = { key: sheet.key, x: sheet.left + at.x, y: sheet.top + at.y };
            turn("pin")();
          }
        : null,
      my.track.on(),
      shown ? FLOOR_LOOK.paper : INK.paper,
    );
    row.append(my.floor.canvas);
    side.append(my.track.el);
    if (crawl?.party && crawl.party.facing >= 0)
      side.append(
        button(
          "heading",
          my.heading === "facing" ? "Facing" : "North",
          () => {
            my.heading = my.heading === "facing" ? "north" : "facing";
            keepHeading(GAME, my.heading);
            my.draw();
          },
          "Turn the map: north up, or the way you face up",
        ),
      );
  }
  side.append(button("journal", "Journal", turn("journal")));
  if (book.noteLevel !== "off") side.append(button("notes", "Notes", turn("notes")));
  if (near) side.append(button("near", "Near", turn("near"), "The ground close by"));
  const party = sheet?.party;
  if (tools && sheet && party)
    side.append(
      button(
        "pin",
        "Pin",
        () => {
          my.picked = { key: sheet.key, x: sheet.left + party.x, y: sheet.top + party.y };
          turn("pin")();
        },
        "Put a pin where the party stands",
      ),
    );
  if (tools && book.places.length > 1) {
    const before = placeBeside(book, -1);
    const after = placeBeside(book, 1);
    const pair = el("div", "bookpair");
    const go = (k: string, text: string, label: string, look: string | null) => {
      const e = button(k, text, () => tools.act({ look }), label);
      e.disabled = look === null;
      pair.append(e);
    };
    go("before", "<", "The place entered before this one", before);
    go("after", ">", "The place entered after this one", after);
    side.append(pair);
    if (sheet && sheet.key !== book.here)
      side.append(button("here", "Here", () => tools.act({ look: null }), "Back to where the party is"));
  }
  row.append(side);
  const where = sheet?.party && sheet.party.facing >= 0 ? `  ${sheet.left + sheet.party.x}, ${sheet.top + sheet.party.y}` : "";
  const out: HTMLElement[] = [el("b", "", (sheet?.title ?? "Map") + where), row];
  // One large line under the sheet: the way back, and beside it what stands ahead. What the colours
  // mean is on the Journal page, so that the map keeps the room.
  if (lines.length) {
    const line = el("div", "bookline");
    for (const part of [...lines].reverse()) line.append(el("span", "", part));
    out.push(line);
  }
  const note = sheet && crawl ? layoutNote(sheet) : "";
  if (note) out.push(el("small", "", note));
  out.push(...missing(book));
  return out;
}

function pinPage(
  sheet: SheetView,
  my: Local,
  head: (text: string) => HTMLElement,
  button: MakeButton,
  turn: (page: Page) => () => void,
  tools?: PanelTools,
): HTMLElement[] {
  const at = my.picked!;
  // Above ground every pin of the land is known, also one outside the sheet's window of squares.
  const pins = sheet.land?.pins ?? sheet.pins.map((p) => ({ ...p, x: sheet.left + p.x, y: sheet.top + p.y }));
  const now = pins.find((p) => p.x === at.x && p.y === at.y)?.text ?? "";
  const set = (text: string) => () => {
    tools?.act({ pin: { place: sheet.key, x: at.x, y: at.y, text } });
    turn("sheet")();
  };
  const ready = el("div", "bookpins");
  for (const text of PINS) ready.append(button(`pin-${text}`, text, set(text)));
  const input = el("input");
  input.type = "text";
  input.maxLength = PIN_LENGTH;
  input.placeholder = "Your own note";
  input.value = PINS.includes(now) ? "" : now;
  input.setAttribute("aria-label", "Your own note");
  const keep = () => {
    input.blur();
    set(input.value)();
  };
  input.addEventListener("keydown", (e) => {
    // The game's own keys stay out of what is typed.
    e.stopPropagation();
    if (e.key === "Enter") keep();
  });
  const own = el("div", "bookhead");
  own.append(input, button("keep", "Keep", keep));
  const out: HTMLElement[] = [head(`Pin at ${at.x}, ${at.y}`)];
  if (now) out.push(el("div", "", `Now: ${now}`));
  out.push(ready, own);
  if (now) out.push(button("remove", "Take away", set("")));
  return out;
}

export const bookCss = `
.wotes .bookrow{display:flex;gap:calc(1.5 * var(--mm));justify-content:space-between;align-items:flex-start;margin:.3em 0}
.wotes .bookrow canvas{margin:0;touch-action:none}
.wotes .bookline{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
.wotes .bookside label{min-height:calc(9.5 * var(--mm))}
.wotes .bookside label input{width:calc(5 * var(--mm));height:calc(5 * var(--mm));margin:0 calc(1 * var(--mm)) 0 0}
.wotes .bookside{display:flex;flex-direction:column;gap:calc(1.2 * var(--mm));width:calc(30 * var(--mm));flex:none}
.wotes button{font:inherit;font-size:calc(4 * var(--mm));min-height:calc(9.5 * var(--mm));padding:0 calc(1 * var(--mm));color:inherit;background:#1d2a36;border:1px solid #475664;border-radius:calc(1 * var(--mm));cursor:pointer}
.wotes button:disabled{opacity:.4;cursor:default}
.wotes button:focus-visible,.wotes input:focus-visible{outline:calc(.6 * var(--mm)) solid #ffdc62;outline-offset:1px}
.wotes .bookpair{display:flex;gap:calc(1.2 * var(--mm))}
.wotes .bookpair button{flex:1}
.wotes .bookhead{display:flex;gap:calc(2 * var(--mm));align-items:center;margin-bottom:.3em}
.wotes .bookhead button{min-width:calc(18 * var(--mm))}
.wotes .bookpins{display:grid;grid-template-columns:repeat(2,1fr);gap:calc(1.5 * var(--mm));margin:.3em 0}
.wotes input{flex:1;min-width:0;font:inherit;min-height:calc(9.5 * var(--mm));box-sizing:border-box;padding:0 calc(1.5 * var(--mm));color:inherit;background:#0d131b;border:1px solid #475664;border-radius:calc(1 * var(--mm))}
.wotes .done{color:#8fd3b4}
`;
