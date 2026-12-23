// Might and Magic II's companion as one piece of plain logic: work-RAM snapshots in, every panel's
// view out, with the records it keeps between sessions (the automap with its notes, the foes met)
// and the settings its panels obey. Pure (no Node, no browser), so the Node host on the PC
// (host.ts, which keeps the records as files) and the page host (companion/pagepanels.ts, which
// keeps them in the page's IndexedDB) run the same code.

import { Bestiary, battleView, bestiaryView, compareOn, foeLevel, gearView, readTables } from "./foes.ts";
import type { BattleView, BestiaryView, FoeLevel, GearView, Tables } from "./foes.ts";
import { Automap, areaOf, automapMode, isDemo, onMap, partyView } from "./panels.ts";
import type { AutomapMode, AutomapView, MemberView } from "./panels.ts";
import { MARK, mendAutomap, mendHirelings, openRecord, wayBefore } from "./mend.ts";
import { notesLevel } from "./places.ts";
import type { NotesLevel } from "./places.ts";
import { calendarView, hereView, skillsCheck, worldView } from "./world.ts";
import type { CalendarView, HereView, SkillLine, WorldView } from "./world.ts";
import {
  JOURNAL_FILE,
  Journal,
  LAST_TIME_EVERY_MS,
  LAST_TIME_FILE,
  journalFilter,
  journalView,
  lastTimeFrom,
  lastTimeOf,
  recapView,
} from "./story.ts";
import type { JournalFilter, JournalView, LastTime, RecapView } from "./story.ts";
import { questLevel, questView } from "./quests.ts";
import { flagSet } from "./flags.ts";
import type { QuestLevel, QuestView } from "./quests.ts";
import { priceView, readPriceTables } from "./prices.ts";
import type { PriceTables } from "./prices.ts";
import { spellBookView, suitLines, spellLevel, spellNames } from "./spells.ts";
import type { SpellBookView, SpellLevel } from "./spells.ts";
import { HireRecord, hireLevel, hireView, sceneOf, shopLists, townView } from "./town.ts";
import type { HireLevel, HireView, Scene, TownView } from "./town.ts";
import { bansOf, isTown } from "./places.ts";
import { CODEX_OFF, codexOn, codexSection, codexView } from "./codex.ts";
import type { CodexSection, CodexView } from "./codex.ts";
import { calendarOf } from "./panels.ts";
import { layoutChecked, layoutOn, layoutView } from "./layout.ts";
import { Walks } from "./walks.ts";
import type { LayoutView } from "./layout.ts";
import { Walker, walkOn, walkRefusal, wayFor } from "./walk.ts";
import type { Held, WalkView } from "./walk.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";

/** The names the records are kept under: files in the companion folder on the PC, keys in IndexedDB in the page. */
export const AUTOMAP_FILE = "automap.json";
export const BESTIARY_FILE = "bestiary.json";
export const SETTINGS_FILE = "settings.json";
export const HIRELINGS_FILE = "hirelings.json";

/** The settings the panels obey. All start as the original game but the quest log, which starts at Seen. */
export interface Settings {
  automap: AutomapMode;
  /** Full layout (layout.ts): the whole area under the walked squares; off, as the original game, unless asked. */
  layout: boolean;
  notes: NotesLevel;
  foes: FoeLevel;
  compare: boolean;
  /** The item picked for the compare, or 0. */
  item: number;
  /** The quest log's reveal level: Seen (only what the party has met) unless asked. */
  quests: QuestLevel;
  /** The journal: every line, or this area's. */
  journal: JournalFilter;
  /** Words the journal's lines must hold ("" for all). */
  search: string;
  /** The spell book: off, the spells known, or those and where the rest are sold. */
  spells: SpellLevel;
  /** The hireling roster: off, the ones met, or all 24. */
  hirelings: HireLevel;
  /** Tap to walk (towns only): off, as the original game, unless asked. */
  walk: boolean;
  /** The codex (codex.ts): off, as the original game, unless asked; then the section, the words searched for and the entry opened (-1 for none). */
  codex: boolean;
  codexSection: CodexSection;
  codexQuery: string;
  codexEntry: number;
}

export const ORIGINAL: Settings = {
  automap: "with",
  layout: false,
  notes: "off",
  foes: "off",
  compare: false,
  item: 0,
  quests: "seen",
  journal: "all",
  search: "",
  spells: "off",
  hirelings: "off",
  walk: false,
  codex: false,
  codexSection: "foes",
  codexQuery: "",
  codexEntry: -1,
};

/** Settings from anything (a query, a kept record): whatever is not a known value is as the original game. */
export function settingsFrom(saved: unknown): Settings {
  const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const item = Number(s.item);
  return {
    automap: automapMode(text(s.automap)),
    layout: layoutOn(s.layout),
    notes: notesLevel(text(s.notes)),
    foes: foeLevel(text(s.foes)),
    compare: s.compare === true || compareOn(text(s.compare)),
    item: Number.isInteger(item) && item > 0 && item < 256 ? item : 0,
    quests: questLevel(text(s.quests)),
    journal: journalFilter(text(s.journal)),
    search: (text(s.search) ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
    spells: spellLevel(text(s.spells)),
    hirelings: hireLevel(text(s.hirelings)),
    walk: walkOn(s.walk),
    codex: codexOn(s.codex),
    codexSection: codexSection(s.codexSection),
    codexQuery: (text(s.codexQuery) ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
    codexEntry:
      Number.isInteger(s.codexEntry) && (s.codexEntry as number) >= 0 && (s.codexEntry as number) < 256 ? (s.codexEntry as number) : -1,
  };
}

/** Every panel's view of one moment. */
export interface CompanionViews {
  battle: BattleView;
  bestiary: BestiaryView;
  gear: GearView;
  party: MemberView[];
  automap: AutomapView;
  /** The whole area, for drawing only: the ways and Tap to walk use `automap`. */
  layout: LayoutView;
  world: WorldView;
  skills: SkillLine[];
  here: HereView;
  calendar: CalendarView;
  journal: JournalView;
  quests: QuestView;
  /** The "Last time" card, when the player was away an hour or more before this session. */
  recap: RecapView;
  /** What the party is doing (walking, at a town's service, in a fight, resting): the panel surface follows it. */
  scene: Scene;
  spells: SpellBookView;
  hirelings: HireView;
  town: TownView;
  /** Tap to walk: the setting, whether a walk can be asked for here, and the walk under way (walk.ts). */
  walk: WalkView;
  /** The codex (codex.ts); with the Codex setting off it is the empty view and nothing shows it. */
  codex: CodexView;
}

/** The pins a touch can drop on a square where a note cannot be typed: a short fixed list. */
export const STOCK_PINS = ["locked", "come back", "danger", "shop", "quest"];

export class Companion {
  readonly automap = new Automap();
  /** Who walked where in this playthrough (visits.ts), kept whether Full layout is on or off. */
  readonly visits: Walks;
  private readonly rom: Uint8Array | null;
  readonly bestiary = new Bestiary();
  readonly journal = new Journal();
  readonly hires = new HireRecord();
  /** Tap to walk: the one walk under way, pressed by the page that owns the player (walk.ts). */
  readonly walker = new Walker();
  /** The names of the spells, read from the ROM; null for a ROM they cannot be read from. */
  readonly spellNames: string[] | null;
  /** The temples' and training grounds' price tables from the ROM, or null. */
  readonly prices: PriceTables | null;
  /** The blacksmiths' lists from the ROM, or null. */
  readonly shop: number[][][] | null;
  /** The town the party is in, or was in last (-1 before one). */
  lastTown = -1;
  private lastLine: unknown = null;
  /** The card for this session, made once from what was kept when the companion opened. */
  readonly recap: RecapView;
  private readonly now: () => number;
  private lastTime: LastTime | null = null;
  private lastTimeKeptAt = -Infinity;
  /** The record of last time as it was kept; `visits` in it is the number of the record of walked squares in use. */
  private lastTimeKept: unknown;
  private walksKnown(): number {
    const n = Number((this.lastTimeKept as { visits?: unknown } | null | undefined)?.visits);
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }
  /** The foe and item tables out of the player's own ROM; null for a ROM they cannot be read from. */
  readonly tables: Tables | null;
  party: MemberView[] = [];
  /** The names the two records are kept under (mend.ts). */
  private readonly automapFile: string;
  private readonly hiresFile: string;

  /** `kept` holds the records of earlier sessions by name; one that is not the right shape is left out. */
  constructor(rom: Uint8Array | null, kept: Record<string, unknown> = {}, now: () => number = Date.now) {
    this.tables = rom && rom.length ? readTables(rom) : null;
    this.spellNames = rom && rom.length ? spellNames(rom) : null;
    this.shop = rom && rom.length ? shopLists(rom, this.tables) : null;
    this.prices = rom && rom.length ? readPriceTables(rom) : null;
    const hires = openRecord(kept, HIRELINGS_FILE);
    this.hiresFile = hires.file;
    this.hires.load(hires.value);
    if (hires.mend) mendHirelings(this.hires.met);
    this.now = now;
    const automap = openRecord(kept, AUTOMAP_FILE);
    this.automapFile = automap.file;
    this.automap.load(automap.value);
    if (automap.mend) mendAutomap(this.automap.areas, kept[HIRELINGS_FILE]);
    this.automap.changed = automap.mend;
    // From here on: the squares from before each save kept its own map are the mended ones.
    this.rom = rom && rom.length ? rom : null;
    this.lastTimeKept = kept[LAST_TIME_FILE];
    this.visits = new Walks(kept, this.walksKnown(), lastTimeFrom(this.lastTimeKept), this.automap.areas, wayBefore(kept[AUTOMAP_FILE]));
    this.bestiary.load(kept[BESTIARY_FILE]);
    this.journal.load(kept[JOURNAL_FILE]);
    // A hireling named in a line kept in an earlier session was met then (a record from earlier has none).
    for (const e of this.journal.entries) this.hires.seeText(e.text, e.area, e.day ? { day: e.day, year: e.year } : null);
    this.hires.changed = hires.mend;
    this.lastLine = this.journal.entries.at(-1) ?? null;
    this.recap = recapView(lastTimeFrom(kept[LAST_TIME_FILE]), this.journal, now());
  }

  /** One snapshot of work RAM. */
  observe(ram: Uint8Array): void {
    this.party = isDemo(ram) ? [] : partyView(ram);
    this.automap.observe(ram);
    this.visits.observe(ram, layoutChecked(ram, this.rom), this.party);
    if (this.party.length && onMap(ram)) {
      const now = this.now();
      this.bestiary.observe(ram, areaOf(ram));
      this.journal.observe(ram, now);
      const area = areaOf(ram);
      if (isTown(area)) this.lastTown = area;
      const when = calendarOf(ram);
      const line = this.journal.entries.at(-1) ?? null;
      if (line && line !== this.lastLine) this.hires.seeText(line.text, line.area, when);
      this.lastLine = line;
      for (const m of this.party) this.hires.see(m.name, m.level, area, when);
      this.lastTime = lastTimeOf(ram, this.party, now);
      // The first is kept a minute into play (a page opened and closed at once leaves the record of last time alone).
      if (this.lastTimeKeptAt === -Infinity) this.lastTimeKeptAt = now;
    }
  }

  /** Whether a member carries or wears an item of this name (the ROM's own names); null without the tables. */
  carries(name: string): boolean | null {
    if (!this.tables) return null;
    const want = name.toLowerCase();
    const index = this.tables.items.findIndex((i) => !!i && i.name.toLowerCase() === want);
    if (index < 0) return null;
    return this.party.some((m) => m.worn.includes(index) || m.pack.includes(index));
  }

  /** Writes, replaces or (with empty text) removes the note or pin on a square. */
  note(area: number, x: number, y: number, text: string): void {
    if (Number.isInteger(area) && Number.isInteger(x) && Number.isInteger(y) && typeof text === "string")
      this.automap.note(area, x, y, text);
  }

  /**
   * Tap to walk: starts the walk to a square of the area the party is in, by the way the automap
   * knows at the setting given (wayFor). Refused, with the reason as the walk's line, when the
   * setting is off, outside a town, or with no way known.
   */
  walkTo(s: Settings, area: number, x: number, y: number): void {
    const map = this.automap.view(s.automap);
    const refused = walkRefusal(s.walk, map);
    if (refused) return void this.walker.refuse(refused);
    if (!Number.isInteger(x) || !Number.isInteger(y) || area !== map.area)
      return void this.walker.refuse("That square is not in the area the party is in.");
    this.walker.start(this.automap.latest(), wayFor(map, { x, y }));
  }

  /** Hands each record that has changed since the last call to `keep`, by its name. */
  flush(keep: (name: string, value: unknown) => void, closing = false): void {
    if (this.automap.changed) {
      this.automap.changed = false;
      keep(this.automapFile, { ...this.automap.save(), ...MARK });
    }
    this.keepWalks(keep, closing);
    if (this.bestiary.changed) {
      this.bestiary.changed = false;
      keep(BESTIARY_FILE, this.bestiary.save());
    }
    if (this.hires.changed) {
      this.hires.changed = false;
      keep(this.hiresFile, { ...this.hires.save(), ...MARK });
    }
    if (this.journal.changed) {
      this.journal.changed = false;
      keep(JOURNAL_FILE, this.journal.save());
    }
    if (this.lastTime && this.lastTime.at - this.lastTimeKeptAt >= LAST_TIME_EVERY_MS) this.keepLastTime(keep);
  }

  /** Writes what is new of the walked squares: also as soon as the watch tells it, since at high speed the panel's next look can be steps away. */
  keepWalks(keep: (name: string, value: unknown) => void, closing = false): void {
    const visits = this.visits.due(this.now(), closing);
    if (visits.length) {
      if (!this.visits.unread) for (const [name, value] of visits) keep(name, value);
      // Said beside it at once, so that a lost file is never taken for a first start.
      if (this.walksKnown() !== this.visits.n) {
        if (lastTimeFrom(this.lastTimeKept)) {
          this.lastTimeKept = { ...(this.lastTimeKept as object), visits: this.visits.n };
          keep(LAST_TIME_FILE, this.lastTimeKept);
        } else if (this.visits.watching) this.keepLastTime(keep);
      }
    }
  }

  /** Keeps where the party is now (when the game page or the server closes), for the next "Last time". */
  keepLastTime(keep: (name: string, value: unknown) => void): void {
    if (!this.lastTime) return;
    this.lastTimeKeptAt = this.lastTime.at;
    this.lastTimeKept = { ...this.lastTime, visits: this.visits.n };
    keep(LAST_TIME_FILE, this.lastTimeKept);
  }

  /** Every panel's view of the latest snapshot, as the settings ask for it. */
  views(s: Settings): CompanionViews {
    const ram = this.automap.latest();
    const live = ram && this.party.length ? ram : null;
    const automap = this.automap.view(s.automap);
    const town = this.townNow(live, s);
    const bestiary = bestiaryView(this.tables, this.bestiary, s.foes);
    const spells = spellBookView(
      this.spellNames,
      this.party,
      live && onMap(live) ? { area: areaOf(live), fighting: sceneOf(live) === "battle", bans: bansOf(areaOf(live)) } : null,
      s.spells,
    );
    return {
      battle: battleView(live, this.tables, this.bestiary, s.foes, (foe) => suitLines(this.spellNames, this.party, foe)),
      bestiary,
      gear: gearView(this.tables, this.party, s.compare, s.item),
      party: this.party,
      automap,
      layout: layoutView(s.layout, ram, this.rom, this.visits),
      world: worldView(this.automap, s.automap, s.notes),
      skills: live ? skillsCheck(live, s.notes) : [],
      here: hereView(this.automap, s.notes),
      calendar: live ? calendarView(live) : { text: "", day: 0, year: 0, warnings: [] },
      journal: journalView(this.journal, s.journal, s.search, live && onMap(live) ? areaOf(live) : null),
      quests: questView(s.quests, {
        shownAt: (area, x, y) => this.journal.shownAt(area, x, y),
        near: (area, x, y) => this.automap.near(area, x, y),
        visited: (area) => this.automap.areas.has(area),
        century: (hundreds) => this.journal.centuries.has(hundreds),
        carries: (name) => this.carries(name),
        flag: (flag) => (live ? flagSet(live, flag) : null),
      }),
      recap: this.recap,
      scene: sceneOf(live),
      spells,
      hirelings: hireView(this.hires, this.party, s.hirelings),
      town,
      walk: this.walker.view(s.walk, automap),
      codex: s.codex
        ? codexView(
            { on: true, section: s.codexSection, query: s.codexQuery, entry: s.codexEntry },
            {
              tables: this.tables,
              spellNames: this.spellNames,
              party: this.party,
              bestiary,
              book: spells,
              spellLevel: s.spells,
              compare: s.compare,
              town,
              notes: s.notes,
              visited: (area) => this.automap.areas.has(area),
              near: (area, x, y) => this.automap.near(area, x, y),
            },
          )
        : CODEX_OFF,
    };
  }

  /** The town board for the town the party is in, or was in last. */
  private townNow(live: Uint8Array | null, s: Settings): TownView {
    const inside = !!live && onMap(live) && isTown(areaOf(live));
    const area = inside ? areaOf(live!) : this.lastTown;
    const party = live && inside ? { x: live[0xf3a4], y: live[0xf3a6] } : null;
    const board = townView(
      area,
      inside,
      party,
      s.notes,
      (x, y) => this.automap.near(area, x, y),
      this.shop,
      this.tables,
      this.party,
      s.compare,
    );
    return board.on && this.prices ? { ...board, prices: priceView(this.prices, area, this.party) } : board;
  }
}

/** What the panels in the page draw: every view, and the settings that made them. */
export interface PageViews extends CompanionViews {
  settings: Settings;
  /** The running game's window look (gamestyle.ts), when read. */
  gameStyle?: GameStyleView | null;
}

/** What a panel may ask of the logic in the page: a pin or note on a square, or a setting changed. */
export type PanelAction =
  | { kind: "note"; area: number; x: number; y: number; text: string }
  | { kind: "set"; settings: Partial<Record<keyof Settings, unknown>> }
  /** Tap to walk: walk to a square of the area the party is in, or stop the walk under way. */
  | { kind: "walk"; area: number; x: number; y: number }
  | { kind: "stopwalk" };

/**
 * The companion run inside the page: the records and the settings come from what was kept
 * (`setup.kept`) and go back through `setup.keep`. `act` takes a PanelAction; anything else is
 * ignored.
 */
export function openCompanion(
  setup: { rom: Uint8Array | null; kept: Record<string, unknown>; keep(name: string, value: unknown): void },
  now: () => number = Date.now,
): {
  observe(ram: Uint8Array): PageViews;
  event(ev: HookEvent): void;
  act(action: unknown): void;
  pad(ram: Uint8Array, held: Held): number;
} {
  const companion = new Companion(setup.rom, setup.kept, now);
  let settings = settingsFrom(setup.kept[SETTINGS_FILE]);
  let gameStyle: GameStyleView | null = null;
  return {
    observe(ram) {
      companion.observe(ram);
      companion.flush(setup.keep);
      const views = { ...companion.views(settings), settings };
      return gameStyle ? { ...views, gameStyle } : views;
    },
    event(ev) {
      companion.visits.event(ev.kind, ev.fields);
      if (companion.visits.watching) companion.keepWalks(setup.keep);
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    act(action) {
      if (!action || typeof action !== "object") return;
      const a = action as Record<string, unknown>;
      if (a.kind === "note") {
        companion.note(a.area as number, a.x as number, a.y as number, a.text as string);
        companion.flush(setup.keep);
      } else if (a.kind === "set" && a.settings && typeof a.settings === "object") {
        settings = settingsFrom({ ...settings, ...(a.settings as object) });
        setup.keep(SETTINGS_FILE, settings);
        if (!settings.walk) companion.walker.stop("Stopped: Tap to walk was turned off.");
      } else if (a.kind === "walk") {
        companion.walkTo(settings, a.area as number, a.x as number, a.y as number);
      } else if (a.kind === "stopwalk") {
        companion.walker.stop("Stopped.");
      }
    },
    // Once a frame, from the player's input path: the button the walk holds now (0 for none).
    pad(ram, held) {
      return settings.walk ? companion.walker.pad(ram, held) : 0;
    },
  };
}
