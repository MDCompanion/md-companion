// The companion's working part, shared by both hosts (pure: no Node, no browser). It takes what
// the game page reports (work-RAM snapshots, lines of text, scene changes, map copies, the game's
// saves), works out what happened (tracker.ts), keeps it in the playthrough's log, and builds the
// panels' views from that log (panels.ts).
//
// Where the log lives is the host's business (a LogShelf): files under local/companion on the PC
// (host.ts, store.ts), the page's IndexedDB in the standalone page (companion/pagepanels.ts, the
// companion kit's pagelog.ts). Lines of text and map copies are kept there and nowhere else.

import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PlaythroughLog } from "../../companion-kit/src/pagelog.ts";
import { decodeState, flag, shopList } from "./decode.ts";
import type { GameState } from "./decode.ts";
import { hashBytes } from "../shared/fog.ts";
import { COPY_BYTES, readRoof } from "./mapimage.ts";
import type { RoofOffset } from "./mapimage.ts";
import { u16 } from "../shared/bytes.ts";
import { NameBook, NAME_KINDS } from "./names.ts";
import { PanelModel, liveBattle } from "./panels.ts";
import { attackReach, battleExtras, terrainGrid } from "./forecast.ts";
import { battleArea, battleLeader, chests, itemInfo, placeName, spellInfo } from "./romdata.ts";
import { PICTURE_NAME, enemySprite, memberSprite, packPicture, pictureOf } from "./art.ts";
import type { JournalLine, LiveShop, LiveView, PanelView } from "./panels.ts";
import { speakerName } from "./portraits.ts";
import { findTextHooks, symbolLetters } from "./text.ts";
import { Tracker, withoutContent } from "./tracker.ts";
import type { GameEvent } from "./tracker.ts";

/** Where the playthroughs' logs are kept, and the files beside them. */
export interface LogShelf<L extends PlaythroughLog = PlaythroughLog> {
  /** A playthrough's log, made when there is none yet. */
  open(key: string): L;
  /** The playthrough written to last, if any. */
  latest(): string | null;
  /** Keeps a file beside a log (a map copy), once per name. */
  keepFile(log: L, name: string, bytes: Uint8Array): void;
}

/** The map copy to draw a map's picture from: the file kept beside the log, and its backdrop colour. */
export interface PictureSource {
  file: string;
  backdrop: number;
  /** Where the roof layer lies (mapimage.ts); null for a copy without one. */
  roof: RoofOffset | null;
}

const SHOP_PAGE = 0xb130;
const SHOP_PLACE = 0xb132;
/** A shop's list on screen, six to a page, and the item the marker stands on. */
function shopNow(ram: Uint8Array): LiveShop {
  const { items } = shopList(ram);
  const at = u16(ram, SHOP_PAGE) * 6 + u16(ram, SHOP_PLACE);
  return { items, chosen: items[at] ?? null };
}

const RECENT = 60;
/** A map copy's file name: map and hash (host.ts checks names against this). */
export const PICTURE_FILE = /^\d+-[0-9a-f]{8}\.bin$/;

export interface SessionOptions {
  session?: string;
  /** The clock, in milliseconds since 1970; replaceable in tests. */
  now?: () => number;
}

export class CompanionSession<L extends PlaythroughLog = PlaythroughLog> {
  readonly session: string;
  readonly tracker: Tracker;
  /** Called with every event as it is worked out (after it was stored). */
  onEvent: ((event: GameEvent, stored: boolean) => void) | null = null;
  playthrough = "";
  frame = 0;
  events = 0;
  stored = 0;
  /** When the page last delivered anything (the session's clock). */
  lastDelivery = 0;
  readonly recent: Record<string, unknown>[] = [];
  /** Counts up whenever the log on show changes (the view must be built again). */
  viewSerial = 0;
  /** Counts up whenever a different log is opened (the journal starts again). */
  openSerial = 0;
  private readonly rom: Uint8Array;
  private readonly shelf: LogShelf<L>;
  private readonly now: () => number;
  private log: L | null = null;
  private recording = false;
  /** A game is under way (the page has named its playthrough); false at power-on and on the title screen. */
  private playing = false;
  /** A game save loaded before the game said which playthrough it is (on the title screen). */
  private loadedSlot: number | null = null;
  private model = new PanelModel("");
  private names: NameBook;
  private ram: Uint8Array | null = null;
  /** The work RAM just before the attack's scene now on show: the game settles the outcome in memory before it plays the scene. */
  private before: Uint8Array | null = null;
  /** Above 0 while an attack's scene is on show. Text and a moment between turns come up inside one, so it ends only when they have stayed. */
  private attacking = 0;
  private shop: LiveShop | null = null;
  private liveMade: { ram: Uint8Array; scene: string; order: number[] | null; live: Pick<LiveView, "battle" | "shop"> } | null = null;
  /** The newest map copy of each map, from the log; and of each battle's field. */
  private pictures = new Map<number, PictureSource>();
  private fields = new Map<number, PictureSource>();

  constructor(rom: Uint8Array, shelf: LogShelf<L>, options: SessionOptions = {}) {
    this.rom = rom;
    this.shelf = shelf;
    this.now = options.now ?? (() => Date.now());
    this.session = options.session ?? `s${this.now().toString(36)}`;
    const hooks = findTextHooks(rom);
    this.tracker = new Tracker(hooks ? symbolLetters(rom, hooks) : [], { details: true });
    this.names = new NameBook(rom);
    // Until the game says which playthrough it is, show the one played last.
    const latest = shelf.latest();
    if (latest) this.open(latest, false);
  }

  /** The log on show (null before any playthrough). */
  get current(): L | null {
    return this.log;
  }

  get scene(): string {
    return this.tracker.scene;
  }

  get state(): GameState | null {
    return this.tracker.state;
  }

  /** Opens a playthrough's log and rebuilds everything shown from it. */
  open(key: string, write: boolean): void {
    this.playthrough = key;
    this.log = key ? this.shelf.open(key) : null;
    this.model = new PanelModel(key, key, (battle) => battleArea(this.rom, battle));
    this.names = new NameBook(this.rom);
    this.tracker.resetPlaythrough();
    this.pictures = new Map();
    this.fields = new Map();
    if (this.log) {
      for (const e of this.log.events) this.applyLogged(e);
      this.seenFromLog();
      const b = this.model.openBattle;
      if (b) for (const e of b.enemiesSeen) this.tracker.enemiesSeen.add(e.combatant);
    }
    this.recording = write && this.log !== null;
    this.viewSerial++;
    this.openSerial++;
  }

  /** What was seen carries on from the log: the tracker only logs what is new. */
  private seenFromLog(): void {
    this.tracker.seen.clear();
    for (const m of this.model.view(this.names.all()).maps) {
      const grid = this.model.seenGrid(m.map);
      if (!grid) continue;
      const list: number[] = [];
      for (let s = 0; s < grid.length; s++) if (grid[s]) list.push(s);
      this.tracker.seen.merge(m.map, list);
    }
  }

  /** The game loaded one of its own saves: the maps go back to what was seen when it was saved. */
  private gameLoaded(slot: number): void {
    if (
      this.record({
        type: "game_loaded",
        slot,
        frame: this.frame,
        map: this.tracker.state?.map ?? 0,
        battle: null,
        scene: this.tracker.scene,
      })
    )
      this.seenFromLog();
  }

  private applyLogged(e: Record<string, unknown> & { type: string }): void {
    this.model.apply(e);
    if (e.type === "map_picture" && typeof e.file === "string" && PICTURE_FILE.test(e.file)) {
      const source = { file: e.file, backdrop: Number(e.backdrop ?? 0), roof: readRoof(e.roof) };
      if (typeof e.battle === "number") this.fields.set(e.battle, source);
      // A copy with no battle number, made in a battle, shows the battlefield, not the map it is
      // filed under.
      else if (!String(e.scene ?? "").startsWith("battle")) this.pictures.set(Number(e.map), source);
    }
  }

  /** Writes an event to the log on show (only while the game is being played, unless `always`). */
  record(e: Record<string, unknown> & { type: string }, always = false): boolean {
    if (!this.log || (!this.recording && !always)) return false;
    const kept = this.log.append({ ...e, at: new Date(this.now()).toISOString() }, this.session, "native");
    if (!kept) return false;
    this.applyLogged(kept);
    this.viewSerial++;
    return true;
  }

  private take(list: GameEvent[]): void {
    for (const e of list) {
      this.events++;
      // Nothing is logged before the page has said which playthrough this is (the title screen).
      const kept = this.record(e as unknown as Record<string, unknown> & { type: string });
      if (kept) this.stored++;
      this.recent.push(withoutContent(e));
      if (this.recent.length > RECENT) this.recent.shift();
      if (this.onEvent) this.onEvent(e, kept);
    }
  }

  /** An event from the game page (frames already made to only go up). */
  hook(e: HookEvent): void {
    this.frame = Math.max(this.frame, e.frame);
    this.lastDelivery = this.now();
    if (e.kind === "campaign") {
      const id = e.fields.id ?? "";
      // The title screen ("") keeps the last playthrough on show; a playthrough opens its own log.
      if (id && id !== this.playthrough) this.open(id, true);
      else if (id) this.recording = this.log !== null;
      if (!id) this.recording = false;
      this.playing = id !== "";
      // A load reported on the title screen belongs to the playthrough that starts from it.
      if (id && this.loadedSlot !== null) {
        this.gameLoaded(this.loadedSlot);
        this.loadedSlot = null;
      }
    }
    if (e.kind === "map_picture" && this.log && this.recording) {
      try {
        if (e.data.length === COPY_BYTES) {
          const map = Number(e.fields.map);
          const hash = hashBytes(e.data);
          const file = `${map}-${hash}.bin`;
          this.shelf.keepFile(this.log, `maps/${file}`, e.data);
          const battle = e.fields.battle ? Number(e.fields.battle) : null;
          this.record({
            type: "map_picture",
            id: `mp:${map}:${hash}${battle === null ? "" : `:b${battle}`}`,
            map,
            file,
            plane: e.fields.plane ?? "",
            backdrop: Number(e.fields.backdrop ?? 0),
            roof: e.fields.roof ?? "",
            frame: e.frame,
            battle,
            scene: this.tracker.scene,
          });
        }
      } catch {
        // A copy that cannot be kept leaves the map without a picture; nothing else changes.
      }
    }
    if (e.kind === "seen_squares") {
      const [map, x0, y0, x1, y1] = ["map", "x0", "y0", "x1", "y1"].map((k) => Number(e.fields[k]));
      if ([map, x0, y0, x1, y1].every(Number.isInteger)) this.tracker.seen.markRect(map, { x0, y0, x1, y1 });
    }
    if (e.kind === "jump") {
      this.loadedSlot = null; // a saved state: not the load seen before it
      this.before = null;
      this.attacking = 0;
    }
    if (e.kind === "save_slot" && e.fields.op === "loaded") {
      const slot = Number(e.fields.slot);
      if (this.recording) this.gameLoaded(slot);
      else this.loadedSlot = slot;
    }
    if (e.kind === "save_slot" && e.fields.op === "saved")
      this.record({
        type: "game_saved",
        slot: Number(e.fields.slot),
        frame: e.frame,
        map: this.tracker.state?.map ?? 0,
        battle: null,
        scene: this.tracker.scene,
      });
    this.take(this.tracker.hook(e));
  }

  /** A work-RAM snapshot from the game page. */
  snapshot(frame: number, snapshot: Uint8Array): void {
    this.frame = Math.max(this.frame, frame);
    this.lastDelivery = this.now();
    const scene = this.tracker.scene;
    if (scene.startsWith("battle-scene")) this.attacking = 3;
    else if (scene === "battle-map (between turns)") this.attacking = Math.max(0, this.attacking - 1);
    else if (scene !== "battle-map (message)") this.attacking = 0;
    if (!this.attacking) this.before = snapshot;
    this.ram = snapshot;
    this.take(this.tracker.update(frame, snapshot));
  }

  /** The panels' view of the log on show. */
  view(): PanelView {
    const { rom, ram } = this;
    const view = this.model.view({ item: {}, class: {}, spell: {}, ally: {}, enemy: {} }, this.session);
    for (const m of view.roster) m.sprite = memberSprite(rom, m.index, m.class);
    const items = new Set(this.model.held.item);
    for (const m of view.maps) {
      const grid = this.model.seenGrid(m.map);
      const found = chests(rom, m.map).filter((c) => grid?.[c.y * 64 + c.x]);
      if (found.length && ram) m.chests = found.map((c) => ({ ...c, taken: flag(ram, c.flag) }));
      for (const c of found) if (c.item !== null) items.add(c.item);
    }
    const facts: NonNullable<PanelView["facts"]> = { items: {}, spells: {} };
    const spell = (index: number, level: number) => {
      const info = spellInfo(rom, index, level);
      if (info) facts.spells[`${index}:${level}`] = info;
      this.names.allow("spell", index);
    };
    for (const i of items) {
      const info = itemInfo(rom, i);
      if (info) facts.items[i] = info;
      if (info?.use) spell(info.use.spell, info.use.level);
      this.names.allow("item", i);
    }
    for (const m of view.roster) for (const s of m.spells) for (let l = 1; l <= s.level; l++) spell(s.index, l);
    for (const k of NAME_KINDS) for (const i of this.model.held[k]) this.names.allow(k, i);
    view.names = this.names.all();
    view.facts = facts;
    return view;
  }

  /** Keeps a picture from the cartridge beside the log for the panels (art.ts pictureOf names them); they read it there as they do the maps. */
  keepArt(name: unknown): Uint8Array | null {
    if (typeof name !== "string" || !PICTURE_NAME.test(name)) return null;
    const picture = pictureOf(this.rom, name);
    if (!picture) return null;
    const bytes = packPicture(picture);
    if (this.log) this.shelf.keepFile(this.log, `art/${name}.bin`, bytes);
    return bytes;
  }

  /** The battle and the shop from this moment's memory; kept while neither it nor the scene changes. */
  private battleNow(): Pick<LiveView, "battle" | "shop"> {
    const ram = this.ram!,
      scene = this.tracker.scene,
      order = this.tracker.order;
    if (this.liveMade?.ram === ram && this.liveMade.scene === scene && this.liveMade.order === order) return this.liveMade.live;
    const live: Pick<LiveView, "battle" | "shop"> = { battle: null };
    const inScene = (scene.startsWith("battle-scene") || this.attacking > 0) && this.before !== null;
    const shown = inScene ? this.before! : ram;
    const s = inScene ? decodeState(shown) : this.tracker.state!;
    const b = s.battle;
    if (b) {
      const acting = inScene ? "scene" : (/\((.*)\)/.exec(scene)?.[1] ?? "");
      live.battle = liveBattle(b, s.map, order, this.tracker.round, acting, {
        terrain: terrainGrid(shown, b.area.width, b.area.height),
        leader: battleLeader(this.rom, b.index),
        reachOf: (u) => attackReach(this.rom, u),
        spriteOf: (u) => (u.side === "ally" ? memberSprite(this.rom, u.combatant, u.kind) : enemySprite(this.rom, u.kind)),
        ...battleExtras(shown, this.rom, b, acting, ram),
      });
      for (const u of b.units) {
        if (u.side === "enemy" && !this.model.held.enemy.has(u.kind)) {
          this.model.held.enemy.add(u.kind);
          this.viewSerial++;
        }
        for (const i of u.items)
          if (!this.model.held.item.has(i.index)) {
            this.model.held.item.add(i.index);
            this.viewSerial++;
          }
        for (const p of u.spells)
          if (!this.model.held.spell.has(p.index)) {
            this.model.held.spell.add(p.index);
            this.viewSerial++;
          }
      }
    }
    // The list's memory is used for other lists while a buyer is chosen: the shop's own stays on show.
    if (scene === "shop (buy list)") this.shop = shopNow(ram);
    else if (scene !== "shop (buying)") this.shop = null;
    if (this.shop) live.shop = this.shop;
    this.liveMade = { ram, scene, order, live };
    return live;
  }

  live(): LiveView {
    const s = this.tracker.state;
    const connected = this.now() - this.lastDelivery < 3000;
    const frame = this.frame;
    const playing = this.playing;
    if (!s || !playing)
      return { connected, scene: this.tracker.scene, frame, map: null, position: null, money: null, battle: null, playing };
    let now: Pick<LiveView, "battle" | "shop"> = { battle: null };
    try {
      if (this.ram) now = this.battleNow();
    } catch {
      // Memory that does not read as a battle: none is shown.
    }
    return { connected, scene: this.tracker.scene, frame, map: s.map, position: s.position, money: s.money, ...now, playing };
  }

  /** The journal on show (lines of the log, oldest first). */
  get journal(): readonly JournalLine[] {
    return this.model.journal;
  }

  lines(after = -1): JournalLine[] {
    return this.model.journal.filter((l) => l.seq > after);
  }

  /** The squares seen of a map, in seen.ts's encoding (for the wide view). */
  seen(map: number): string {
    return Number.isInteger(map) ? this.tracker.seen.encode(map) : "";
  }

  /** The seen grid of a map from the log (64 x 64, 1 = seen), or null. */
  seenGrid(map: number): Uint8Array | null {
    return this.model.seenGrid(map);
  }

  /** Where a map's picture comes from (the newest copy kept), or null. */
  picture(map: number): PictureSource | null {
    return this.pictures.get(map) ?? null;
  }

  /** Every map with a picture, for the page's panels. */
  allPictures(): Record<number, PictureSource> {
    return Object.fromEntries(this.pictures);
  }

  /** The battlefields with a picture, by battle. */
  allFields(): Record<number, PictureSource> {
    return Object.fromEntries(this.fields);
  }

  /**
   * The player's own name for a map, a portrait or the playthrough (empty clears it).
   * "bad" when the request is malformed, "none" when there is no playthrough yet.
   */
  label(request: unknown): "ok" | "bad" | "none" {
    const b = request && typeof request === "object" ? (request as { what?: unknown; index?: unknown; label?: unknown }) : null;
    const what = b && (b.what === "map" || b.what === "speaker" || b.what === "playthrough") ? b.what : null;
    const index = b && typeof b.index === "number" && Number.isInteger(b.index) && b.index >= 0 && b.index < 1000 ? b.index : null;
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes or rejects
    const control = /[\u0000-\u001f]/g;
    const label = b && typeof b.label === "string" ? b.label.replace(control, "").trim().slice(0, 80) : null;
    // The playthrough has one name and needs no index; a map or a portrait without a good one is refused.
    if (!what || label === null || (index === null && what !== "playthrough")) return "bad";
    if (!this.log) return "none";
    this.record(
      {
        type: "label_set",
        what,
        index: index ?? 0,
        label,
        frame: this.frame,
        map: this.tracker.state?.map ?? 0,
        battle: null,
        scene: this.tracker.scene,
      },
      true,
    );
    return "ok";
  }

  status(): {
    playthrough: string;
    frame: number;
    scene: string;
    state: GameState | null;
    events: number;
    stored: number;
    recent: Record<string, unknown>[];
  } {
    return {
      playthrough: this.playthrough,
      frame: this.frame,
      scene: this.tracker.scene,
      state: this.tracker.state,
      events: this.events,
      stored: this.stored,
      recent: this.recent.slice(),
    };
  }
}

/** The journal as Markdown, for keeping (the player's own record of their own game). */
export function journalMarkdown(view: PanelView, journal: readonly JournalLine[]): string {
  const out: string[] = [`# Journal: ${view.label}`, ""];
  let lastMap = -1;
  for (const l of journal) {
    if (l.map !== lastMap) {
      lastMap = l.map;
      out.push("", `## ${view.labels.map[l.map] ?? placeName(l.map)}`, "");
    }
    const who = l.speaker === null ? "" : `**${speakerName(view, l.speaker)}:** `;
    out.push(`- ${who}${l.text.replace(/\n/g, " ")}${l.kind === "dialogue" ? "" : ` _(${l.kind})_`}`);
  }
  return out.join("\n") + "\n";
}

/**
 * Frame numbers that only go up: the game's counter starts again after a power cycle, a reload
 * or a loaded state (the kit's NativeSource does the same for the Node host).
 */
export class RisingFrames {
  private last = 0;
  private shift = 0;
  /** The delivery's frame, shifted to continue. */
  delivery(frame: number): number {
    if (frame + this.shift < this.last) this.shift = this.last + 1 - frame;
    this.last = frame + this.shift;
    return this.last;
  }
  /** An event's frame within the delivery `at` (as shifted). */
  event(frame: number, at: number): number {
    return Math.min(at, Math.max(0, frame + this.shift));
  }
}
