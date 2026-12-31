import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import type { PagePanel, PagePanels, PanelLogic, PanelSetup } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import type { PanelDisplaySetting } from "../../../companion-kit/src/pagepanels.ts";
import { u16 } from "../../shared/bytes.ts";
import { attachZoom } from "../../shared/mapzoom.ts";
import type { MapZoom } from "../../shared/mapzoom.ts";
import { penFor } from "../../sword-of-vermilion/companion/pages.ts";
import type { Pen } from "../../sword-of-vermilion/companion/pages.ts";
import { MAP_COMPASS, MAP_MARKS, diamond, mapLayout, roomPlan, roomView, stepKind, type MapLook, type RoomView } from "../status.ts";
import { ekeView, foes, gearView, shopView, stockFound, stockList, stocksView } from "../status.ts";
import type { FoeRow, GearView, ShopRow, StocksView } from "../status.ts";
import { storyNow, storyWay, wayTo } from "../story.ts";
import type { StoryView, WayView } from "../story.ts";
import { ROOM } from "../wideview.ts";
import { areaOf, areaReader, readWorld, run } from "../world.ts";
import type { AreaView } from "../world.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { QUIET, TallPen, areaBox, areaPlan, drawArea, drawGear, drawGoals, drawLife, drawShop, drawStatus, nearZoom } from "./pages.ts";
import type { Guide } from "./pages.ts";
import { LS_PANEL_STYLE } from "./panelstyle.ts";
/** The room and the player, with the talk box's look once the game has sent it (gamestyle.ts); the rest once the cartridge is read. */
export type LsViews = {
  room: RoomView;
  gameStyle: GameStyleView | null;
  guide?: Guide;
  eke?: { left: number; heals: number } | null;
  foes?: FoeRow[];
  gear?: GearView | null;
  life?: StocksView | null;
  /** The place Nigel is in, by name, and the way to the nearest Life Stock in it. */
  place?: string | null;
  lifeWay?: WayView | null;
  area?: AreaView | null;
  story?: (StoryView & { key: string | null }) | null;
  shop?: { rows: ShopRow[]; gold: number } | null;
};
const style = `
.ls-room{height:100%;display:flex;flex-direction:column;align-items:center;gap:calc(var(--mm)*2);font-size:calc(var(--mm)*4);overflow:auto}
.ls-room h3{font-size:calc(var(--mm)*5);margin:0;color:#ffe5a1}
.ls-room .values{display:grid;grid-template-columns:auto auto;gap:calc(var(--mm)*2);font-variant-numeric:tabular-nums}
.ls-room b{color:#ffda82}
.ls-room .note{font-size:calc(var(--mm)*4)}
.ls-room .plan{flex:1;min-height:0;width:100%;display:grid;place-items:center}
.ls-room .ls-head{display:flex;align-items:center;gap:calc(var(--mm)*2);width:100%;flex:none}
.ls-room .ls-head h3{flex:1;min-width:0;text-align:center}
.ls-room .ls-view{flex:none;min-width:calc(var(--mm)*12);min-height:calc(var(--mm)*12);padding:0 calc(var(--mm)*2);font:inherit;color:#ffe5a1;background:#2b2140;border:2px solid #6a5a8c;border-radius:calc(var(--mm)*1.5);cursor:pointer}
.ls-room .ls-view:focus-visible{outline:2px solid #5ce1e6;outline-offset:-3px}
.ls-room .ls-compass{flex:none;display:grid;grid-template-columns:repeat(3,calc(var(--mm)*4));grid-template-rows:repeat(3,calc(var(--mm)*4));place-items:center;font-size:calc(var(--mm)*4);line-height:1;color:#ffe5a1}
.ls-room .ls-notes{display:flex;flex-direction:column;align-items:center;gap:calc(var(--mm)*2);flex:none}
.ls-room [hidden]{display:none !important}
.ls-room.page{overflow:hidden;gap:calc(var(--mm)*1.1)}
.ls-room.page canvas{flex:1;min-height:0;width:100%;touch-action:none}
.ls-room .bar{display:flex;gap:calc(var(--mm)*1.5);width:100%;flex:none}
.ls-room .bar button{min-height:calc(var(--mm)*12);padding:0 calc(var(--mm)*2);font:inherit;color:#ffe5a1;background:#2b2140;border:2px solid #6a5a8c;border-radius:calc(var(--mm)*1.5);cursor:pointer;white-space:nowrap}
`;
/**
 * The Map's colours: the room's own heights (lighter is higher), or each floor as it is to Nigel
 * where he is. The player keeps the choice as "sfp.landstalker.heights"; the room's own is the default.
 */
const HEIGHTS_SETTING = "landstalker.heights";
let heightsFallback = "room";
export function heightsFromNigel(): boolean {
  try {
    return localStorage.getItem("sfp." + HEIGHTS_SETTING) === "nigel";
  } catch {
    return heightsFallback === "nigel";
  }
}
export const HEIGHTS_DISPLAY: PanelDisplaySetting = {
  key: HEIGHTS_SETTING,
  label: "Map heights",
  choices: [
    { value: "room", label: "The room's" },
    { value: "nigel", label: "From Nigel" },
  ],
  normal: "room",
  hint: () =>
    "In the room view, lighter ground is higher. From Nigel uses teal for level, green for up to one jump higher, dark for too high and blue for lower. Check the distance too.",
  changed: (value) => {
    heightsFallback = value;
  },
};
/** The colour of a floor or a thing's top in the "From Nigel" colours. */
export const STEP_COLOURS = { level: "hsl(170 36% 42%)", step: "hsl(105 60% 52%)", wall: "hsl(20 25% 20%)", drop: "hsl(215 40% 34%)" };
export function figures(v: NonNullable<RoomView>) {
  return [
    ["Health", v.health + " / " + v.max],
    ["Gold", String(v.gold)],
    ["Room", String(v.room)],
    ["Position", v.x + ", " + v.y],
  ];
}
/** The Map's view, kept by the page under this key: "top" for the view from above, anything else Tilted. */
export const MAP_LOOK_KEY = "sfp.landstalker.mapView";
let lookFallback: MapLook = "tilted";
export function mapLook(): MapLook {
  try {
    return localStorage.getItem(MAP_LOOK_KEY) === "top" ? "top" : "tilted";
  } catch {
    return lookFallback;
  }
}
export function keepMapLook(look: MapLook): void {
  lookFallback = look;
  try {
    localStorage.setItem(MAP_LOOK_KEY, look);
  } catch {
    // no storage: the choice lasts until the page closes
  }
}
/** One square's size in canvas pixels for a map of w by h squares in this room: the sum the shared canvas fitting does, without a canvas. */
export function squareSize(w: number, h: number, room: { width: number; height: number }, mm: number, maxMm: number): number {
  const dpr = globalThis.devicePixelRatio || 1;
  return Math.max(1, Math.floor(Math.min(room.width / w, room.height / h, maxMm * mm) * dpr));
}
/**
 * From above a big room's squares are small, and its marks with them. They are never drawn
 * smaller on the screen than the Tilted view would draw them in the same panel: all grow together
 * until Nigel's dot is that size. `k` and `tiltedK` are canvas pixels to a unit in each view.
 */
export function marksAtLeast(k: number, tiltedK: number): typeof MAP_MARKS.top {
  const grow = Math.max(1, (MAP_MARKS.tilted.player * tiltedK) / (MAP_MARKS.top.player * k));
  const m = MAP_MARKS.top;
  return {
    ring: m.ring * grow,
    ringLine: m.ringLine * grow,
    item: m.item * grow,
    player: m.player * grow,
    playerLine: m.playerLine * grow,
    thingLine: m.thingLine,
  };
}
/** What will stand on a page, while there is no room yet: at the title and in the menu before a game. */
const WAITING = {
  status: "Nigel's hearts, gold and gear, and the foes around him, come here once your game begins.",
  map: "The plan of the room Nigel is in comes here once your game begins.",
  area: "The map of the place Nigel is in comes here once your game begins.",
  goals: "What to do next comes here once your game begins.",
  gear: "Swords, armour, boots and rings with their figures come here once your game begins.",
  life: "The count of your Life Stocks comes here once your game begins.",
  shop: "",
};
function statusPanel(): PagePanel<LsViews> {
  return {
    id: "status",
    title: "Status",
    draw(root, views, size) {
      const v = views.room;
      let box = root.querySelector<HTMLElement>(".ls-room");
      if (!box) {
        box = el("div", "ls-room");
        root.replaceChildren(box);
      }
      if (drewAlready(box, [v, false], size)) return;
      box.replaceChildren(el("h3", "", v ? "Nigel" : WAITING.status));
      if (!v) return;
      const grid = el("div", "values");
      for (const [label, n] of figures(v)) grid.append(el("span", "", label), el("b", "", n));
      box.append(grid);
      if (v.guide) box.append(el("div", "note", v.guide.hint));
    },
  };
}
export function mapPanel(): PagePanel<LsViews> {
  const panel: PagePanel<LsViews> = {
    id: "map",
    title: "Map",
    draw(root, views, size) {
      const v = views.room;
      let made = root.querySelector<HTMLElement>(".ls-room");
      // The heading's row and its button are made once and stay, so the button keeps the focus and a press while the map is drawn again.
      if (!made?.querySelector(".ls-head")) {
        const box = (made = el("div", "ls-room"));
        const head = el("div", "ls-head");
        const compass = el("div", "ls-compass");
        // The game's four ways on the view from above: its top is up-right on the game's picture.
        for (const arrow of ["", "\u2197", "", "\u2196", "", "\u2198", "", "\u2199", ""]) compass.append(el("span", "", arrow));
        compass.title = `On this map: top is ${MAP_COMPASS.top} in the game, right is ${MAP_COMPASS.right}, bottom is ${MAP_COMPASS.bottom}, left is ${MAP_COMPASS.left}.`;
        const button = el("button", "ls-view");
        button.type = "button";
        head.append(el("h3"), compass, button);
        box.append(head, el("div", "plan"), el("div", "ls-notes"));
        root.replaceChildren(box);
      }
      const box = made;
      const part = <E extends HTMLElement>(selector: string) => box.querySelector<E>(selector)!;
      const look = mapLook();
      const button = part<HTMLButtonElement>(".ls-view");
      button.textContent = look === "top" ? "View: Top-down" : "View: Tilted";
      button.onclick = () => {
        keepMapLook(look === "top" ? "tilted" : "top");
        panel.draw(root, views, size);
      };
      const fromNigel = heightsFromNigel();
      if (drewAlready(box, [v, fromNigel, look], size)) return;
      part("h3").textContent = v ? "Room " + v.room : WAITING.map;
      const host = part(".plan");
      const notes = part(".ls-notes");
      button.hidden = host.hidden = notes.hidden = !v;
      part(".ls-compass").hidden = !v || look !== "top";
      if (!v) return;
      const canvas = el("canvas");
      const words = [
        fromNigel
          ? "Gold: Nigel. Teal: level with him. Green: one jump up. Dark: too high. Blue: lower. Outlines: things."
          : "Gold marks Nigel. Lighter ground is higher. Outlines: things in the room.",
      ];
      // The arrows beside the button say the rest. The game's directions are named only where a hint uses them.
      if (look === "top")
        words.push(`Top of this map: ${MAP_COMPASS.top} in the game.` + (v.guide ? " Directions below are the game's." : ""));
      if (v.guide) words.push("White ring: way onward. " + (v.guide.item ? "Pink: " + v.guide.item.name + ". " : "") + v.guide.hint);
      notes.replaceChildren(...words.map((line) => el("div", "note", line)));
      const layout = mapLayout(v, look);
      const { cells, things, player, target, item, frame } = layout;
      const space = host.getBoundingClientRect();
      // A tilted cell is four units wide, a cell from above one: let that one grow as large.
      const k = fitSquares(canvas, frame.width, frame.height, space, size.mm, look === "top" ? 16 : 4);
      let sizes = layout.sizes;
      if (look === "top") {
        const plan = roomPlan(v);
        sizes = marksAtLeast(k, squareSize(plan.width, plan.height, space, size.mm, 4));
      }
      host.replaceChildren(canvas);
      const c = canvas.getContext("2d")!;
      c.scale(k, k);
      c.translate(-frame.left, -frame.top);
      const trace = (at: number[][]) => {
        c.beginPath();
        for (const [x, y] of at) c.lineTo(x, y);
        c.closePath();
      };
      for (const cell of cells) {
        c.fillStyle = fromNigel ? STEP_COLOURS[stepKind(cell.level * 16, v.ground)] : "hsl(170 36% " + (27 + cell.level * 3) + "%)";
        trace(cell.at);
        c.fill();
      }
      // From above the squares touch, so a thin dark line keeps them apart.
      if (look === "top") {
        c.lineWidth = 0.06;
        c.strokeStyle = "#16101f";
        for (const cell of cells) {
          trace(cell.at);
          c.stroke();
        }
      }
      // Each thing's box on the floor.
      for (const t of things) {
        trace(t.at);
        if (fromNigel) {
          c.fillStyle = STEP_COLOURS[stepKind(t.top, v.ground)];
          c.fill();
        }
        c.lineWidth = sizes.thingLine;
        c.strokeStyle = "#f4f1ff";
        c.stroke();
      }
      c.beginPath();
      if (target) {
        c.arc(target[0], target[1], sizes.ring, 0, Math.PI * 2);
        c.lineWidth = sizes.ringLine;
        c.strokeStyle = "#ffffff";
        c.stroke();
        if (item) {
          c.fillStyle = "#ff89ca";
          c.fillRect(item[0] - sizes.item, item[1] - sizes.item, sizes.item * 2, sizes.item * 2);
        }
        c.beginPath();
      }
      c.arc(player[0], player[1], sizes.player, 0, Math.PI * 2);
      c.strokeStyle = "#261b35";
      c.lineWidth = sizes.playerLine;
      c.stroke();
      c.fillStyle = "#ffd358";
      c.fill();
    },
  };
  return panel;
}
/** A button for something a tap opens or puts away, kept in the companion's record. */
function guideButton(key: keyof Guide, show: string, hide: string) {
  const button = el("button");
  button.type = "button";
  return Object.assign(button, {
    set(g: Guide, act?: (a: unknown) => void) {
      button.textContent = g[key] ? hide : show;
      button.setAttribute("aria-pressed", String(g[key]));
      button.onclick = () => act?.({ guide: { [key]: !g[key] } });
    },
  });
}
type GuideButton = ReturnType<typeof guideButton>;

/** What an empty page says: in play with a cartridge whose tables are at no known place it stays empty. */
const nothingYet = (v: LsViews, id: keyof typeof WAITING) =>
  v.room && !v.guide ? "This page needs the US or the French cartridge." : WAITING[id];

/** A page drawn on a canvas over its row of buttons. */
function drawnPage(o: {
  id: keyof typeof WAITING;
  title: string;
  buttons: () => GuideButton[];
  of(v: LsViews): unknown;
  /** False when something found no room: it is tried again with less (0, 1, 2), then in smaller letters. */
  paint(pen: Pen, v: LsViews, guide: Guide, less: number): boolean;
}): PagePanel<LsViews> {
  return {
    id: o.id,
    title: o.title,
    draw(root, views, size, tools) {
      let box = root.querySelector<HTMLElement>(`.ls-room.${o.id}`);
      if (!box) {
        box = el("div", `ls-room page ${o.id}`);
        const bar = el("div", "bar");
        bar.append(...o.buttons());
        box.append(el("canvas"), bar);
        root.replaceChildren(box);
      }
      const guide = views.guide ?? QUIET;
      const bar = box.querySelector<HTMLElement>(".bar")!;
      for (const b of Array.from(bar.children)) (b as GuideButton).set(guide, tools?.act.bind(tools));
      const shown = o.of(views);
      // Before there is anything to open, no button for it.
      bar.hidden = !shown || !bar.children.length;
      if (drewAlready(box, [shown, guide], size)) return;
      const plain = penFor(box, box.querySelector("canvas")!, size);
      if (!plain) return;
      const pen = TallPen.of(plain);
      if (!shown) {
        pen.para(nothingYet(views, o.id));
        return;
      }
      if ([0, 1, 2].some((less) => o.paint(pen, views, guide, less))) return;
      for (let p = pen.smaller(); p && !o.paint(p, views, guide, 1) && !o.paint(p, views, guide, 2); ) p = p.smaller();
    },
  };
}
const wornNames = (v: LsViews) => v.gear?.groups.flatMap((g) => g.rows.filter((r) => r.worn).map((r) => r.name)) ?? [];
const statusPage = drawnPage({
  id: "status",
  title: "Status",
  buttons: () => [],
  of: (v) => (v.room ? [{ ...v.room, rows: 0, things: 0 }, v.eke, wornNames(v), v.foes] : null),
  paint: (pen, v) => drawStatus(pen, { room: v.room!, eke: v.eke ?? null, worn: wornNames(v), foes: v.foes ?? [] }),
});
const goalsPage = drawnPage({
  id: "goals",
  title: "Goals",
  buttons: () => [guideButton("how", "Show how", "Hide how"), guideButton("answer", "Show answer", "Hide answer")],
  of: (v) => (v.story ? [v.story, v.guide?.answer ? v.room : null] : null),
  paint: (pen, v, guide, less) => drawGoals(pen, v.story!, v.room, guide, less),
});
const gearPage = drawnPage({
  id: "gear",
  title: "Gear",
  buttons: () => [guideButton("gear", "Show where", "Hide where")],
  of: (v) => v.gear,
  paint: (pen, v, guide) => drawGear(pen, v.gear!, guide),
});
const lifePage = drawnPage({
  id: "life",
  title: "Life",
  buttons: () => [guideButton("life", "Show where", "Hide where")],
  of: (v) => (v.life ? [v.life, v.place, v.lifeWay] : null),
  paint: (pen, v, guide) => drawLife(pen, v.life!, v.place ?? null, v.lifeWay ?? null, guide),
});
const shopPage = drawnPage({
  id: "shop",
  title: "Shop",
  buttons: () => [],
  of: (v) => v.shop,
  paint: (pen, v) => drawShop(pen, v.shop!),
});

/** The place Nigel is in, its rooms joined. A drag moves it, a pinch or the wheel makes it larger. */
export function areaPanel(): PagePanel<LsViews> {
  /** Undefined until the player has chosen: then the rooms round Nigel. */
  let zoom: MapZoom | null | undefined;
  const panel: PagePanel<LsViews> = {
    id: "area",
    title: "Area",
    draw(root, views, size, tools) {
      let box = root.querySelector<HTMLElement & { again?: () => void; pen?: Pen; seen?: AreaView | null }>(".ls-room.area");
      if (!box) {
        box = el("div", "ls-room page area");
        const canvas = el("canvas");
        canvas.setAttribute(OWN_DRAG_ATTR, "");
        const bar = el("div", "bar");
        const whole = el("button", "whole");
        whole.type = "button";
        bar.append(whole, guideButton("marks", "Show chests", "Hide chests"), guideButton("how", "Show way", "Hide way"));
        box.append(canvas, bar);
        root.replaceChildren(box);
        const made = box;
        attachZoom(canvas, {
          plan: () => (made.seen && made.pen ? planFor(made.pen, made.seen) : null),
          get: () => current(made.pen!, made.seen!),
          set: (z) => (zoom = z),
          render: () => made.again?.(),
          ratio: () => globalThis.devicePixelRatio || 1,
        });
      }
      const made = box;
      made.again = () => panel.draw(root, views, size, tools);
      const guide = views.guide ?? QUIET;
      const [whole, ...rest] = Array.from(box.querySelector(".bar")!.children) as [HTMLButtonElement, ...GuideButton[]];
      for (const b of rest) b.set(guide, tools?.act.bind(tools));
      const area = views.area ?? null;
      made.seen = area;
      const look = mapLook();
      const bar = box.querySelector<HTMLElement>(".bar")!;
      bar.hidden = !area;
      const named = (pen: Pen, v: AreaView) => {
        const now = current(pen, v);
        whole.textContent = now ? "Whole place" : "Round Nigel";
        whole.onclick = () => {
          // Near again even where the whole place shows almost as large.
          const plan = planFor(pen, v);
          zoom = now ? null : (nearZoom(plan, look, pen.w) ?? { cell: Math.ceil(plan(null).cell * 1.5), centre: null });
          panel.draw(root, views, size, tools);
        };
      };
      // The taps go to the views of this look, though the picture need not be drawn again.
      if (made.pen && area) named(made.pen, area);
      if (drewAlready(box, [area, look, zoom === undefined ? "near" : zoom], size)) return;
      const plain = penFor(box, box.querySelector("canvas")!, size);
      if (!plain) return;
      const pen = TallPen.of(plain);
      made.pen = pen;
      if (!area) {
        pen.para(nothingYet(views, "area"));
        return;
      }
      named(pen, area);
      drawArea(pen, area, look, current(pen, area));
    },
  };
  const planFor = (pen: Pen, v: AreaView) => {
    const { box } = areaBox(pen, v, true);
    return areaPlan(v, mapLook(), box.w, box.h);
  };
  const current = (pen: Pen, v: AreaView) => (zoom === undefined ? nearZoom(planFor(pen, v), mapLook(), pen.w) : zoom);
  return panel;
}

/** Reads the room, the bag, the place and the story from work RAM; keeps what the player's taps opened. */
export function openCompanion({ rom, kept, keep }: PanelSetup): PanelLogic<LsViews> {
  const w = rom ? readWorld(rom) : null;
  const guide: Guide = { ...QUIET, ...(kept["guide.json"] as Partial<Guide> | undefined) };
  const readArea = w ? areaReader(w) : null;
  const all = w ? stockList(w) : [];
  let gameStyle: GameStyleView | null = null;
  let views: LsViews = { room: null, gameStyle };
  let entry = { room: -1, x: 0, y: 0 };
  /** A search for a way, done a little at each look; its answer stays until what it was asked changes. */
  const finder = <T>() => {
    let asked = "";
    let search: Generator<undefined, T, undefined> | null = null;
    let found: T | null = null;
    return (question: string, begin: () => Generator<undefined, T, undefined>): T | null => {
      if (question !== asked) {
        asked = question;
        search = begin();
        found = null;
      }
      if (search) {
        const answer = run(search, 2);
        if (answer !== undefined) {
          found = answer;
          search = null;
        }
      }
      return found;
    };
  };
  const story = finder<WayView & { key: string | null }>();
  const life = finder<WayView>();

  return {
    observe(ram) {
      const room = roomView(ram);
      if (!w || !readArea) return (views = { room, gameStyle });
      // At the title nothing is known; in a scene or a menu the last room stays, but the bag is read on.
      if (!room && !u16(ram, ROOM)) return (views = { room, gameStyle, guide: { ...guide } });
      const bag = room || views.gear ? { eke: ekeView(ram), gear: gearView(w, ram), life: stocksView(all, ram) } : {};
      if (!room) return (views = { ...views, ...bag, room, gameStyle, guide: { ...guide }, foes: [], shop: null });
      if (entry.room !== room.room) entry = { room: room.room, x: room.x, y: room.y };
      const place = areaOf(w.base(room.room));
      const left = all.filter((s) => s.price === null && areaOf(s.room) === place && !stockFound(ram, s));
      // The flags, the bag, the chests and the rooms seen: all that a way depends on.
      const known = guide.how || guide.life ? `${room.room} ${ram.subarray(0x1000, 0x10c0).join()}` : "";
      const way = guide.how ? story(known, () => storyWay(w, ram.slice(), entry)) : null;
      const lifeWay =
        guide.life && left.length
          ? life(known, () =>
              wayTo(
                w,
                ram.slice(),
                entry,
                left.map((s) => s.room),
              ),
            )
          : null;
      // The door that leads on, ringed in the room's own plan, where nothing better is known of the room.
      const next = way?.path[0];
      const ringed = next && !room.guide ? { ...room, guide: { target: diamond(...next.to), hint: way.way ?? "", item: null } } : room;
      const goods = shopView(w, ram);
      return (views = {
        room: ringed,
        gameStyle,
        guide: { ...guide },
        ...bag,
        foes: foes(ram),
        place,
        lifeWay,
        area: readArea(ram, room.room, room.x, room.y, guide.marks, guide.life ? left : [], way?.path ?? []),
        story: { ...storyNow(w, ram, room.room), key: null, ...way },
        shop: goods && { rows: goods, gold: room.gold },
      });
    },
    act(action) {
      const change = (action as { guide?: Partial<Guide> } | null)?.guide;
      if (!change) return;
      for (const key of Object.keys(QUIET) as (keyof Guide)[]) if (typeof change[key] === "boolean") guide[key] = change[key];
      keep("guide.json", { ...guide });
    },
    event(e) {
      gameStyle = gameStyleFromEvent(e) ?? gameStyle;
    },
  };
}

const shop = LS_PANEL_STYLE.wrap(shopPage);
export const pagePanels: PagePanels<LsViews> = {
  open: openCompanion,
  panels: [statusPage, mapPanel(), areaPanel(), goalsPage, gearPage, lifePage].map((p) => LS_PANEL_STYLE.wrap(p)),
  margin: LS_PANEL_STYLE.wrap(statusPanel()),
  // Where things are for sale their prices and effects come forward.
  temporary: (views) => (views.shop ? shop : null),
  first: "map",
  oneScreenTabs: {},
  style: style + LS_PANEL_STYLE.css,
  displaySettings: [HEIGHTS_DISPLAY, LS_PANEL_STYLE.display],
  dress: (p) => LS_PANEL_STYLE.wrap(p),
};
