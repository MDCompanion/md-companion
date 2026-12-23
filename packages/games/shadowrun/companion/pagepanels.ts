// Shadowrun's panels: Map, Status, Taxi, Log, People, Shops, Runners and Goals. The page host feeds
// panels.ts's tracker work-RAM snapshots; the panel surface (the Duo's bottom screen, the column or the layer over the
// game, a second window on the PC) draws one of these at a time with draw.ts, the same as the page
// beside the game on the PC.
//
// What has been seen is kept between sessions ("seen.json": cell numbers only) and is one record
// for the game, not one for each playthrough: New map (on the map's panel) starts it again.
// The map zooms and drags with the shared controller (shared/mapzoom.ts: +, -, a pinch, the wheel, a
// drag, Centre).

import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import { attachZoom } from "../../shared/mapzoom.ts";
import { snapToParty, type SnapToParty } from "../../shared/snaptoparty.ts";
import { newActiveGoals } from "../../shared/goals.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { redrawWithStyle } from "../../shared/panelstyle.ts";
import { READOUT_EVENT, type Readout } from "../screen.ts";
import { inMatrix, matrix, people, stock } from "./context.ts";
import { TERMINAL_STYLE, present, roster, hiring, div, price, line, ammo, photo } from "./terminal.ts";
import { SHADOWRUN_PANEL_STYLE } from "./panelstyle.ts";
import { AreaTracker, panelViews, seenCells } from "../panels.ts";
import type { PanelViews } from "../panels.ts";
import { NO_RUN, RunLog } from "../runs.ts";
import { Notebook } from "../notebook.ts";
import { GoalTracker, NO_GOALS, parseGoalAction } from "../goals.ts";
import { GOALS_STYLE, drawGoalStrip, drawGoals, goalsEnabled, setGoalsEnabled } from "./goalsdraw.ts";
import { NOTEBOOK_STYLE, drawNotebook } from "./notebookdraw.ts";
import { SHOPS_STYLE, drawDanger, drawShops } from "./shopsdraw.ts";
import { RUNNERS_STYLE, drawRunners } from "./runnersdraw.ts";
import { RUNS_STYLE, drawLog, drawRunCard, drawTaxi } from "./runsdraw.ts";
import { STYLE, ZOOM_MAX_CELL, drawAreaMap, drawParty, mapLegend, mapName, mapPlan, neighbourhood, zoomPlan } from "./draw.ts";
import type { MapPlan, MapZoom } from "./draw.ts";

/** The record's name in the game's storage. */
export const KEPT = "seen.json";
/** The run log's record in the game's storage. */
export const KEPT_LOG = "runs.json";
/** The notebook of people's record in the game's storage. */
export const KEPT_NOTEBOOK = "notebook.json";
/** Manual goal ticks and revealed hints in the game's storage (one record for the game). */
export const KEPT_GOALS = "goals.json";
/** How long the quiet "New goal" strip stays lit after a goal turns active. */
const GOAL_NOTE_MS = 60_000;

/** Room above the map: the header row (10 layout units) and a gap of 1. */
const HEAD_MM = 11;

/** The map's room for a panel of `size`. Pure. */
export function mapRoom(size: PanelSize, card = 0): { width: number; height: number } {
  return { width: Math.max(1, Math.floor(size.width)), height: Math.max(1, Math.floor(size.height - size.mm * HEAD_MM - card)) };
}

/** Per map root: the zoom, the latest drawing's inputs, and the elements. */
interface MapState {
  snap: SnapToParty;
  zoom: MapZoom | null;
  local: boolean;
  views: (Pick<PanelViews, "map"> & Partial<PanelViews>) | null;
  /** The danger line above the card (one line, shown only when someone is low). */
  danger: HTMLElement;
  /** The run card above the map, and its height in CSS pixels when last drawn. */
  card: HTMLElement;
  /** One-line current goal or quiet "New goal" bar above the map. */
  goalbar: HTMLElement;
  seenGoals: Set<string> | null;
  freshGoal: { title: string; until: number } | null;
  showGoals?: () => void;
  cardHeight: number;
  size: PanelSize | null;
  /** The header row above the map, measured when drawn. */
  head: HTMLElement;
  /** A new street starts on the neighbourhood. Interiors use the fit. */
  area: number;
  canvas: HTMLCanvasElement;
  sideWidth: number;
  stage: HTMLElement;
  side: HTMLElement;
  where: HTMLElement;
  fresh: HTMLButtonElement & { act?: () => void };
  out: HTMLButtonElement;
  in: HTMLButtonElement;
  centre: HTMLButtonElement;
}
const mapStates = new WeakMap<HTMLElement, MapState>();

function button(text: string, label: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.setAttribute("aria-label", label);
  return b;
}

const pixelRatio = () => Math.max(1, Number(globalThis.devicePixelRatio) || 1);

/** The plan as drawn now, in screen pixels (for the buttons, a drag and a pinch). */
function planNow(s: MapState): { plan: MapPlan; seen: Uint8Array; width: number; height: number; ratio: number } | null {
  if (!s.views || !s.size || !s.views.map.on) return null;
  const v = s.views.map;
  const ratio = pixelRatio();
  const room = mapRoom(s.size, s.cardHeight);
  const width = Math.floor((room.width - s.sideWidth) * ratio);
  const height = Math.floor(room.height * ratio);
  const seen = seenCells(v.seen, v.width * v.height);
  return { plan: mapPlan(v, seen, width, height, s.zoom), seen, width, height, ratio };
}

/** Beside a compact street map, keep a single bearing and the figures
 * needed on foot. Narrow columns get the full width for the map instead. */
function street(s: MapState, room: { width: number; height: number }): void {
  const { size, views, side } = s;
  if (!size || !views) return;
  const { guide, party, map, destination, run } = views;
  s.sideWidth =
    guide && map.on && party?.length && size.width >= 117 * size.mm && room.height > 48 * size.mm ? Math.round(size.mm * 55) : 0;
  side.hidden = !s.sideWidth;
  s.stage.style.height = room.height + "px";
  if (!s.sideWidth || !guide || !party?.length) return;
  side.style.width = s.sideWidth - size.mm * 1.8 + "px";
  const target = destination?.run || goalsEnabled() ? destination : undefined;
  const me = guide.crew[guide.selected] ?? guide.crew[0],
    person = party[guide.selected] ?? party[0];
  const key = JSON.stringify([target, run?.on, party[0].nuyen, person.physical, person.mental, me, map.area, size.width]);
  if (!changed(side, key)) return;
  const info = div("sr-deck sr-compass");
  if (target) {
    const arrow = div("sr-arrow");
    arrow.setAttribute("aria-hidden", "true");
    arrow.style.transform = "rotate(" + target.octant * 45 + "deg)";
    const direction = line(arrow, div("sr-title", target.direction));
    info.append(direction, div("sr-price", target.name));
  } else if (run?.on)
    info.append(div("sr-title", run[run.next].districtName), div("sr-price", run.street ? "Take a taxi" : "Next district"));
  else if (map.area === 13) info.append(div("sr-title", "Jump House"), div("sr-price", "Fixer in back"));
  else if (map.area === 19) info.append(div("sr-title", map.name), div("sr-price", "Meet Ricky"));
  else info.append(div("sr-title", me.name));
  const pic = photo(me.face);
  const hero = div("sr-person"),
    figures = div("sr-details");
  if (pic) hero.append(pic);
  figures.append(
    div("sr-price", price(party[0].nuyen)),
    div(person.physical <= 3 ? "sr-dangertext" : "sr-hp", "HP " + person.physical * 10 + "%"),
    div(person.mental <= 3 ? "sr-dangertext" : "sr-mp", "Mind " + person.mental * 10 + "%"),
  );
  hero.append(figures);
  info.append(hero);
  const rounds = ammo(me);
  if (rounds && me.weapon.clips !== null)
    info.append(
      line(
        div("", "Rounds"),
        div(me.weapon.rounds === 0 ? "sr-dangertext" : "sr-note", me.weapon.rounds + (me.capacity ? "/" + me.capacity : "")),
      ),
      line(div("", "Clips"), div("sr-note", String(me.weapon.clips))),
    );
  else if (rounds) info.append(div("sr-note", rounds));
  side.replaceChildren(info);
}
function render(s: MapState): void {
  if (!s.views || !s.size) return;
  const v = s.views.map;
  s.head.classList.toggle("skinny", s.size.width < 100 * s.size.mm);
  if (v.area !== s.area) {
    s.zoom = null;
    s.local = true;
    s.area = v.area;
  }
  // A small panel (the Duo's bottom screen) gets one line, so the map keeps its room; the Log tab has the whole card.
  const small = s.size.height < s.size.mm * 120;
  const job = s.views.run ?? NO_RUN;
  s.card.hidden = small && !job.on;
  if (small && job.on) {
    const stop = job[job.next];
    const verb =
      job.type === "Delivery"
        ? job.next === "from"
          ? "Collect"
          : "Deliver"
        : job.type === "Escort"
          ? job.next === "from"
            ? "Meet"
            : "Escort"
          : "Next";
    s.card.className = "sr-card sr-next";
    const next = verb + "   " + stop.name + "   " + price(job.pay);
    if (s.card.textContent !== next) s.card.textContent = next;
  } else if (!s.card.hidden) drawRunCard(s.card, job, mapLegend(v), false);
  drawDanger(s.danger, s.views.danger ?? { on: false, members: [], others: 0 });
  const gv = s.views.goals;
  if (gv && gv.on) {
    const added = newActiveGoals(s.seenGoals, gv.goals);
    s.seenGoals = new Set(gv.goals.map((g) => g.id));
    if (added.length && goalsEnabled()) {
      const first = gv.goals.find((g) => g.id === added[0]);
      if (first) s.freshGoal = { title: first.title, until: Date.now() + GOAL_NOTE_MS };
    }
  } else if (gv && !gv.on) {
    s.seenGoals = null;
    s.freshGoal = null;
  }
  if (s.freshGoal && Date.now() > s.freshGoal.until) s.freshGoal = null;
  drawGoalStrip(s.goalbar, gv ?? NO_GOALS, {
    enabled: !!gv && goalsEnabled() && !(small && job.on),
    small,
    freshTitle: s.freshGoal?.title ?? "",
    onOpen: () => {
      s.freshGoal = null;
      s.showGoals?.();
    },
  });
  const headH = s.head.offsetHeight ? s.head.offsetHeight + s.size.mm : s.size.mm * HEAD_MM;
  const extraHead = Math.max(0, headH - s.size.mm * HEAD_MM);
  s.cardHeight =
    extraHead +
    (s.card.offsetHeight ? s.card.offsetHeight + s.size.mm : 0) +
    (s.danger.offsetHeight ? s.danger.offsetHeight : 0) +
    (s.goalbar.offsetHeight ? s.goalbar.offsetHeight : 0);
  const room = mapRoom(s.size, s.cardHeight);
  street(s, room);
  const ratio = pixelRatio();
  const home = neighbourhood((room.width - s.sideWidth) * ratio, room.height * ratio);
  if (s.local && v.on && v.area >= 0 && v.area <= 6) s.zoom = home;
  const now = planNow(s);
  if (now && !now.plan.zoomed) s.zoom = null;
  s.where.textContent = drawAreaMap(s.canvas, v, room.width - s.sideWidth, room.height, s.size.mm * 2.5, s.zoom, s.size.mm * 3.6);
  s.canvas.style.display = v.on ? "" : "none";
  s.out.disabled = !now?.plan.zoomed;
  s.in.disabled = !now || now.plan.samples * now.plan.scale >= ZOOM_MAX_CELL;
  s.centre.disabled = !s.zoom?.centre && (s.local || v.area > 6 || !now || now.plan.samples * now.plan.scale >= home.cell);
  for (const b of [s.out, s.in, s.centre]) b.hidden = !v.on;
}

function buildMap(root: HTMLElement): MapState {
  const head = document.createElement("div");
  head.className = "sr-head";
  const where = document.createElement("div");
  where.className = "sr-where";
  const fresh = button("New map", "Forget what has been seen and start the map again") as MapState["fresh"];
  // Two presses, so that a stray touch does not empty the map.
  let armed = 0;
  fresh.addEventListener("click", () => {
    if (Date.now() - armed < 4000) {
      armed = 0;
      fresh.textContent = "New map";
      fresh.act?.();
    } else {
      armed = Date.now();
      fresh.textContent = "Press again";
      setTimeout(() => {
        if (armed && Date.now() - armed >= 4000) fresh.textContent = "New map";
      }, 4100);
    }
  });
  const canvas = document.createElement("canvas");
  canvas.className = "sr-map";
  canvas.style.touchAction = "none";
  canvas.setAttribute(OWN_DRAG_ATTR, "");
  const card = document.createElement("div");
  const danger = document.createElement("div");
  danger.hidden = true;
  const goalbar = document.createElement("div");
  goalbar.hidden = true;
  const stage = div("sr-mapstage"),
    side = div("sr-mapinfo");
  stage.append(canvas, side);
  const s: MapState = {
    stage,
    side,
    sideWidth: 0,
    head,
    zoom: null,
    local: true,
    views: null,
    size: null,
    area: -1,
    canvas,
    where,
    fresh,
    card,
    danger,
    goalbar,
    seenGoals: null,
    freshGoal: null,
    cardHeight: 0,
    out: button("-", "Zoom out"),
    in: button("+", "Zoom in"),
    centre: button("Centre", "Follow the player character"),
    snap: snapToParty("shadowrun"),
  };
  head.append(where, s.out, s.in, s.centre, s.snap.el, fresh);
  root.replaceChildren(head, danger, card, goalbar, stage);
  // Buttons act on release (click). A drag, a pinch and the wheel: shared/mapzoom.ts.
  const zoomBy = attachZoom(canvas, {
    plan: () => {
      const now = planNow(s);
      return now && s.views ? zoomPlan(s.views.map, now.seen, now.width, now.height) : null;
    },
    get: () => s.zoom,
    set: (zoom) => {
      s.local = false;
      s.zoom = zoom;
    },
    render: () => render(s),
    snap: () => s.snap.on(),
    ratio: pixelRatio, // the plan counts device pixels; a pointer moves in CSS pixels
  });
  s.out.addEventListener("click", () => zoomBy(false));
  s.in.addEventListener("click", () => zoomBy(true));
  s.centre.addEventListener("click", () => {
    const now = planNow(s);
    if (now && s.area >= 0 && s.area <= 6 && (!s.zoom || s.zoom.cell <= neighbourhood(now.width, now.height).cell)) s.local = true;
    if (s.zoom) s.zoom = { ...s.zoom, centre: null };
    render(s);
  });
  mapStates.set(root, s);
  return s;
}

/**
 * The area map. + and - (or a pinch, or the wheel) zoom; a drag moves a zoomed map; Centre (or
 * zooming back out to the fit) follows the player character again.
 */
export const mapPanel: PagePanel<Pick<PanelViews, "map"> & Partial<PanelViews>> = {
  id: "map",
  title: "Map",
  tabLabel: (views) => (inMatrix(views.guide) ? "Matrix" : mapName(views.map)),
  draw(root, views, size, tools) {
    if (views.guide && inMatrix(views.guide)) {
      if (changed(root, JSON.stringify(["matrix", views.guide, views.display, size.width, size.mm])) || !root.querySelector(".sr-deck"))
        present(root, matrix(size, views.guide, views.display));
      return;
    }
    const made = mapStates.get(root);
    const s = made && root.contains(made.canvas) ? made : buildMap(root);
    s.views = views;
    s.size = size;
    s.fresh.act = tools ? () => tools.act({ forget: true }) : undefined;
    s.showGoals = tools ? () => tools.show("goals") : undefined;
    s.fresh.hidden = !tools || !views.map.on;
    render(s);
  },
};

const activeMember = new WeakMap<HTMLElement, { index: number; controlled: number }>();
export const partyPanel: PagePanel<Pick<PanelViews, "party" | "guide">> = {
  id: "status",
  title: "Status",
  draw(root, views, size) {
    const { guide, party } = views;
    if (guide && party.length) {
      const previous = activeMember.get(root);
      const draw = (index: number) => {
        if (index >= party.length) index = 0;
        activeMember.set(root, { index, controlled: guide.selected });
        if (!changed(root, JSON.stringify(["crew", party, guide.crew, index, size.width, size.mm]))) return;
        present(root, roster(size, guide, party, index, draw));
      };
      draw(previous && previous.controlled === guide.selected ? previous.index : guide.selected);
      return;
    }
    let host = root.querySelector<HTMLElement>(".sr-party");
    if (!host) {
      host = document.createElement("div");
      root.replaceChildren(host);
    }
    // Under 60 units wide (the column beside the game), one pair of name and number a row.
    drawParty(host, views.party, size.width < size.mm * 60);
  },
};

/** The district chosen on the Taxi panel, per root (-1: the one on show). */
const taxiChoice = new WeakMap<HTMLElement, number>();
/** What each root last drew, so that a draw with nothing new keeps the elements (and the D-pad's focus). */
const drawnKey = new WeakMap<HTMLElement, string>();

function changed(root: HTMLElement, key: string): boolean {
  if (drawnKey.get(root) === key && root.firstChild) return false;
  drawnKey.set(root, key);
  return true;
}

/** The taxi guide: where the cab goes now, each district's fare, notes and places. */
export const taxiPanel: PagePanel<Pick<PanelViews, "taxi"> & Partial<PanelViews>> = {
  id: "taxi",
  title: "Taxi",
  draw(root, views, size) {
    const draw = (force: boolean) => {
      const chosen = taxiChoice.get(root) ?? -1;
      if (
        !changed(root, JSON.stringify([views.taxi, views.guide, views.run, views.party?.[0]?.nuyen, chosen, size.width, size.mm])) &&
        !force
      )
        return;
      redrawWithStyle(root, () => {
        drawTaxi(
          root,
          views.taxi,
          chosen,
          (area) => {
            // Keep the D-pad's place on the button just pressed.
            const label = (document.activeElement as HTMLElement | null)?.getAttribute("aria-label");
            taxiChoice.set(root, area);
            draw(true);
            if (label) root.querySelector<HTMLElement>(`.sr-navline button[aria-label="${label}"]`)?.focus();
          },
          views,
          size.width < 100 * size.mm,
        );
      });
    };
    draw(false);
  },
};

/** The runs taken, with nuyen and karma over time; Clear log (two presses) empties it. */
export const logPanel: PagePanel<Pick<PanelViews, "log"> & Partial<PanelViews>> = {
  id: "log",
  title: "Log",
  draw(root, views, size, tools) {
    if (
      !changed(
        root,
        JSON.stringify([
          views.log,
          views.run,
          views.guide?.screen,
          views.display,
          views.goals?.current?.id,
          goalsEnabled(),
          size.width,
          size.height,
          !!tools,
        ]),
      )
    )
      return;
    drawLog(
      root,
      views.log,
      tools ? () => tools.act({ clearLog: true }) : null,
      views.run ?? null,
      size.height < size.mm * 120,
      views,
      size.width < 100 * size.mm,
    );
  },
};

/** The contacts held, with what each offers and where each joined. */
export const notebookPanel: PagePanel<Pick<PanelViews, "notebook"> & Partial<PanelViews>> = {
  id: "notebook",
  title: "People",
  draw(root, views, size) {
    if (
      !changed(
        root,
        JSON.stringify([views.notebook, views.guide?.screen, views.display, views.goals?.current?.id, size.width, size.height]),
      )
    )
      return;
    if (views.notebook.on) people(root, size, views);
    else drawNotebook(root, views.notebook, size.height < size.mm * 120);
  },
};

/** The shop chosen on the Shops panel, per root (-1: the first in the district on show). */
const shopChoice = new WeakMap<HTMLElement, number>();

/** Every shop with what it sells and the price, one at a time with < and >. */
export const shopsPanel: PagePanel<Pick<PanelViews, "shops"> & Partial<PanelViews>> = {
  id: "shops",
  title: "Shops",
  draw(root, views, size) {
    const draw = (force: boolean) => {
      if (views.shops.on && views.shops.shops.length) {
        if (
          changed(
            root,
            JSON.stringify([
              "shop",
              views.shops.here,
              views.shops.negotiation,
              views.guide?.counter,
              views.guide?.selected,
              views.display,
              views.party?.[0]?.nuyen,
              size.width,
              size.height,
            ]),
          )
        )
          stock(root, size, views);
        return;
      }
      const chosen = shopChoice.get(root) ?? -1;
      // The list is the same every snapshot: only the district, Negotiation and the choice change it.
      const v = views.shops;
      if (!changed(root, JSON.stringify([v.on, v.here, v.negotiation, v.shops.length, chosen, size.width, size.height])) && !force) return;
      redrawWithStyle(root, () => {
        drawShops(
          root,
          v,
          chosen,
          (n) => {
            const label = (document.activeElement as HTMLElement | null)?.getAttribute("aria-label");
            shopChoice.set(root, n);
            draw(true);
            if (label) root.querySelector<HTMLElement>(`.sr-nav button[aria-label="${label}"]`)?.focus();
          },
          (d) => v.districts[d] || `District ${d}`,
          size.height < size.mm * 120,
        );
      });
    };
    draw(false);
  },
};

/** Hired shadowrunners: health, readied weapon or spell, ammunition and hire term. */
export const runnersPanel: PagePanel<Pick<PanelViews, "runners" | "guide"> & Partial<Pick<PanelViews, "party">>> = {
  id: "runners",
  title: "Runners",
  draw(root, views, size) {
    const { guide, party } = views;
    if (guide && party?.length) {
      if (changed(root, JSON.stringify(["runners", party, guide.crew, guide.candidate, guide.screen, size.width, size.mm])))
        present(root, hiring(size, guide, party));
      return;
    }
    if (!changed(root, JSON.stringify(views.runners))) return;
    drawRunners(root, views.runners);
  },
};

interface GoalsUiState {
  openIds: Set<string>;
  current?: string;
  doneFolded: boolean | null;
}
const goalsUi = new WeakMap<HTMLElement, GoalsUiState>();

/** Story and side goals checklist: current goal on top, done goals greyed, hints behind a tap. */
export const goalsPanel: PagePanel<Pick<PanelViews, "goals">> = {
  id: "goals",
  title: "Goals",
  draw(root, views, size, tools) {
    let ui = goalsUi.get(root);
    if (!ui) {
      ui = { openIds: new Set(views.goals.current ? [views.goals.current.id] : []), doneFolded: null };
      goalsUi.set(root, ui);
    }
    if (ui.current !== views.goals.current?.id) {
      ui.current = views.goals.current?.id;
      if (ui.current) ui.openIds.add(ui.current);
    }
    const small = size.height < size.mm * 120;
    const narrow = size.width < 100 * size.mm;
    const renderGoals = (force: boolean) => {
      const enabled = goalsEnabled();
      const folded = ui!.doneFolded ?? small;
      const key = JSON.stringify([views.goals, enabled, small, narrow, folded, [...ui!.openIds].sort()]);
      if (!changed(root, key) && !force) return;
      redrawWithStyle(root, () => {
        drawGoals(root, views.goals, {
          enabled,
          small,
          narrow,
          openIds: ui!.openIds,
          doneFolded: folded,
          onAction(action) {
            tools?.act({ goals: action });
          },
          onToggleOpen(id) {
            if (ui!.openIds.has(id)) ui!.openIds.delete(id);
            else ui!.openIds.add(id);
            renderGoals(true);
          },
          onToggleDoneFold() {
            ui!.doneFolded = !(ui!.doneFolded ?? small);
            renderGoals(true);
          },
          onToggleEnabled(on) {
            setGoalsEnabled(on);
            tools?.act({ goalsEnabled: on });
            renderGoals(true);
          },
        });
      });
    };
    renderGoals(false);
  },
};

export const pagePanels: PagePanels<PanelViews> = {
  // At the left edge, as the wide view puts the status panel at the right.
  oneScreenTabs: { side: "left" },
  open(setup) {
    const tracker = new AreaTracker(
      setup.rom ?? new Uint8Array(0),
      typeof setup.kept[KEPT] === "string" ? (setup.kept[KEPT] as string) : null,
    );
    const log = new RunLog(setup.kept[KEPT_LOG]);
    const book = new Notebook(setup.kept[KEPT_NOTEBOOK]);
    const goals = new GoalTracker(setup.kept[KEPT_GOALS]);
    let bookVersion = book.version;
    let version = tracker.explored.version;
    let logVersion = log.version;
    let goalsVersion = goals.version;
    let gameStyle: GameStyleView | null = null;
    let display: Readout | undefined;
    return {
      observe(ram, frame) {
        const views = panelViews(tracker, ram, log, book, goals, frame);
        if (book.version !== bookVersion) {
          bookVersion = book.version;
          setup.keep(KEPT_NOTEBOOK, book.record());
        }
        if (log.version !== logVersion) {
          logVersion = log.version;
          setup.keep(KEPT_LOG, log.record());
        }
        if (goals.version !== goalsVersion) {
          goalsVersion = goals.version;
          setup.keep(KEPT_GOALS, goals.record());
        }
        // Kept at every change: the record is only a short string of cell numbers.
        if (tracker.explored.version !== version) {
          version = tracker.explored.version;
          setup.keep(KEPT, tracker.record());
        }
        if (display && views.guide?.screen === display.screen) views.display = display;
        return gameStyle ? { ...views, gameStyle } : views;
      },
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        if (ev.kind === READOUT_EVENT) display = ev.fields.view ? (JSON.parse(ev.fields.view) as Readout) : undefined;
      },
      act(action) {
        if (action && typeof action === "object" && (action as { forget?: unknown }).forget === true) {
          tracker.forget();
          version = tracker.explored.version;
          setup.keep(KEPT, tracker.record());
        }
        if (action && typeof action === "object" && (action as { clearLog?: unknown }).clearLog === true) {
          log.forget();
          book.forget();
          logVersion = log.version;
          bookVersion = book.version;
          setup.keep(KEPT_LOG, log.record());
          setup.keep(KEPT_NOTEBOOK, book.record());
        }
        if (action && typeof action === "object" && "goals" in action) {
          const parsed = parseGoalAction((action as { goals?: unknown }).goals);
          if (parsed && goals.apply(parsed)) {
            goalsVersion = goals.version;
            setup.keep(KEPT_GOALS, goals.record());
          }
        }
      },
    };
  },
  style: TERMINAL_STYLE + STYLE + RUNS_STYLE + NOTEBOOK_STYLE + SHOPS_STYLE + RUNNERS_STYLE + GOALS_STYLE + SHADOWRUN_PANEL_STYLE.css,
  displaySettings: [SHADOWRUN_PANEL_STYLE.display],
  dress: (panel) => SHADOWRUN_PANEL_STYLE.wrap(panel),
  follow(views) {
    if (views.guide?.screen === "recruit") return "runners";
    if (views.guide?.counter) return "shops";
    if (views.guide?.screen === "fixer") return views.run.on ? "log" : "notebook";
    if (views.guide?.screen === "terminal") return "taxi";
    if (views.map.area === 52) return "status";
    return "map";
  },
  panels: [
    SHADOWRUN_PANEL_STYLE.wrap(mapPanel),
    SHADOWRUN_PANEL_STYLE.wrap(goalsPanel),
    SHADOWRUN_PANEL_STYLE.wrap(partyPanel),
    SHADOWRUN_PANEL_STYLE.wrap(taxiPanel),
    SHADOWRUN_PANEL_STYLE.wrap(logPanel),
    SHADOWRUN_PANEL_STYLE.wrap(notebookPanel),
    SHADOWRUN_PANEL_STYLE.wrap(shopsPanel),
    SHADOWRUN_PANEL_STYLE.wrap(runnersPanel),
  ],
};
