// Starflight's companion session: one pure class. Work-RAM snapshots and the watchers' events in
// (companion.ts, the kit's feed), the playthrough's log lines out (through a shelf), one view object,
// and the panels' actions in. No `node:` and no browser here, so it runs in the page
// (pagecompanion.ts over IndexedDB) and in Node (host.ts and the tests).
//
// It holds the indexes and caches over the log (PlayLog), the tracker, the choice of the playthrough,
// the leads passed over in hyperspace, the planet after a restart and the campaign view.

import type { CampaignMeta, StoredEvent as KitStoredEvent } from "../../companion-kit/src/store.ts";
import type { PlaythroughLog } from "../../companion-kit/src/pagelog.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import {
  buildRecap,
  deriveLeads,
  deriveRoute,
  deriveTravelLog,
  findStarTable,
  gameImage,
  identifyRom,
  learnRate,
  leadsPassedBy,
  ObjectiveEngine,
  phrasesFromRom,
  SessionTracker,
  validateObjectives,
  viewObjectives,
} from "./core/index.ts";
import { identify } from "./module.ts";
import type {
  EventContext,
  GameEvent,
  Lead,
  LeadAction,
  LearnedRate,
  ObjectiveActionBody,
  ObjectiveDef,
  ObjectiveView,
  Recap,
  Route,
  RouteAction,
  SystemObject,
  TrackedState,
  TravelLog,
} from "./core/index.ts";
import { OBJECTIVES } from "./core/data/objectives-data.ts";
import { leadActionFromRequest, objectiveActionFromRequest, planActionFromRequest } from "./actions.ts";
import type { PilotView } from "./pilot.ts";
import type { SurfaceMapView } from "./surfacemap.ts";

export type ObjectiveAction = ObjectiveActionBody & EventContext;
export type LogInput = GameEvent | LeadAction | RouteAction | ObjectiveAction;
/** One line of the log (`t`: the real time it was written). */
export type StoredEvent = KitStoredEvent & LogInput;

/** Event types that can change the leads derived from the log. */
export const LEAD_INPUTS = new Set(["text_line", "entered_system", "landed", "lead_marked", "lead_note", "lead_added"]);
/** Event types that can change the route, the home point or the fuel rate learned from the log. */
export const PLAN_INPUTS = new Set([
  "route_added",
  "route_removed",
  "route_cleared",
  "home_set",
  "home_reset",
  "launched",
  "docked",
  "jumped",
  "entered_system",
  "encounter_start",
  "ship_changed",
  "state_discontinuity",
]);
/** Event types that can change the travel log. */
export const TRAVEL_INPUTS = new Set([
  "state_discontinuity",
  "jumped",
  "docked",
  "lifted_off",
  "left_orbit",
  "entered_system",
  "launched",
  "system_seen",
  "orbited",
  "readout",
  "minerals",
  "landed",
]);

/** What a star system holds, as the log last recorded it: its star and planets, positions only. */
export interface SystemSeen {
  system: { x: number; y: number };
  star: { x: number; y: number };
  planets: SystemObject[];
  /** How many different tables were recorded for it (normally 1). */
  records: number;
  firstStardate: string | null;
  lastStardate: string | null;
}

/** What a panel needs to plan a trip: the route and home from the log, and the rate this ship has shown. */
export interface PlanView extends Route {
  learned: LearnedRate | null;
}

export interface PlanetEntry {
  key: string;
  system: { x: number; y: number };
  x: number;
  y: number;
  index?: number;
  orbits: number;
  firstStardate: string | null;
  lastStardate: string | null;
  /** The game's planet map picture, from a `planet_map` event; null without one, and nothing here makes one. */
  mapFile: string | null;
  landings: { x: number; y: number; stardate: string | null }[];
  readouts: Record<string, string[]>;
}

export interface Visit {
  x: number;
  y: number;
  count: number;
  firstStardate: string | null;
  lastStardate: string | null;
}

export interface ObjectiveData {
  defs: ObjectiveDef[];
  phrases: Map<string, string>;
}

/** The log of one playthrough with what is built from it, kept in memory. */
export class PlayLog {
  readonly log: PlaythroughLog & { meta: CampaignMeta };
  readonly visits = new Map<string, Visit>();
  readonly planets = new Map<string, PlanetEntry>();
  readonly systemsSeen = new Map<string, SystemSeen>();
  lastOrbitedKey: string | null = null;
  /** True if this log did not exist before this session opened it. */
  readonly isNew: boolean;
  private indexed = 0;
  private objectiveEngine: ObjectiveEngine | null = null;
  private objectiveData: ObjectiveData | null = null;
  private objectivesCache: ObjectiveView[] | null = null;
  private travelCache: TravelLog | null = null;
  private planCache: PlanView | null = null;
  private leadsCache: Lead[] | null = null;

  constructor(log: PlaythroughLog & { meta: CampaignMeta }, isNew = false) {
    this.log = log;
    this.isNew = isNew;
    this.catchUp();
  }

  get campaign(): string {
    return this.log.campaign;
  }
  get events(): readonly StoredEvent[] {
    return this.log.events as readonly StoredEvent[];
  }

  private catchUp(): void {
    const all = this.events;
    for (; this.indexed < all.length; this.indexed++) this.index(all[this.indexed]);
  }

  private index(e: StoredEvent): void {
    if (e.type === "orbited" || e.type === "readout") {
      const pl = e.planet;
      const entry = this.planets.get(pl.key) ?? {
        key: pl.key,
        system: pl.system,
        x: pl.x,
        y: pl.y,
        index: pl.index,
        orbits: 0,
        firstStardate: e.stardate,
        lastStardate: e.stardate,
        mapFile: null,
        landings: [],
        readouts: {},
      };
      entry.lastStardate = e.stardate;
      if (e.type === "orbited") {
        entry.orbits++;
        this.lastOrbitedKey = pl.key;
      } else (entry.readouts[e.label] ??= []).push(e.value);
      this.planets.set(pl.key, entry);
    }
    if (e.type === "planet_map") {
      const entry = this.planets.get(e.planet.key);
      if (entry) entry.mapFile = e.file;
    }
    if (e.type === "landed" && e.planet && e.site) {
      const entry = this.planets.get(e.planet.key);
      if (entry) entry.landings.push({ ...e.site, stardate: e.stardate });
    }
    if (e.type === "entered_system" && e.system) {
      const key = `${e.system.x},${e.system.y}`;
      const v = this.visits.get(key) ?? { x: e.system.x, y: e.system.y, count: 0, firstStardate: e.stardate, lastStardate: e.stardate };
      v.count++;
      v.lastStardate = e.stardate;
      this.visits.set(key, v);
    }
    if (e.type === "system_seen" && e.system && Array.isArray(e.planets)) {
      const key = `${e.system.x},${e.system.y}`,
        had = this.systemsSeen.get(key);
      this.systemsSeen.set(key, {
        system: e.system,
        star: e.star,
        planets: e.planets,
        records: (had?.records ?? 0) + 1,
        firstStardate: had ? had.firstStardate : e.stardate,
        lastStardate: e.stardate,
      });
    }
  }

  private sameSystemTable(e: { system: { x: number; y: number }; star: { x: number; y: number }; planets: SystemObject[] }): boolean {
    const had = this.systemsSeen.get(`${e.system.x},${e.system.y}`);
    return !!had && JSON.stringify([had.star, had.planets]) === JSON.stringify([e.star, e.planets]);
  }

  /**
   * Records an event; null when it was a repeat: a text line or readout already logged (its `id`;
   * the shelf's log refuses those), or a system table the same as the last one recorded for it.
   */
  append(event: LogInput, session: string, source: string, now: number): StoredEvent | null {
    if (event.type === "system_seen" && this.sameSystemTable(event)) return null;
    const stored = this.log.append(event as unknown as Parameters<PlaythroughLog["append"]>[0], session, source, now) as StoredEvent | null;
    if (!stored) return null;
    this.catchUp();
    if (LEAD_INPUTS.has(stored.type)) this.leadsCache = null;
    if (PLAN_INPUTS.has(stored.type)) this.planCache = null;
    if (TRAVEL_INPUTS.has(stored.type)) this.travelCache = null;
    if (this.objectiveEngine && this.objectiveEngine.push(stored).length) {
      this.objectivesCache = null;
    }
    if (LEAD_INPUTS.has(stored.type)) this.objectivesCache = null;
    return stored;
  }

  useObjectives(data: ObjectiveData | null): void {
    this.objectiveData = data;
    this.objectiveEngine = data ? new ObjectiveEngine(data.defs, data.phrases) : null;
    if (this.objectiveEngine) for (const e of this.events) this.objectiveEngine.push(e);
    this.objectivesCache = null;
  }

  objectives(): ObjectiveView[] {
    if (!this.objectiveEngine || !this.objectiveData) return [];
    return (this.objectivesCache ??= viewObjectives(
      this.objectiveData.defs,
      this.objectiveData.phrases,
      this.objectiveEngine.all(),
      this.leads(),
    ));
  }
  travel(stars: readonly { x: number; y: number; starClass: number }[] = []): TravelLog {
    return (this.travelCache ??= deriveTravelLog(this.events as StoredEvent[], stars));
  }
  plan(): PlanView {
    return (this.planCache ??= { ...deriveRoute(this.events as StoredEvent[]), learned: learnRate(this.events as StoredEvent[]) });
  }
  leads(): Lead[] {
    return (this.leadsCache ??= deriveLeads(this.events as StoredEvent[]));
  }
  recap(now: number): Recap | null {
    return buildRecap(this.events as StoredEvent[], this.leads(), now);
  }
  journal(limit = 1000): StoredEvent[] {
    return this.events.filter((e) => e.type === "text_line").slice(-limit);
  }
}

/** The journal as Markdown, grouped by message, for keeping (the page makes the file itself). */
export function journalMarkdown(log: PlayLog): string {
  const out = [`# Journal: ${log.campaign}`, ""];
  let lastMessage = -1;
  for (const e of log.events) {
    if (e.type !== "text_line") continue;
    if (e.message !== lastMessage) {
      const where = e.galaxy ? ` at ${e.galaxy.x}, ${e.galaxy.y}` : "";
      out.push("", `**${e.stardate ?? "unknown date"}**${where} (${e.source})`, "");
      lastMessage = e.message;
    }
    out.push(e.text + "  ");
  }
  return out.join("\n") + "\n";
}

/** Where the playthroughs' logs are kept: the kit's PageShelf in the page; anything alike in tests. */
export interface PlayShelf {
  open(key: string, label: string, tagged: boolean): PlaythroughLog & { meta: CampaignMeta };
  list(): CampaignMeta[];
}

/** The playthrough on show, as the panels receive it. */
export interface CampaignView {
  campaign: string | null;
  captain?: string;
  tagged?: boolean;
  createdAt?: string;
  isNew?: boolean;
  otherLogsForCaptain?: number;
  journal: StoredEvent[];
  visits: Visit[];
  planets: PlanetEntry[];
  travel: TravelLog | null;
  leads: Lead[];
  recap: Recap | null;
  now?: number;
  plan: PlanView | null;
  objectives: ObjectiveView[];
  objectivesOn: boolean;
  lastKnown?: { x: number; y: number } | null;
  lastFuel?: number | null;
}

export interface StatusView {
  rom: { revision: string | null; support: string; message: string };
  campaign: string | null;
  snapshots: number;
  frame: number;
  /** Incremented on every discontinuity (saved state loaded, rewind, campaign change). */
  jumps?: number;
}

/** Everything the panels draw from: the game now, the playthrough on show, and the star table. */
export interface SessionView {
  status: StatusView;
  state: TrackedState | null;
  campaign: CampaignView;
  stars: readonly { x: number; y: number; starClass: number }[];
  /** The touch bridge and "Fly here" (pilot.ts), added by the page that owns the player; absent where nothing can press the game's buttons. */
  pilot?: PilotView;
  /** On a planet's surface: the game's own map's things (surfacemap.ts), its picture kept in storage; added by the page companion. */
  surfaceMap?: SurfaceMapView | null;
  /** The game's own look for "Second screen theme: Game" (gamestyle.ts), once read; added by the page companion. */
  gameStyle?: GameStyleView | null;
}

/** What a panel may ask (actions.ts). */
export type SessionAction =
  | { on: "leads"; body: unknown }
  | { on: "plan"; body: unknown }
  | { on: "objectives"; body: unknown }
  /** Start a separate log for an untagged playthrough (nothing is deleted). */
  | { on: "split" };

export interface SessionOptions {
  /** The clock, in milliseconds since 1970; replaceable in tests. */
  now?: () => number;
  /** Names this run of the companion in the log (the host's start time on the PC). */
  session?: string;
  /** What wrote the log's lines: "native" from host.ts, "page" by default. */
  source?: string;
  /** The goals data: undefined for the game's own (checked against the ROM), null to turn goals off. */
  objectives?: ObjectiveData | null;
  /** Untagged playthroughs the player asked to split, by captain (kept by the host). */
  splits?: Record<string, number>;
  /** Called when the split list changes, so the host can keep it. */
  keepSplits?: (splits: Record<string, number>) => void;
}

/** The game's own goals data, with the phrases its spans hold in this ROM; null when it does not fit the ROM. */
export function ownObjectives(rom: Uint8Array): ObjectiveData | null {
  if (validateObjectives(OBJECTIVES, rom).length) return null;
  return { defs: OBJECTIVES.objectives, phrases: phrasesFromRom(OBJECTIVES.objectives, rom) };
}

const EMPTY_CAMPAIGN = (on: boolean): CampaignView => ({
  campaign: null,
  journal: [],
  visits: [],
  planets: [],
  travel: null,
  leads: [],
  recap: null,
  plan: null,
  objectives: [],
  objectivesOn: on,
});

export class StarflightSession {
  readonly identity: ReturnType<typeof identifyRom>;
  private readonly offered: boolean;
  readonly stars: readonly { x: number; y: number; starClass: number }[];
  readonly tracker: SessionTracker;
  readonly session: string;
  private readonly source: string;
  private readonly shelf: PlayShelf;
  private readonly now: () => number;
  private readonly objectiveData: ObjectiveData | null;
  private readonly splits: Record<string, number>;
  private readonly keepSplits: ((s: Record<string, number>) => void) | null;
  private readonly logs = new Map<string, PlayLog>();
  private store: PlayLog | null = null;
  private stateNow: TrackedState | null = null;
  private stateJson = "";
  private lastFrame = 0;
  private snapshots = 0;
  private jumps = 0;
  /** Counts up whenever the game's state changes. */
  stateSerial = 0;
  /** Counts up whenever the playthrough on show or anything built from its log changes. */
  campaignSerial = 0;
  private campaignCache: { serial: number; minute: number; view: CampaignView } | null = null;
  /** Called with every record written to the log. */
  onRecord: ((stored: StoredEvent) => void) | null = null;

  constructor(romFile: Uint8Array, shelf: PlayShelf, options: SessionOptions = {}) {
    this.identity = identifyRom(romFile);
    const id = identify(romFile);
    this.offered = (id.support === "supported" || id.support === "known-unverified") && id.extras !== false;
    const rom = gameImage(romFile);
    this.stars = findStarTable(rom)?.stars ?? [];
    this.tracker = new SessionTracker(rom);
    this.shelf = shelf;
    this.now = options.now ?? (() => Date.now());
    this.session = options.session ?? new Date(this.now()).toISOString();
    this.source = options.source ?? "page";
    this.objectiveData = options.objectives === undefined ? ownObjectives(rom) : options.objectives;
    this.splits = { ...(options.splits ?? {}) };
    this.keepSplits = options.keepSplits ?? null;
  }

  /** The module's own rule (identify), so the log is kept wherever the companion is offered: verified dumps, overdumps, a copy with the code in place. */
  get supported(): boolean {
    return this.offered;
  }
  get current(): PlayLog | null {
    return this.store;
  }
  get state(): TrackedState | null {
    return this.stateNow;
  }

  /** Shows a kept playthrough with no game running. Null when there is none. */
  openLog(key: string): PlayLog | null {
    const meta = this.shelf.list().find((m) => m.key === key);
    if (!meta) return null;
    this.show(this.logFor(meta.key, meta.label, meta.tagged));
    return this.store;
  }

  private logFor(key: string, label: string, tagged: boolean): PlayLog {
    let log = this.logs.get(key);
    if (!log) {
      const isNew = !this.shelf.list().some((m) => m.key === key);
      log = new PlayLog(this.shelf.open(key, label, tagged), isNew);
      log.useObjectives(this.objectiveData);
      this.logs.set(key, log);
    }
    return log;
  }

  private show(log: PlayLog | null): void {
    if (this.store === log) return;
    this.store = log;
    this.campaignSerial++;
  }

  private effectiveKey(s: TrackedState): string {
    if (!s.campaign || s.campaignTagged) return s.campaign;
    const n = this.splits[s.campaign] ?? 0;
    return n ? `${s.campaign}#${n + 1}` : s.campaign;
  }

  private useCampaign(s: TrackedState): void {
    const key = this.effectiveKey(s);
    // No game in progress (title screen, or the captain has no name yet): no playthrough on show.
    if (!key) {
      this.show(null);
      return;
    }
    if (this.store?.campaign === key) return;
    const log = this.logFor(key, s.ship?.captain ?? key, s.campaignTagged);
    this.tracker.addKnownPlanets([...log.planets.values()].map((p) => ({ system: p.system, x: p.x, y: p.y, key: p.key, index: p.index })));
    this.tracker.addKnownSystems([...log.systemsSeen.values()]);
    this.show(log);
  }

  private contextNow(): EventContext {
    const s = this.stateNow;
    return {
      frame: s ? this.lastFrame : 0,
      stardate: s?.stardate?.text ?? null,
      hoursElapsed: s?.stardate?.hoursElapsed ?? null,
      galaxy: s?.lastGalaxy ?? null,
      screen: s?.location.screen ?? null,
      fuel: s?.ship?.fuel ?? null,
      money: s?.ship?.balance ?? null,
    };
  }

  private record(events: LogInput[]): void {
    for (const e of events) {
      const store = this.store;
      if (!store) continue; // nothing is logged before a game is in progress
      const stored = store.append(e, this.session, this.source, this.now());
      if (!stored) continue;
      this.campaignSerial++;
      this.onRecord?.(stored);
    }
  }

  /** Flying over an open lead in hyperspace visits it: an event of its own, so leads stay a function of the log. */
  private checkLeadsPassed(s: TrackedState): void {
    if (!this.store || s.location.class !== "hyperspace" || !s.location.galaxy) return;
    const passed = leadsPassedBy(this.store.leads(), s.location.galaxy);
    if (passed.length)
      this.record(
        passed.map((l) => ({ type: "lead_marked", lead: l.id, state: "visited", auto: "passed", ...this.contextNow() }) as LeadAction),
      );
  }

  /** One work-RAM snapshot (64 KB), in order. */
  snapshot(frame: number, ram: Uint8Array): void {
    this.snapshots++;
    if (!this.supported) return; // never decode with the wrong address table
    const { state: next, events } = this.tracker.onSnapshot(frame, ram);
    this.lastFrame = frame;
    const jumped = events.some((e) => e.type === "state_discontinuity");
    if (jumped) this.jumps++;
    this.useCampaign(next);
    this.record(events);
    this.checkLeadsPassed(next);
    // Landed, but this session never saw the orbit: the planet from the log (the last one orbited).
    const store = this.store;
    if (next.location.class === "surface" && !next.lastPlanet && store?.lastOrbitedKey) {
      const p = store.planets.get(store.lastOrbitedKey);
      if (p && next.location.galaxy && p.system.x === next.location.galaxy.x && p.system.y === next.location.galaxy.y)
        this.tracker.restoreLastPlanet({ system: p.system, x: p.x, y: p.y, key: p.key });
    }
    const json = JSON.stringify(next);
    if (json !== this.stateJson || jumped) {
      this.stateNow = next;
      this.stateJson = json;
      this.stateSerial++;
    }
  }

  /** One event from the watchers or the kit's feed, in order. */
  hook(ev: HookEvent): void {
    if (!this.supported) return;
    this.record(this.tracker.onHook(ev));
  }

  /** Something a panel asked for. Returns the error when the request does not stand. */
  act(action: SessionAction): { ok: true } | { error: string } {
    if (action.on === "split") {
      const s = this.stateNow;
      if (s && s.campaign && !s.campaignTagged) {
        this.splits[s.campaign] = (this.splits[s.campaign] ?? 0) + 1;
        this.keepSplits?.({ ...this.splits });
        this.useCampaign(s);
        // The new log starts from a summary of where the game is, as after a loaded position.
        this.tracker.onHook({ frame: this.lastFrame, kind: "jump", fields: {}, data: new Uint8Array(0) });
      }
      return { ok: true };
    }
    const store = this.store;
    if (!store) return { error: "no playthrough open" };
    const out =
      action.on === "leads"
        ? leadActionFromRequest(action.body, store.leads())
        : action.on === "plan"
          ? planActionFromRequest(action.body, store.plan())
          : action.on === "objectives"
            ? objectiveActionFromRequest(action.body, store.objectives())
            : { error: "unknown request" };
    if ("error" in out) return out;
    this.record([{ ...out.action, ...this.contextNow() } as LogInput]);
    return { ok: true };
  }

  /** The playthrough on show; built again when something changed, or a minute on (the recap's age). */
  campaign(now = this.now()): CampaignView {
    const minute = Math.floor(now / 60_000);
    if (this.campaignCache && this.campaignCache.serial === this.campaignSerial && this.campaignCache.minute === minute)
      return this.campaignCache.view;
    const store = this.store;
    let view: CampaignView;
    if (!store) view = EMPTY_CAMPAIGN(!!this.objectiveData);
    else {
      const meta = store.log.meta;
      const others = this.shelf.list().filter((c) => c.label === meta.label && c.key !== store.campaign).length;
      view = {
        campaign: store.campaign,
        captain: meta.label,
        tagged: meta.tagged,
        createdAt: meta.createdAt,
        isNew: store.isNew && store.events.length < 3,
        otherLogsForCaptain: others,
        journal: store.journal(),
        visits: [...store.visits.values()],
        planets: [...store.planets.values()],
        travel: store.travel(this.stars),
        leads: store.leads(),
        recap: store.recap(now),
        now,
        plan: store.plan(),
        objectives: store.objectives(),
        objectivesOn: !!this.objectiveData,
        lastKnown: (store.events.findLast((e) => e.galaxy) as EventContext | undefined)?.galaxy ?? null,
        lastFuel: (store.events.findLast((e) => typeof (e as EventContext).fuel === "number") as EventContext | undefined)?.fuel ?? null,
      };
    }
    this.campaignCache = { serial: this.campaignSerial, minute, view };
    return view;
  }

  status(): StatusView {
    return {
      rom: {
        revision: this.identity.revision ?? null,
        support: this.supported ? "supported" : this.identity.support,
        message: this.identity.message,
      },
      campaign: this.store?.campaign ?? null,
      snapshots: this.snapshots,
      frame: this.lastFrame,
      jumps: this.jumps,
    };
  }

  view(): SessionView {
    return { status: this.status(), state: this.stateNow, campaign: this.campaign(), stars: this.stars };
  }
}
