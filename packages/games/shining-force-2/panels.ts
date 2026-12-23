// What the companion's panels show, built only from a playthrough's log (the events stored by
// host.ts) and, for the battle panel, the live state. Pure: the
// host replays the log through `PanelModel` when a playthrough opens and then feeds it every new
// event; the tests feed it invented events.
//
// This file is the data contract between the host and the companion's page
// (companion/page.ts and companion/panels/*.ts): `PanelView`, `JournalLine`, `LiveView`.
//
// What is shown: members once they have joined (the decoder reads joined members only); a battle whole,
// every unit and the ground (never held back); a map drawn where "map_seen" marked it (seen.ts), as a
// map fills in while it is explored. Names come from the host's NameBook, for what these records hold
// (names.ts).

import type { BattleResult } from "./tracker.ts";
import type { Battle, BattleUnit, Condition, ItemSlot, Member, SpellSlot } from "./decode.ts";
import type { NameKind } from "./names.ts";
import { MAP_BLOCKS } from "./map.ts";
import { decodeSquares, encodeSquares } from "./seen.ts";
import { portraitMember } from "./portraits.ts";
import type { Forecast } from "./forecast.ts";
import type { Chest, ItemInfo, SpellInfo } from "./romdata.ts";

export const VIEW_VERSION = 1;

/** An event as the log holds it (store.ts adds schema, campaign, session, source, seq). */
export interface LoggedEventLike {
  type: string;
  seq?: number;
  frame?: number;
  map?: number;
  battle?: number | null;
  scene?: string;
  session?: string;
  /** Wall-clock time the host stored it (ISO), when known. */
  at?: string;
  [field: string]: unknown;
}

export interface LevelUp {
  level: number;
  gains: { hp: number; mp: number; attack: number; defence: number; agility: number };
  /** Spell learned with this level (index), when the records showed one new. */
  spellLearned: number | null;
  /** Class changed with this level (a promotion), when the records showed it. */
  classFrom: number | null;
  at: string | null;
  battle: number | null;
}

export interface RosterMember extends Member {
  /** Classes this member has had, oldest first. */
  classes: number[];
  joinedAt: string | null;
  /** Its picture on the map (art.ts "s" and this number); filled in by the host. */
  sprite?: number;
}

export interface ShopVisit {
  shop: number;
  map: number;
  items: number[];
  times: number;
  firstAt: string | null;
  lastAt: string | null;
}

export interface BattleTurnRecord {
  round: number;
  combatant: number;
}

export interface BattleRecord {
  /** 1, 2, 3 … in the order fought in this playthrough. */
  attempt: number;
  battleIndex: number;
  map: number;
  startedAt: string | null;
  endedAt: string | null;
  result: BattleResult | "in progress" | "interrupted";
  rounds: number;
  turns: BattleTurnRecord[];
  /** Units that fell, in order. Enemies only if seen before. */
  fell: { combatant: number; side: "ally" | "enemy"; kind: number; round: number }[];
  /** Enemies seen, by combatant: their kind. */
  enemiesSeen: { combatant: number; kind: number }[];
  levelUps: { member: number; level: number }[];
  /** Sequence numbers of the battle's message lines in the journal. */
  lines: number[];
  moneyDelta: number;
}

export interface MapRecord {
  map: number;
  /** Squares seen so far. */
  squares: number;
  /** Seen squares, rows of runs (seen.ts). */
  seen: string;
  /** The smallest rectangle of squares holding everything seen, or null. */
  bounds: { x0: number; y0: number; x1: number; y1: number } | null;
  visits: number;
  lastPosition: { x: number; y: number } | null;
  firstAt: string | null;
  lastAt: string | null;
  /** A picture of the map was stored (its squares are drawn only where seen). */
  picture: boolean;
  /** Battles fought here (battle indexes). */
  battles: number[];
  /** Chests on ground already seen; filled in by the host. */
  chests?: (Chest & { taken: boolean })[];
}

export interface JournalLine {
  seq: number;
  at: string | null;
  frame: number;
  map: number;
  battle: number | null;
  kind: string;
  /** Portrait index, or null. */
  speaker: number | null;
  text: string;
}

export interface Recap {
  /** The session before this one: when it began and ended, and how long since. */
  from: string;
  to: string;
  awayMs: number;
  maps: number[];
  battles: { battleIndex: number; result: string }[];
  levels: { member: number; level: number }[];
  joined: number[];
  lines: number;
  saves: number;
  /** The last few journal lines of that session (sequence numbers). */
  lastLines: number[];
}

export interface PanelView {
  version: number;
  playthrough: string;
  label: string;
  roster: RosterMember[];
  growth: Record<number, LevelUp[]>;
  /** The Caravan's items, by index; null before the first record. */
  storage: { items: number[] } | null;
  money: number | null;
  shops: ShopVisit[];
  battles: BattleRecord[];
  maps: MapRecord[];
  labels: { map: Record<number, string>; speaker: Record<number, string> };
  /** Names the player's records allow (names.ts), by kind and index. Filled in by the host. */
  names: Record<NameKind, Record<number, string>>;
  /** What the cartridge says of the items held or offered (by index) and the spells known ("index:level"). Filled in by the host. */
  facts?: { items: Record<number, ItemInfo>; spells: Record<string, SpellInfo> };
  recap: Recap | null;
  /** How many journal lines there are (they travel separately). */
  lineCount: number;
  saves: { slot: number; at: string | null }[];
}

/** One unit on the live battle panel. */
export interface LiveUnit {
  combatant: number;
  side: "ally" | "enemy";
  kind: number;
  x: number;
  y: number;
  hp: number;
  hpMax: number;
  mp: number;
  mpMax: number;
  level: number;
  attack: number;
  defence: number;
  agility: number;
  move: number;
  items: ItemSlot[];
  spells: SpellSlot[];
  condition: Condition | null;
  /** The nearest and farthest square its attack reaches. */
  attackReach: [number, number];
  /** Its picture on the map (art.ts "s" and this number). */
  sprite: number;
}

export interface LiveBattle {
  index: number;
  area: { x: number; y: number; width: number; height: number };
  map: number;
  units: LiveUnit[];
  /** This round's order; `done` for turns already taken. */
  order: { combatant: number; side: "ally" | "enemy"; kind: number; done: boolean; fallen: boolean }[];
  /** True when the order is the game's own list for this round (it is null until the game builds it). */
  orderKnown: boolean;
  round: number;
  /** Whose turn it is: a combatant in `units`, or null between turns. */
  turn: number | null;
  /** What the turn is waiting for (scene.ts's detail: "moving", "menu", "target", "target spell" ...), or "scene" while an attack's own scene shows. */
  acting: string;
  /** The enemy whose fall wins the battle, or null when all must fall. */
  leader: number | null;
  /** Terrain type per square of the battle area (row by row, width x height); -2 for no ground. */
  terrain: number[];
  cursor: { x: number; y: number } | null;
  /** While the game shows a move range: 1 per square (as `terrain`) the moving unit can reach. */
  reach?: number[] | null;
  /** Land effect in percent per square for the unit whose turn it is, -1 where it cannot stand. */
  land?: number[] | null;
  /** Per square: 1 where some enemy could walk up and strike (while an ally is to act). */
  danger?: number[] | null;
  /** The attack, spell or item being aimed at the unit under the cursor, or under way (forecast.ts). */
  forecast?: Forecast | null;
  /** While an ally is to act: what its plain attack would do to each enemy. */
  attacks?: Record<number, Forecast> | null;
}

/** A shop's list on screen: the items, and the one the game's marker stands on. */
export interface LiveShop {
  items: number[];
  chosen: number | null;
}

export interface LiveView {
  connected: boolean;
  scene: string;
  frame: number;
  map: number | null;
  position: { x: number; y: number; facing: number } | null;
  money: number | null;
  battle: LiveBattle | null;
  shop?: LiveShop | null;
  /** False before a game is under way (power-on, the title screen): the panels then show nothing of the last session. */
  playing?: boolean;
}

/**
 * What the game is doing, for following the game: walking about
 * (and talking or watching a scene there), a battle (its map or an attack's scene), a menu (the
 * field menu or a church), a shop; null between scenes, on the title screens or with no game.
 */
export type PageScene = "walking" | "battle" | "menu" | "shop";

/** The scene from the live view (scene kinds: scene.ts; "battle-map (moving) [ally]" and so on). Pure. */
export function sceneOf(live: Pick<LiveView, "scene" | "battle"> | null | undefined): PageScene | null {
  if (!live) return null;
  const kind = /^[a-z-]*/.exec(typeof live.scene === "string" ? live.scene : "")![0];
  if (kind === "battle-map" || kind === "battle-scene" || live.battle) return "battle";
  if (kind === "shop") return "shop";
  if (kind === "menu" || kind === "church") return "menu";
  if (kind === "exploring" || kind === "conversation" || kind === "scripted") return "walking";
  return null;
}

/** The panel that suits a scene: the battle grid in a battle, the map walking, items in a shop, the party in a menu. Pure. */
export function panelFor(scene: PageScene | null): string | null {
  return scene === "battle" ? "battle" : scene === "walking" ? "maps" : scene === "shop" ? "items" : scene === "menu" ? "party" : null;
}

const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const intList = (v: unknown): number[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 256) : [];

function boundsOf(grid: Uint8Array): MapRecord["bounds"] {
  let x0 = MAP_BLOCKS,
    y0 = MAP_BLOCKS,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < MAP_BLOCKS; y++)
    for (let x = 0; x < MAP_BLOCKS; x++) {
      if (!grid[y * MAP_BLOCKS + x]) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

export class PanelModel {
  playthrough: string;
  label: string;
  private roster = new Map<number, RosterMember>();
  private growth = new Map<number, LevelUp[]>();
  private storage: number[] | null = null;
  private money: number | null = null;
  private shops = new Map<string, ShopVisit>();
  private battles: BattleRecord[] = [];
  private maps = new Map<number, MapRecord & { grid: Uint8Array }>();
  private labels = { map: {} as Record<number, string>, speaker: {} as Record<number, string> };
  readonly journal: JournalLine[] = [];
  private saves: { slot: number; at: string | null }[] = [];
  /** What was seen of each map when the game last saved each of its slots (for a load of that slot). */
  private slotSeen = new Map<number, Map<number, Uint8Array>>();
  /** Indexes the records hold, for the names the page may be sent. */
  readonly held: Record<NameKind, Set<number>> = { item: new Set(), class: new Set(), spell: new Set(), ally: new Set(), enemy: new Set() };
  /** Sessions in order, with what each did (for the recap). */
  private sessions: { id: string; first: string | null; last: string | null; firstSeq: number; lastSeq: number }[] = [];
  /** Counts up whenever the view changes. */
  version = 0;
  /** Events that could not be read (malformed): counted, never thrown. */
  skipped = 0;

  private readonly cornerOf: (battle: number) => { x: number; y: number } | null;

  /** `cornerOf` gives the place of a battle's field on its map (for a log that counts its squares from the field's own corner). */
  constructor(playthrough: string, label = playthrough, cornerOf: (battle: number) => { x: number; y: number } | null = () => null) {
    this.playthrough = playthrough;
    this.label = label;
    this.cornerOf = cornerOf;
  }

  /** The battle being fought, if the log says one is. */
  get openBattle(): BattleRecord | null {
    const b = this.battles[this.battles.length - 1];
    return b && b.result === "in progress" ? b : null;
  }

  /** The seen squares of a map, 64 x 64 (1 = seen). */
  seenGrid(map: number): Uint8Array | null {
    const m = this.maps.get(map);
    return m ? m.grid : null;
  }

  private mapRecord(map: number): MapRecord & { grid: Uint8Array } {
    let m = this.maps.get(map);
    if (!m) {
      m = {
        map,
        squares: 0,
        seen: "",
        bounds: null,
        visits: 0,
        lastPosition: null,
        firstAt: null,
        lastAt: null,
        picture: false,
        battles: [],
        grid: new Uint8Array(MAP_BLOCKS * MAP_BLOCKS),
      };
      this.maps.set(map, m);
    }
    return m;
  }

  private holdMember(m: Member): void {
    this.held.ally.add(m.index);
    this.held.class.add(m.class);
    for (const it of m.items) this.held.item.add(it.index);
    for (const sp of m.spells) this.held.spell.add(sp.index);
  }

  private setMember(raw: unknown, at: string | null): void {
    const m = raw as Member;
    if (!m || typeof m !== "object" || !Number.isInteger(m.index) || m.index < 0 || m.index >= 32) throw new Error("bad member");
    const items: ItemSlot[] = Array.isArray(m.items) ? m.items.filter((i) => i && Number.isInteger(i.index)) : [];
    const spells: SpellSlot[] = Array.isArray(m.spells) ? m.spells.filter((s) => s && Number.isInteger(s.index)) : [];
    const was = this.roster.get(m.index);
    const classes = was ? was.classes.slice() : [];
    if (!classes.includes(m.class)) classes.push(m.class);
    // A level gained between two records: note a new spell and a change of class on it.
    if (was) {
      const ups = this.growth.get(m.index);
      const last = ups && ups[ups.length - 1];
      if (last && last.level === m.level) {
        const newSpell = spells.find((s) => !was.spells.some((o) => o.index === s.index));
        if (newSpell && last.spellLearned === null) last.spellLearned = newSpell.index;
        if (was.class !== m.class && last.classFrom === null) last.classFrom = was.class;
      }
    }
    const member: RosterMember = { ...m, items, spells, classes, joinedAt: was ? was.joinedAt : at };
    this.roster.set(m.index, member);
    this.holdMember(member);
  }

  /** Takes one logged event. Malformed events are counted in `skipped` and otherwise ignored. */
  apply(e: LoggedEventLike): void {
    try {
      this.take(e);
      this.version++;
    } catch {
      this.skipped++;
    }
  }

  private take(e: LoggedEventLike): void {
    const at = str(e.at);
    const seq = num(e.seq);
    if (typeof e.session === "string") {
      const s = this.sessions[this.sessions.length - 1];
      if (!s || s.id !== e.session) this.sessions.push({ id: e.session, first: at, last: at, firstSeq: seq, lastSeq: seq });
      else {
        s.last = at ?? s.last;
        s.lastSeq = seq;
      }
    }
    let open = this.openBattle;
    // A battle's details with no battle open (the log began, or a saved state was loaded, in the
    // middle of it): the battle is open from here on.
    if (
      (e.type === "enemy_seen" || e.type === "battle_round" || e.type === "battle_turn" || e.type === "unit_fell") &&
      Number.isInteger(e.battleIndex) &&
      (!open || open.battleIndex !== e.battleIndex)
    ) {
      if (open) open.result = "interrupted";
      open = {
        attempt: this.battles.length + 1,
        battleIndex: e.battleIndex as number,
        map: num(e.map),
        startedAt: at,
        endedAt: null,
        result: "in progress",
        rounds: 0,
        turns: [],
        fell: [],
        enemiesSeen: [],
        levelUps: [],
        lines: [],
        moneyDelta: 0,
      };
      this.battles.push(open);
    }
    switch (e.type) {
      case "member_joined": {
        const i = num(e.member, -1);
        if (i < 0 || i >= 32) throw new Error("bad member");
        if (!this.roster.has(i)) this.held.ally.add(i);
        break;
      }
      case "party_update": {
        const members = Array.isArray(e.members) ? e.members : [];
        if (e.full === true) {
          const keep = new Set(members.map((m) => (m as Member).index));
          for (const i of [...this.roster.keys()]) if (!keep.has(i)) this.roster.delete(i);
        }
        for (const m of members) this.setMember(m, at);
        for (const i of intList(e.left)) this.roster.delete(i);
        break;
      }
      case "level_gained": {
        const i = num(e.member, -1);
        if (i < 0 || i >= 32) throw new Error("bad member");
        const g = (e.gains ?? {}) as Record<string, unknown>;
        const list = this.growth.get(i) ?? [];
        const level = num(e.level);
        // The same level seen again (a state loaded from before it) is not a second gain.
        if (!list.some((l) => l.level === level)) {
          list.push({
            level,
            gains: { hp: num(g.hp), mp: num(g.mp), attack: num(g.attack), defence: num(g.defence), agility: num(g.agility) },
            spellLearned: null,
            classFrom: null,
            at,
            battle: typeof e.battle === "number" ? e.battle : null,
          });
          list.sort((a, b) => a.level - b.level);
          this.growth.set(i, list);
        }
        if (open) open.levelUps.push({ member: i, level });
        break;
      }
      case "item_gained":
      case "item_lost":
        if (Number.isInteger(e.item) && (e.item as number) >= 0 && (e.item as number) < 128) this.held.item.add(e.item as number);
        break;
      case "storage_update":
        this.storage = intList(e.items);
        for (const i of this.storage) this.held.item.add(i);
        break;
      case "money_changed":
        this.money = num(e.money, this.money ?? 0);
        if (open) open.moneyDelta += num(e.delta);
        break;
      case "shop_seen": {
        const items = intList(e.items);
        const shop = num(e.shop, -1);
        const key = `${shop}`;
        const v = this.shops.get(key);
        for (const i of items) this.held.item.add(i);
        if (v) {
          v.items = items;
          v.times++;
          v.lastAt = at;
          v.map = num(e.map, v.map);
        } else this.shops.set(key, { shop, map: num(e.map), items, times: 1, firstAt: at, lastAt: at });
        break;
      }
      case "map_entered": {
        const m = this.mapRecord(num(e.map));
        m.visits++;
        m.lastAt = at;
        if (!m.firstAt) m.firstAt = at;
        break;
      }
      case "map_seen": {
        const m = this.mapRecord(num(e.map));
        let added = 0;
        const corner = typeof e.battle === "number" && e.placed !== true ? this.cornerOf(e.battle) : null;
        for (const at of decodeSquares(String(e.squares ?? ""))) {
          const s = corner ? at + corner.y * MAP_BLOCKS + corner.x : at;
          if (corner && (at % MAP_BLOCKS) + corner.x >= MAP_BLOCKS) continue;
          if (s < m.grid.length && !m.grid[s]) {
            m.grid[s] = 1;
            added++;
          }
        }
        if (added) {
          m.squares += added;
          m.bounds = boundsOf(m.grid);
        }
        if (!m.firstAt) m.firstAt = at;
        m.lastAt = at ?? m.lastAt;
        if (!m.visits) m.visits = 1;
        const p = e.position as { x: unknown; y: unknown } | null;
        if (p && typeof p === "object") m.lastPosition = { x: num(p.x) + (corner?.x ?? 0), y: num(p.y) + (corner?.y ?? 0) };
        break;
      }
      case "map_picture":
        this.mapRecord(num(e.map)).picture = true;
        break;
      case "battle_started": {
        // A battle the log left open (the page closed mid-battle, a state loaded) is closed first.
        if (open) open.result = "interrupted";
        const index = num(e.battleIndex);
        const map = num(e.map);
        this.battles.push({
          attempt: this.battles.length + 1,
          battleIndex: index,
          map,
          startedAt: at,
          endedAt: null,
          result: "in progress",
          rounds: 0,
          turns: [],
          fell: [],
          enemiesSeen: [],
          levelUps: [],
          lines: [],
          moneyDelta: 0,
        });
        const m = this.mapRecord(map);
        if (!m.battles.includes(index)) m.battles.push(index);
        break;
      }
      case "battle_ended": {
        const index = num(e.battleIndex);
        const b = open && open.battleIndex === index ? open : null;
        const r = String(e.result);
        const result = (["won", "lost", "retreated", "unknown"].includes(r) ? r : "unknown") as BattleResult;
        if (b) {
          b.result = result;
          b.endedAt = at;
        } else
          this.battles.push({
            attempt: this.battles.length + 1,
            battleIndex: index,
            map: num(e.map),
            startedAt: null,
            endedAt: at,
            result,
            rounds: 0,
            turns: [],
            fell: [],
            enemiesSeen: [],
            levelUps: [],
            lines: [],
            moneyDelta: 0,
          });
        break;
      }
      case "battle_round":
        if (open && num(e.battleIndex) === open.battleIndex) open.rounds = Math.max(open.rounds, num(e.round));
        break;
      case "battle_turn":
        if (open && num(e.battleIndex) === open.battleIndex) {
          const c = num(e.combatant, -1);
          // An enemy's turn is kept only if that enemy has been seen; the camera follows the unit
          // that acts, so in practice it is seen on its own turn.
          open.turns.push({ round: num(e.round), combatant: c });
        }
        break;
      case "enemy_seen":
        if (open && num(e.battleIndex) === open.battleIndex) {
          const c = num(e.combatant, -1);
          if (!open.enemiesSeen.some((x) => x.combatant === c)) open.enemiesSeen.push({ combatant: c, kind: num(e.kind) });
          if (Number.isInteger(e.kind) && (e.kind as number) >= 0) this.held.enemy.add(e.kind as number);
        }
        break;
      case "unit_fell":
        if (open && num(e.battleIndex) === open.battleIndex) {
          const c = num(e.combatant, -1);
          open.fell.push({ combatant: c, side: e.side === "enemy" ? "enemy" : "ally", kind: num(e.kind), round: open.rounds });
        }
        break;
      case "text_line": {
        const line: JournalLine = {
          seq,
          at,
          frame: num(e.frame),
          map: num(e.map),
          battle: typeof e.battle === "number" ? e.battle : null,
          kind: String(e.kind ?? "dialogue"),
          speaker: typeof e.speaker === "number" ? e.speaker : null,
          text: typeof e.text === "string" ? e.text : "",
        };
        this.journal.push(line);
        // A member who speaks has been met: their name may be shown.
        const met = line.speaker === null ? null : portraitMember(line.speaker);
        if (met !== null) this.held.ally.add(met);
        if (open && line.battle === open.battleIndex) open.lines.push(seq);
        break;
      }
      case "label_set": {
        const what = e.what === "map" ? "map" : e.what === "speaker" ? "speaker" : e.what === "playthrough" ? "playthrough" : null;
        const label = typeof e.label === "string" ? e.label.slice(0, 80) : "";
        if (what === "playthrough") this.label = label || this.playthrough;
        else if (what) {
          const i = num(e.index, -1);
          if (i < 0) throw new Error("bad index");
          if (label) this.labels[what][i] = label;
          else delete this.labels[what][i];
        }
        break;
      }
      case "game_saved":
        this.saves.push({ slot: num(e.slot), at });
        this.slotSeen.set(num(e.slot), new Map([...this.maps].map(([map, m]) => [map, m.grid.slice()])));
        break;
      case "game_loaded": {
        // The game's own save was loaded: the maps go back to what was seen when it was made.
        // A slot not saved in this log (none kept) leaves them as they are.
        const kept = this.slotSeen.get(num(e.slot));
        if (!kept) break;
        for (const [map, m] of this.maps) {
          m.grid = kept.get(map)?.slice() ?? new Uint8Array(MAP_BLOCKS * MAP_BLOCKS);
          m.squares = m.grid.reduce((n, v) => n + v, 0);
          m.bounds = boundsOf(m.grid);
        }
        break;
      }
      case "state_jump":
        // Back in time, or another moment of the same playthrough: a battle left open is
        // finished unless the loaded moment is in that same battle.
        if (open && e.battle !== open.battleIndex) open.result = "interrupted";
        break;
      default:
        break;
    }
  }

  /** The recap of the session before `current` (or the last one), or null when there is none. */
  recap(current: string | null): Recap | null {
    const done = this.sessions.filter((s) => s.id !== current);
    const s = done[done.length - 1];
    if (!s || !s.first || !s.last) return null;
    const inside = (seq: number) => seq >= s.firstSeq && seq <= s.lastSeq;
    const lines = this.journal.filter((l) => inside(l.seq));
    const battles = this.battles
      .filter((b) => b.startedAt && b.startedAt >= s.first! && b.startedAt <= s.last!)
      .map((b) => ({ battleIndex: b.battleIndex, result: b.result }));
    const maps = [...this.maps.values()].filter((m) => m.lastAt && m.lastAt >= s.first! && m.lastAt <= s.last!).map((m) => m.map);
    const levels: Recap["levels"] = [];
    for (const [member, ups] of this.growth)
      for (const u of ups) if (u.at && u.at >= s.first && u.at <= s.last) levels.push({ member, level: u.level });
    const joined = [...this.roster.values()]
      .filter((m) => m.joinedAt && m.joinedAt >= s.first! && m.joinedAt <= s.last!)
      .map((m) => m.index);
    return {
      from: s.first,
      to: s.last,
      awayMs: Math.max(0, Date.now() - Date.parse(s.last)),
      maps,
      battles,
      levels,
      joined,
      lines: lines.length,
      saves: this.saves.filter((v) => v.at && v.at >= s.first! && v.at <= s.last!).length,
      lastLines: lines.slice(-3).map((l) => l.seq),
    };
  }

  view(names: Record<NameKind, Record<number, string>>, currentSession: string | null = null): PanelView {
    const growth: Record<number, LevelUp[]> = {};
    for (const [i, list] of this.growth) growth[i] = list;
    return {
      version: VIEW_VERSION,
      playthrough: this.playthrough,
      label: this.label,
      roster: [...this.roster.values()].sort((a, b) => a.index - b.index),
      growth,
      storage: this.storage === null ? null : { items: this.storage },
      money: this.money,
      shops: [...this.shops.values()],
      battles: this.battles,
      maps: [...this.maps.values()]
        .filter((m) => m.squares > 0 || m.visits > 0)
        .map(({ grid, ...rest }) => ({ ...rest, seen: encodeSquares([...grid.keys()].filter((i) => grid[i])) }))
        .sort((a, b) => a.map - b.map),
      labels: this.labels,
      names,
      recap: this.recap(currentSession),
      lineCount: this.journal.length,
      saves: this.saves,
    };
  }
}

/**
 * The live battle panel from the decoded battle: every unit on the field as it is now. `order` is
 * the round's list once the game has built it (the tracker's); `more` is what forecast.ts and the
 * cartridge add (terrain, ranges, pictures).
 */
export function liveBattle(
  b: Battle,
  map: number,
  order: number[] | null,
  round: number,
  acting: string,
  more: Partial<LiveBattle> & { terrain: number[]; reachOf(u: BattleUnit): [number, number]; spriteOf(u: BattleUnit): number },
): LiveBattle {
  const { reachOf, spriteOf, ...extras } = more;
  const present = new Map(b.units.map((u) => [u.combatant, u]));
  const units = b.units.map(({ entity: _entity, onScreen: _onScreen, ...u }): LiveUnit => {
    const at = present.get(u.combatant)!;
    return { ...u, attackReach: reachOf(at), sprite: spriteOf(at) };
  });
  const place = b.turn ? b.turn.place : -1;
  const rows = (order ?? []).map((c, i) => {
    const u = present.get(c);
    const side: "ally" | "enemy" = c & 0x80 ? "enemy" : "ally";
    return { combatant: c, side, kind: u ? u.kind : 0, done: place >= 0 && i < place, fallen: !u || u.hp === 0 };
  });
  return {
    index: b.index,
    area: b.area,
    map,
    units,
    order: rows,
    orderKnown: order !== null,
    round,
    turn: b.turn && present.has(b.turn.combatant) ? b.turn.combatant : null,
    acting,
    leader: null,
    cursor: b.cursor,
    ...extras,
  };
}
