// Turns what arrives from the running game (work-RAM snapshots, and events noticed at the
// instant they happened) into a list of things that happened. Pure: no I/O, no clocks.
//
// Events are given by index (member 2, item 71, map 3). A break in time (a saved state loaded,
// a rewind, another playthrough) is noticed first, and nothing is worked out across one, so a
// reload can never invent "gained an item" or "battle lost".
//
// What is confirmed and what is not (memory-map.ts marks each address): everything here was seen to
// work on the scripted opening (three members joining, a battle won, lost and retreated from,
// a level gained, money changing, items used). "shop_seen" was checked at two shop keepers;
// it is read only while the shop's buy list is on screen, because the same
// memory holds other lists at other moments of a shop.

import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { decodeState, flag, shopList } from "./decode.ts";
import type { GameState, Member } from "./decode.ts";
import { FLAG } from "./memory-map.ts";
import { SEEN_SCENES, SeenArea, viewSquares } from "./seen.ts";
import { hashBytes } from "../shared/fog.ts";
import { symbolsToText } from "./text.ts";
import type { TextKind } from "./text.ts";

export interface EventContext {
  frame: number;
  map: number;
  /** Battle index, or null outside battles. */
  battle: number | null;
  /** The scene the page last reported ("" when it has not said). */
  scene: string;
}

export type BattleResult = "won" | "lost" | "retreated" | "unknown";

export type GameEventBody =
  | { type: "state_jump"; reason: "saved_state" | "first_snapshot" | "playthrough_changed" }
  | { type: "map_entered"; map: number; from: number | null }
  | { type: "battle_started"; battleIndex: number }
  | { type: "battle_ended"; battleIndex: number; result: BattleResult }
  | { type: "member_joined"; member: number }
  | {
      type: "level_gained";
      member: number;
      level: number;
      gains: { hp: number; mp: number; attack: number; defence: number; agility: number };
    }
  | { type: "item_gained"; member: number; item: number }
  | { type: "item_lost"; member: number; item: number }
  | { type: "money_changed"; delta: number; money: number }
  | { type: "shop_seen"; id: string; shop: number; items: number[] }
  // The events below are made only when the tracker is asked for details (the companion's host
  // does): they feed the panels.
  /** Members' records as they stand: all of them after a jump in time (`full`), else those that changed. */
  | { type: "party_update"; full: boolean; members: Member[]; left: number[] }
  /** Shared storage as it stands (the Caravan's items). */
  | { type: "storage_update"; items: number[] }
  /** Squares of a map shown on screen for the first time (seen.ts encoding), and where the leader stood. */
  | {
      type: "map_seen";
      map: number;
      squares: string;
      count: number;
      position: { x: number; y: number } | null;
      /** Counted on the map itself in a battle too (without this field, a battle's squares are counted from the battlefield's corner). */
      placed: true;
    }
  /** An enemy unit was on the battle map's screen for the first time in this battle. */
  | { type: "enemy_seen"; battleIndex: number; combatant: number; kind: number; x: number; y: number }
  /** A round's order of combatants, first to act first, as the game built it. */
  | { type: "battle_round"; battleIndex: number; round: number; order: number[] }
  /** A combatant's turn began. */
  | { type: "battle_turn"; battleIndex: number; round: number; combatant: number }
  /** A unit's hit points reached 0. */
  | { type: "unit_fell"; battleIndex: number; combatant: number; side: "ally" | "enemy"; kind: number }
  | {
      type: "text_line";
      /** The same line seen again (after loading a saved state, say) has the same identity. */
      id: string;
      message: number;
      kind: TextKind;
      /** Portrait index, or null. */
      speaker: number | null;
      /** The line itself: game content. It may be stored under local/ only. */
      text: string;
      symbols: number;
      hash: string;
    };

export type GameEvent = GameEventBody & EventContext;

/** An event with its text left out, for logs and consoles that must stay free of game content. */
export function withoutContent(e: GameEvent): Record<string, unknown> {
  if (e.type !== "text_line") return { ...e };
  const { text: _text, ...rest } = e;
  return rest;
}

function multiset(member: Member): Map<number, number> {
  const out = new Map<number, number>();
  for (const it of member.items) out.set(it.index, (out.get(it.index) ?? 0) + 1);
  return out;
}

export class Tracker {
  /** The last decoded state, for whoever wants to show it. */
  state: GameState | null = null;
  scene = "";
  private prev: GameState | null = null;
  private jump: "saved_state" | "playthrough_changed" | null = null;
  private letters: string[];
  private frame = 0;
  /** The battle in progress: its index and how often the leader had fallen when it began. */
  private fight: { index: number; leaderDefeats: number; leaderFell: boolean; doneBefore: boolean } | null = null;
  private lastShop = "";
  /** Panels' details (party_update, map_seen, enemy_seen and the battle's rounds and turns). */
  private readonly details: boolean;
  /** What has been seen of each map, this playthrough (the host fills it from the log first). */
  readonly seen = new SeenArea();
  /** Enemies seen in the battle being fought, by combatant. */
  readonly enemiesSeen = new Set<number>();
  /** The round's order once the game has finished building it (two snapshots alike), or null. */
  order: number[] | null = null;
  /** Rounds counted since the battle began; 0 when not known (the battle was joined by a jump in time). */
  round = 0;
  private roundsKnown = false;
  private orderCandidate = "";
  private lastPlace = -1;
  private orderKey = "";
  private turnOf = -1;
  private loggedParty = new Map<number, string>();
  private partyFrame = -1e9;
  private loggedStorage = "";
  private seenFrame = 0;
  private lastView: { map: number; x: number; y: number } | null = null;
  private hpZero = new Set<number>();

  /**
   * `letters` turns text symbols into characters (text.ts builds it from the cartridge).
   * `details` adds the events the panels need (the host asks for them; tests of the basic events do not).
   */
  constructor(letters: string[], options: { details?: boolean } = {}) {
    this.letters = letters;
    this.details = options.details ?? false;
  }

  /** Forget the playthrough's history (another playthrough begins). */
  resetPlaythrough(): void {
    this.seen.clear();
    this.enemiesSeen.clear();
    this.loggedParty.clear();
    this.loggedStorage = "";
    this.order = null;
    this.orderKey = "";
    this.orderCandidate = "";
    this.round = 0;
  }

  private context(): EventContext {
    const s = this.state;
    return { frame: this.frame, map: s ? s.map : 0, battle: s && s.battle ? s.battle.index : null, scene: this.scene };
  }

  /** An event noticed by the page at the instant it happened. */
  hook(e: HookEvent): GameEvent[] {
    this.frame = Math.max(this.frame, e.frame);
    if (e.kind === "jump") {
      this.jump = "saved_state";
      return [];
    }
    if (e.kind === "campaign") {
      // Another playthrough (or the title screen): what follows is not a continuation.
      if (this.prev) this.jump = this.jump ?? "playthrough_changed";
      return [];
    }
    if (e.kind === "scene") {
      this.scene = `${e.fields.kind ?? ""}${e.fields.detail ? ` (${e.fields.detail})` : ""}`;
      return [];
    }
    if (e.kind === "text") {
      const symbols = Array.from(e.data);
      const message = Number(e.fields.message ?? 0);
      const hash = hashBytes(symbols);
      const speaker = e.fields.speaker === undefined || e.fields.speaker === "" ? null : Number(e.fields.speaker);
      return [
        {
          type: "text_line",
          id: `t:${message}:${hash}`,
          message,
          kind: (e.fields.kind as TextKind) ?? "dialogue",
          speaker,
          text: symbolsToText(symbols, this.letters),
          symbols: symbols.length,
          hash,
          ...this.context(),
          frame: e.frame,
          map: e.fields.map === undefined ? this.context().map : Number(e.fields.map),
          battle: e.fields.battle === undefined || e.fields.battle === "" ? null : Number(e.fields.battle),
        },
      ];
    }
    return [];
  }

  /** A work-RAM snapshot (65,536 bytes) taken after frame `frame`. */
  update(frame: number, ram: Uint8Array): GameEvent[] {
    this.frame = Math.max(this.frame, frame);
    const now = decodeState(ram);
    const before = this.prev;
    this.state = now;
    const out: GameEventBody[] = [];
    if (!before || this.jump) {
      out.push({ type: "state_jump", reason: !before ? "first_snapshot" : this.jump! });
      this.jump = null;
      this.fight = now.battle
        ? {
            index: now.battle.index,
            leaderDefeats: now.party[0]?.defeats ?? 0,
            leaderFell: false,
            doneBefore: flag(ram, FLAG.battleDone + now.battle.index),
          }
        : null;
      this.lastShop = "";
    } else {
      if (now.map !== before.map) out.push({ type: "map_entered", map: now.map, from: before.map });
      this.battleEvents(before, now, ram, out);
      this.partyEvents(before, now, out);
      if (now.money !== before.money) out.push({ type: "money_changed", delta: now.money - before.money, money: now.money });
      if (this.scene === "shop (buy list)") {
        const seen = shopList(ram);
        const key = `${seen.shop}:${seen.items.join(",")}`;
        if (seen.items.length && key !== this.lastShop) {
          this.lastShop = key;
          out.push({ type: "shop_seen", id: `shop:${key}`, shop: seen.shop, items: seen.items });
        }
      }
    }
    if (this.details) this.detailEvents(before, now, out);
    this.prev = now;
    const context = this.context();
    // The event's own fields win over the context (map_seen names the map it is about, which may be the one just left).
    return out.map((e) => ({ ...context, ...e }) as GameEvent);
  }

  /** The panels' events: records as they change, squares seen, enemies seen, rounds and turns. */
  private detailEvents(before: GameState | null, now: GameState, out: GameEventBody[]): void {
    const jumped = out.some((e) => e.type === "state_jump");
    const kind = this.scene.split(" (")[0];
    // Records: every member after a jump, else those that changed; at most every 10 seconds of
    // play unless something worth keeping happened (a join, a level, an item, a battle's end, a map).
    const marks = new Set(["member_joined", "level_gained", "item_gained", "item_lost", "battle_ended", "battle_started", "map_entered"]);
    const urgent = jumped || out.some((e) => marks.has(e.type));
    if (urgent || this.frame - this.partyFrame >= 600) {
      const changed: Member[] = [];
      const present = new Set<number>();
      for (const m of now.party) {
        present.add(m.index);
        const key = JSON.stringify(m);
        if (jumped || this.loggedParty.get(m.index) !== key) changed.push(m);
      }
      const left = [...this.loggedParty.keys()].filter((i) => !present.has(i));
      if (changed.length || left.length || jumped) {
        out.push({ type: "party_update", full: jumped, members: changed, left: jumped ? [] : left });
        if (jumped) this.loggedParty.clear();
        for (const m of changed) this.loggedParty.set(m.index, JSON.stringify(m));
        for (const i of left) this.loggedParty.delete(i);
        this.partyFrame = this.frame;
      }
    }
    const storage = now.storage.join(",");
    if (jumped || storage !== this.loggedStorage) {
      if (storage !== this.loggedStorage || now.storage.length) out.push({ type: "storage_update", items: now.storage });
      this.loggedStorage = storage;
    }
    // Squares shown on screen: only while the screen shows the map under the camera. Between two
    // snapshots of the same map the camera may have passed over squares; take the rectangle
    // between the two views when they are near each other.
    if (SEEN_SCENES.includes(kind) && !(kind === "battle-map" && !now.battle)) {
      const cam = now.camera;
      // After a jump in time the camera before it says nothing about what was passed over.
      const last = jumped ? null : this.lastView;
      const near = last && last.map === now.map && Math.abs(last.x - cam.x) <= 96 && Math.abs(last.y - cam.y) <= 96;
      const r = viewSquares(cam, near ? last : cam);
      // In a battle the screen counts from the battlefield's corner: put back where it lies on the map.
      const at = now.battle?.area;
      if (r && at)
        this.seen.markRect(now.map, {
          x0: at.x + r.x0,
          y0: at.y + r.y0,
          x1: at.x + Math.min(r.x1, at.width - 1),
          y1: at.y + Math.min(r.y1, at.height - 1),
        });
      else if (r) this.seen.markRect(now.map, r);
      this.lastView = { map: now.map, x: cam.x, y: cam.y };
    } else {
      this.lastView = null;
    }
    const mapChanged = before !== null && before.map !== now.map;
    if (mapChanged || this.frame - this.seenFrame >= 120) {
      this.seenFrame = this.frame;
      const [ax, ay] = now.battle ? [now.battle.area.x, now.battle.area.y] : [0, 0];
      const pos = now.position ? { x: Math.round(now.position.x * 4) / 4 + ax, y: Math.round(now.position.y * 4) / 4 + ay } : null;
      for (const n of this.seen.takeNew())
        out.push({
          type: "map_seen",
          map: n.map,
          squares: n.squares,
          count: n.count,
          position: n.map === now.map ? pos : null,
          placed: true,
        });
    }
    const b = now.battle;
    if (jumped) this.roundsKnown = false;
    if (out.some((e) => e.type === "battle_started")) {
      this.roundsKnown = true;
      this.enemiesSeen.clear();
      this.hpZero.clear();
      this.round = 0;
      this.order = null;
      this.orderKey = "";
      this.turnOf = -1;
    }
    if (!b) {
      this.order = null;
      this.orderCandidate = "";
      this.turnOf = -1;
      this.lastPlace = -1;
      return;
    }
    if (kind === "battle-map") {
      for (const u of b.units) {
        if (u.side !== "enemy" || !u.onScreen || this.enemiesSeen.has(u.combatant)) continue;
        this.enemiesSeen.add(u.combatant);
        out.push({ type: "enemy_seen", battleIndex: b.index, combatant: u.combatant, kind: u.kind, x: u.x, y: u.y });
      }
    }
    // The order: the game builds it in two steps a frame apart, so a list counts once two
    // snapshots agree while the place is still at the start (tools/turns.ts).
    const key = b.order.join(",");
    const place = b.turn ? b.turn.place : -1;
    // Before the first round the list holds what the last battle left, or blank memory (the same
    // combatant many times): a real list names each unit on the field once.
    const onField = new Set(b.units.map((u) => u.combatant));
    const real = b.order.length > 0 && new Set(b.order).size === b.order.length && b.order.every((c) => onField.has(c));
    // A round is over when the place runs past the list (no turn) or comes back to the start: the
    // next list counts even if it is the same order as this one.
    if (this.order && (place === -1 || (place === 0 && this.lastPlace > 0))) this.orderKey = "";
    this.lastPlace = place;
    // At the start of a round the list must stand at place 0; after a jump into the middle of a
    // round (a saved state), the list standing for two snapshots is this round's.
    if (real && (place === 0 || this.order === null) && key === this.orderCandidate && key !== this.orderKey) {
      this.orderKey = key;
      this.order = b.order.slice();
      this.round = this.roundsKnown ? this.round + 1 : 0;
      this.turnOf = -1;
      out.push({ type: "battle_round", battleIndex: b.index, round: this.round, order: this.order });
    }
    this.orderCandidate = key;
    // Turns only from the confirmed list (while a new one is being built, the old one is stale).
    if (this.order && key === this.orderKey && b.turn && b.turn.place < this.order.length) {
      const c = this.order[b.turn.place];
      if (c !== this.turnOf && c === b.turn.combatant) {
        this.turnOf = c;
        out.push({ type: "battle_turn", battleIndex: b.index, round: this.round, combatant: c });
      }
    }
    // A unit falls: its hit points reach 0, or it leaves the field while the battle goes on.
    if (!jumped && before && before.battle && before.battle.index === b.index) {
      const still = new Set(b.units.map((u) => u.combatant));
      for (const u of before.battle.units) {
        if (still.has(u.combatant) || this.hpZero.has(u.combatant)) continue;
        this.hpZero.add(u.combatant);
        out.push({ type: "unit_fell", battleIndex: b.index, combatant: u.combatant, side: u.side, kind: u.kind });
      }
    }
    for (const u of b.units) {
      if (u.hp === 0 && !this.hpZero.has(u.combatant)) {
        this.hpZero.add(u.combatant);
        if (!jumped) out.push({ type: "unit_fell", battleIndex: b.index, combatant: u.combatant, side: u.side, kind: u.kind });
      } else if (u.hp > 0) this.hpZero.delete(u.combatant);
    }
  }

  private battleEvents(before: GameState, now: GameState, ram: Uint8Array, out: GameEventBody[]): void {
    if (now.battle && (!before.battle || before.battle.index !== now.battle.index)) {
      out.push({ type: "battle_started", battleIndex: now.battle.index });
      this.fight = {
        index: now.battle.index,
        leaderDefeats: now.party[0]?.defeats ?? 0,
        leaderFell: false,
        doneBefore: flag(ram, FLAG.battleDone + now.battle.index),
      };
    }
    if (now.battle && this.fight) {
      const leader = now.battle.units.find((u) => u.combatant === 0);
      if (leader && leader.hp === 0) this.fight.leaderFell = true;
    }
    if (before.battle && !now.battle) {
      const index = before.battle.index;
      // Won: the game has set the battle's "done" flag since the battle began (it does so a
      // little before the battle index is cleared). Lost: the leader fell (the game counts it
      // in the leader's record). Neither: the party left by its own choice.
      let result: BattleResult = "unknown";
      const known = this.fight && this.fight.index === index;
      if (known && flag(ram, FLAG.battleDone + index) && !this.fight!.doneBefore) result = "won";
      else if (known && this.fight) {
        const defeats = now.party[0]?.defeats ?? 0;
        result = this.fight.leaderFell || defeats > this.fight.leaderDefeats ? "lost" : "retreated";
      }
      out.push({ type: "battle_ended", battleIndex: index, result });
      this.fight = null;
    }
  }

  private partyEvents(before: GameState, now: GameState, out: GameEventBody[]): void {
    const old = new Map(before.party.map((m) => [m.index, m]));
    for (const m of now.party) {
      const was = old.get(m.index);
      if (!was) {
        out.push({ type: "member_joined", member: m.index });
        continue;
      }
      if (m.level > was.level) {
        out.push({
          type: "level_gained",
          member: m.index,
          level: m.level,
          gains: {
            hp: m.hpMax - was.hpMax,
            mp: m.mpMax - was.mpMax,
            attack: m.base.attack - was.base.attack,
            defence: m.base.defence - was.base.defence,
            agility: m.base.agility - was.base.agility,
          },
        });
      }
      const a = multiset(was);
      const b = multiset(m);
      for (const [item, n] of b) for (let i = a.get(item) ?? 0; i < n; i++) out.push({ type: "item_gained", member: m.index, item });
      for (const [item, n] of a) for (let i = b.get(item) ?? 0; i < n; i++) out.push({ type: "item_lost", member: m.index, item });
    }
  }
}
