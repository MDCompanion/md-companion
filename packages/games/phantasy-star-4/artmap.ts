// Phantasy Star IV's full-area game-art map (packages/games/shared/artmap.ts):
// uses MapCopy + WorldTables (map.ts) to compose plane A + plane B over the entire loaded town,
// dungeon floor, or open field incrementally once the screen is lit and settled.
//
// Round a dialogue box or a menu the game uses the chunk definitions as scratch memory (wideview.ts),
// and for longer than the window flag says. Measured over 3,000 frames of walking and talking:
//   - the routine word ($EC20) becomes 8 on the frame the talk begins; the scratch is written on
//     the next frame, 9 frames before the window flag leaves 0;
//   - after the flag returns to 0 the routine stays 8 for 10 frames with the scratch still there;
//     then the routine is 0 and the game puts the definitions back over 3 frames.
// So the map in memory is the true one only while the window flag is 0 AND the routine is 0 (the
// walking routine), from the fourth such frame on. `inPlay` asks for both, the builder then waits
// CALM_FRAMES of it, and a build under way is dropped the moment either changes. `prepare`
// also asks that plane B in VRAM agrees with the copy (the MISMATCH_LIMIT check of wideview.ts).
// The visible part of plane B alone does not show the scratch: it agreed on frames whose copy was
// wrong in hundreds of cells elsewhere.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import {
  ART_STORE_KEY,
  artMapWatch,
  artPictureFromEvent,
  cramPaletteRgb,
  pictureViewFromEvent,
  rememberArtPicture,
  screenRect,
} from "../shared/artmap.ts";
import type { ArtMapFacts, PictureView } from "../shared/artmap.ts";
import { facing, leaderX, leaderY, winOf } from "./bot/read.ts";
import { isMapMode, MapCopy, MODE_MAP, WorldTables } from "./map.ts";
import { chestsInPlay, FEET, nextLevelReader, panelViews } from "./panels.ts";
import { shopCursor, shopShade } from "./shop.ts";
import type { ArtPanelView, ChestDetail, MapStyle, NextLevel, PanelViews, UnexploredMode } from "./panels.ts";
import { MISMATCH_LIMIT } from "../shared/widesize.ts";
import { readStoreRecord, writeStoreRecord } from "../../companion-kit/src/storekept.ts";
import { gameStyleFromEvent, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { PS4_STYLE } from "./gamestyle.ts";
import type { Explored } from "../shared/explored.ts";
import { factsField, factsFrom, knowledgeOf } from "./discovery.ts";
import { moreOf, rewardScale } from "./screen.ts";
import { choices } from "./guidance.ts";

export const PS4_SETTINGS_FILE = "settings.json";
/** What the party has seen (towns, floors, the open fields), kept whatever map style or Unexplored setting is chosen. */
export const KEPT_NAME = "explored.json";

export interface PS4Settings {
  mapStyle: MapStyle;
  unexplored: UnexploredMode;
}

export const DEFAULT_PS4_SETTINGS: PS4Settings = { mapStyle: "art", unexplored: "shown" };

export type PS4PanelAction = { mapStyle?: MapStyle; unexplored?: UnexploredMode };

export function ps4SettingsFrom(raw: unknown): PS4Settings {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    mapStyle: r.mapStyle === "simple" ? "simple" : "art",
    unexplored: r.unexplored === "hidden" ? "hidden" : "shown",
  };
}

/** A game's kept map options (settings.json in its own store); the defaults when none or unreadable. Phantasy Star II and III use it too. */
export async function readMapSettings(store: PanelStore | null, defaults = DEFAULT_PS4_SETTINGS): Promise<PS4Settings> {
  if (!store) return defaults;
  try {
    const saved = await store.get(PS4_SETTINGS_FILE);
    if (saved) {
      const value = JSON.parse(new TextDecoder().decode(saved));
      const settings = ps4SettingsFrom(value);
      if (value?.unexplored !== "hidden" && value?.unexplored !== "shown") settings.unexplored = defaults.unexplored;
      return settings;
    }
  } catch {
    // Ignore corrupt/absent settings and fall back to defaults.
  }
  return defaults;
}

/** The options after a panel's action (PS4PanelAction), a change written to `store` at once; the same object when nothing changed. */
export function actOnMapSettings(settings: PS4Settings, action: unknown, store: PanelStore | null): PS4Settings {
  if (!action || typeof action !== "object") return settings;
  const a = action as PS4PanelAction;
  let next = settings;
  if ((a.mapStyle === "art" || a.mapStyle === "simple") && next.mapStyle !== a.mapStyle) next = { ...next, mapStyle: a.mapStyle };
  if ((a.unexplored === "shown" || a.unexplored === "hidden") && next.unexplored !== a.unexplored)
    next = { ...next, unexplored: a.unexplored };
  if (next !== settings && store) void store.set(PS4_SETTINGS_FILE, new TextEncoder().encode(JSON.stringify(next))).catch(() => {});
  return next;
}

/** Converts Phantasy Star IV's facing word (0 south, 4 north, 8 east, 12 west) to degrees (0 east, 90 south). */
export function facingAngle(face: number): number {
  if (face === 0) return 90;
  if (face === 4) return 270;
  if (face === 8) return 0;
  if (face === 12) return 180;
  return 90;
}

const ART_OFF: ArtPanelView = {
  on: false,
  key: "",
  width: 0,
  height: 0,
  storeKey: ART_STORE_KEY,
  storeReady: false,
  party: null,
  screen: null,
  chests: [],
  places: [],
};

/** The routine word's value while the party walks freely (bot/read.ts: "free control on a map"). */
const ROUTINE_WALKING = 0;

/**
 * Frames of walking routine and no window before a build: the game takes 3 to put the chunk
 * definitions back (see the top of this file), so twice that.
 */
export const CALM_FRAMES = 6;
/** Cell rows composed per frame: a town (128 rows) in 2 frames, the open field (512) in 8. */
const ROWS_PER_FRAME = 64;

/** Checks plane B in VRAM against `copy` without mutating `machine.renderer`. */
function planeBAgrees(machine: Genesis, copy: MapCopy): boolean {
  const vdp = machine.vdp;
  const reg = vdp.reg;
  if (reg[11]! & 7) return false;
  const width = (reg[12]! & 1) !== 0 ? 320 : 256;
  const height = (reg[1]! & 0x08) !== 0 ? 240 : 224;
  const planeW = [32, 64, 32, 128][reg[16]! & 3]!;
  const planeH = [32, 64, 32, 128][(reg[16]! >> 4) & 3]!;
  const maskX = planeW * 8 - 1;
  const maskY = planeH * 8 - 1;
  const nameTable = (reg[4]! & 0x07) << 13;
  const hScrollAt = ((reg[13]! & 0x3f) << 10) + 2;
  const vram = vdp.vram;
  const word = (at: number) => (vram[at & 0xffff]! << 8) | vram[(at + 1) & 0xffff]!;
  const hScroll = word(hScrollAt) & 0x3ff;
  const vScroll = vdp.vsram[1]! & 0x3ff;
  const l = copy.layers[1]!;
  const ox = l.cameraX;
  const oy = l.cameraY;
  const cx0 = (ox + 7) >> 3;
  const cx1 = (ox + width) >> 3;
  const cy0 = (oy + 7) >> 3;
  const cy1 = (oy + height) >> 3;
  let bad = 0;
  for (let cy = cy0; cy < cy1; cy++) {
    const rowBase = nameTable + (((((cy * 8 - oy + vScroll) & maskY) >> 3) * planeW) << 1);
    for (let cx = cx0; cx < cx1; cx++) {
      const entry = word(rowBase + ((((cx * 8 - ox - hScroll) & maskX) >> 3) << 1));
      if (entry !== copy.tile(1, cx, cy) && ++bad > MISMATCH_LIMIT) return false;
    }
  }
  return true;
}

export function ps4ArtMapFacts(): ArtMapFacts {
  const probe = new MapCopy();
  const frozen = new MapCopy();
  let world: WorldTables | null = null;
  let worldRom: Uint8Array | null = null;

  const tablesFor = (rom: Uint8Array): WorldTables => {
    if (world && worldRom === rom) return world;
    worldRom = rom;
    world = new WorldTables(rom);
    return world;
  };

  return {
    areaSize(rom, ram) {
      probe.take(ram, tablesFor(rom));
      if (!probe.valid) return null;
      const l = probe.layers[0]!;
      return [l.columns << 5, l.rows << 5];
    },
    areaKey(rom, ram) {
      probe.take(ram, tablesFor(rom));
      if (!probe.valid) return "";
      const a = probe.layers[0]!;
      const b = probe.layers[1]!;
      return `ps4:${probe.map}:${a.columns}x${a.rows}:${a.romBase}:${b.romBase}`;
    },
    inPlay(machine) {
      probe.take(machine.ram, tablesFor(machine.rom));
      return probe.valid && probe.mode === MODE_MAP && probe.routine === ROUTINE_WALKING && winOf(machine.ram) === 0;
    },
    prepare(machine) {
      const w = tablesFor(machine.rom);
      frozen.take(machine.ram, w);
      if (!frozen.valid || frozen.mode !== MODE_MAP || frozen.routine !== ROUTINE_WALKING || winOf(machine.ram) !== 0) return false;
      return planeBAgrees(machine, frozen);
    },
    layoutStamp(rom, ram) {
      // The layouts and their shape (FNV-1a). A map kept as a band changes as the camera moves:
      // its place in the ROM says which map it is, as in wideview.ts `layoutsDiffer`.
      probe.take(ram, tablesFor(rom));
      let h = 0x811c9dc5;
      const mix = (v: number) => {
        h = Math.imul(h ^ (v & 0xff), 0x01000193);
      };
      for (const l of probe.layers) {
        mix(l.columns);
        mix(l.rows);
        mix(l.kept);
        for (let s = 0; s < 32; s += 8) mix(l.romBase >> s);
        if (l.romBase >= 0) continue;
        const bytes = l.columns * l.kept;
        for (let i = 0; i < bytes; i++) mix(l.layout[i]!);
      }
      return h >>> 0;
    },
    cell(_rom, _ram, layer, cellX, cellY) {
      return frozen.tile(layer, cellX, cellY);
    },
  };
}

/** `GameModule.watch` for Phantasy Star IV: builds the full-area game-art map incrementally once settled. */
export function watch(machine: Genesis, sink: Parameters<ReturnType<typeof artMapWatch>>[1]) {
  const art = artMapWatch(ps4ArtMapFacts(), { rowsPerFrame: ROWS_PER_FRAME, calmFrames: CALM_FRAMES })(machine, sink);
  // The window font, colours and frame for "Second screen theme: Game" (shared/gamestyle.ts).
  const style = gameStyleWatch(PS4_STYLE)(machine, sink);
  let cursor = 0;
  // What the party has found out of each kind of enemy (discovery.ts): sent when it changes, and now
  // and then for a page that opened since.
  let record: Explored | null = null;
  let facts = -1;
  let since = 0;
  return {
    afterFrame() {
      art.afterFrame();
      style.afterFrame();
      const known = knowledgeOf(machine);
      if (known && (known !== record || known.factCount !== facts || ++since >= RESEND_FRAMES)) {
        // A load, rewind or restart gives us a different exploration record. Restore the map with it.
        const restored: Record<string, string> = known !== record ? { explored: known.encode() } : {};
        record = known;
        facts = known.factCount;
        since = 0;
        const scale = rewardScale(machine.rom);
        sink.push(KNOWN_EVENT, { ...restored, facts: factsField(known.factList()), scale: scale === null ? "" : String(scale) });
      }
      const next = shopCursor(machine.ram);
      if (next !== cursor) {
        const palette = cramPaletteRgb(machine.vdp.cram);
        // Bright green and red in the shop's character palettes, each sent only when it reads (shopShade).
        const fields: Record<string, string> = {};
        const good = shopShade(palette.subarray(39 * 3, 40 * 3), "good");
        const bad = shopShade(palette.subarray(44 * 3, 45 * 3), "bad");
        if (good) fields.good = good;
        if (bad) fields.bad = bad;
        sink.push("panel_refresh", fields);
      }
      cursor = next;
    },
    reset() {
      art.reset();
      style.reset();
      cursor = 0;
      record = null;
    },
  };
}

/** The event that carries what the party has found out of each kind of enemy. */
export const KNOWN_EVENT = "ps4_known";
const RESEND_FRAMES = 300;

export class PS4PanelObserver implements PageObserver<PanelViews> {
  private readonly observeBase: ReturnType<typeof panelViews>;
  private readonly copy = new MapCopy();
  /** Where the open field's whole layout lies in the ROM. A map kept as a band cannot be read without it. */
  private readonly world: WorldTables | null;
  private readonly store: PanelStore | null;
  private readonly next: NextLevel | null;
  private settings: PS4Settings;
  private base: PanelViews;
  private built: { key: string; map: number; width: number; height: number } | null = null;
  private storedKey = "";
  private readonly chestHeld = { map: -1, all: [] as ChestDetail[] };
  private partyPx: { x: number; y: number; angle: number } | null = null;
  private cameraPx: { x: number; y: number } | null = null;
  private pictureView: PictureView | null = null;
  private gameStyle: GameStyleView | null = null;
  private shopColours?: { good?: string; bad?: string };
  /** Facts the party has found out (discovery.ts), as the game last sent them. */
  known = new Set<number>();
  /** The Battle rewards Tweak's multiplier in the running ROM (1 off), null when not known. */
  private scale: number | null = 1;
  private readonly rom: Uint8Array | null;
  private ram: Uint8Array | null = null;
  private readonly portraits = new Map<number, string | null>();

  constructor(
    rom: Uint8Array | null = null,
    store: PanelStore | null = null,
    initialSettings: PS4Settings = DEFAULT_PS4_SETTINGS,
    kept: unknown = null,
  ) {
    this.next = nextLevelReader(rom);
    this.observeBase = panelViews(rom, { kept, keep: (value) => (store ? writeStoreRecord(store, KEPT_NAME, value) : undefined) });
    this.world = rom ? new WorldTables(rom) : null;
    this.rom = rom;
    this.store = store;
    this.settings = { ...initialSettings };
    this.base = this.observeBase(new Uint8Array(0x10000));
  }

  /** Opens an observer pre-loaded with any persisted `settings.json` from `store`. */
  static async open(rom: Uint8Array | null, store: PanelStore | null, defaults = DEFAULT_PS4_SETTINGS): Promise<PS4PanelObserver> {
    const settings = await readMapSettings(store, defaults);
    return new PS4PanelObserver(rom, store, settings, store ? await readStoreRecord(store, KEPT_NAME) : null);
  }

  /** The game page is closing: keeps what has been seen and not yet kept. */
  close(): void {
    this.observeBase.flush();
  }

  take(_frame: number, ram: Uint8Array | null, events: readonly HookEvent[]): void {
    for (const ev of events) {
      this.gameStyle = gameStyleFromEvent(ev) ?? this.gameStyle;
      if (ev.kind === KNOWN_EVENT) {
        if (ev.fields.explored) {
          this.observeBase.restoreExploration(ev.fields.explored);
          this.chestHeld.map = -1;
          this.chestHeld.all = [];
        }
        this.known = factsFrom(ev.fields.facts);
        this.scale = ev.fields.scale ? Number(ev.fields.scale) : null;
      }
      if (ev.kind === "panel_refresh") this.shopColours = { good: ev.fields.good, bad: ev.fields.bad };
      this.pictureView = pictureViewFromEvent(ev) ?? this.pictureView;
      const pic = artPictureFromEvent(ev);
      if (!pic) continue;
      const parts = (ev.fields.areaKey ?? pic.key).split(":");
      const map = parts[0] === "ps4" ? Number(parts[1]) : -1;
      this.built = { key: pic.key, map: Number.isFinite(map) ? map : -1, width: pic.width, height: pic.height };
      rememberArtPicture(pic.key, pic.bytes);
      if (this.store) {
        const key = pic.key;
        void this.store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (this.built?.key === key) this.storedKey = key;
          })
          .catch(() => {});
      }
    }
    if (!ram) return;
    this.ram = ram;
    this.base = this.observeBase(ram);
    if (this.base.shop) this.base.shop.colours = this.shopColours;
    this.copy.take(ram, this.world);
    if (this.copy.valid && isMapMode(this.copy.mode)) {
      const l = this.copy.layers[0]!;
      const width = l.columns << 5;
      const height = l.rows << 5;
      const px = leaderX(ram);
      const py = leaderY(ram) + FEET;
      this.partyPx = px >= 0 && py >= 0 && px < width && py < height ? { x: px, y: py, angle: facingAngle(facing(ram)) } : null;
      this.cameraPx = { x: l.cameraX, y: l.cameraY };
      chestsInPlay(this.chestHeld, ram, this.copy.mode, this.copy.map, width, height);
    } else {
      this.partyPx = null;
      this.cameraPx = null;
    }
  }

  act(action: unknown): void {
    this.settings = actOnMapSettings(this.settings, action, this.store);
  }

  views(): PanelViews {
    const guide = choices.guidance === "full";
    const area = guide ? this.base.area : { ...this.base.area, chestCount: undefined };
    let shop = this.base.shop;
    if (shop && !guide && !shop.selling && (shop.id === 145 || shop.id === 147)) shop = { ...shop, effect: "" };
    const areaPxW = area.width * area.cellPixels;
    const areaPxH = area.height * area.cellPixels;
    const matches =
      area.on && this.built !== null && this.built.map === area.map && this.built.width === areaPxW && this.built.height === areaPxH;

    let art: ArtPanelView = ART_OFF;
    if (matches && this.built) {
      let chests = this.chestHeld.all;
      if (this.settings.unexplored === "hidden" && !area.field && area.cells.length === area.width * area.height) {
        chests = this.chestHeld.all.filter((c) => {
          const cx = Math.floor(c.x / area.cellPixels);
          const cy = Math.floor(c.y / area.cellPixels);
          const i = cy * area.width + cx;
          return i >= 0 && i < area.cells.length && area.cells.charCodeAt(i) !== 48;
        });
      }
      const places = area.places.map((p) => ({
        x: p.x * area.cellPixels + (area.cellPixels >> 1),
        y: p.y * area.cellPixels + (area.cellPixels >> 1),
        to: p.to,
      }));
      art = {
        on: true,
        key: this.built.key,
        width: this.built.width,
        height: this.built.height,
        storeKey: ART_STORE_KEY,
        storeReady: this.storedKey === this.built.key,
        party: this.partyPx ? { ...this.partyPx } : null,
        screen: this.cameraPx ? screenRect(this.cameraPx.x, this.cameraPx.y, this.pictureView) : null,
        chests,
        places,
      };
    }

    const known = this.known;
    const more = this.ram
      ? moreOf(
          this.rom,
          this.ram,
          (f) => known.has(f),
          this.scale,
          art.on ? { width: art.width, height: art.height } : null,
          this.portraits,
          this.next,
          choices,
        )
      : null;
    return {
      ...this.base,
      area,
      shop,
      goal: choices.guidance === "off" || this.base.scene !== "walking" ? undefined : this.base.goal,
      more,
      art,
      mapStyle: this.settings.mapStyle,
      unexplored: this.settings.unexplored,
      gameStyle: this.gameStyle,
    };
  }
}
