// Dune's battlefield in the game's own art for the second screen, and the companion
// that feeds the Map panel: the picture, the camera's box, the units in their own sprite pictures,
// and the camera jump a tap asks for (jump.ts).
//
// The picture is built by the shared builder (shared/artmap.ts) from the same cells the wide view
// draws: both planes of the grid's squares (wideview.ts cellEntry), over the mission's part of the
// grid only, composed with the tiles and colours in video memory. So it holds the ground, what is
// built (buildings are pictures in the ground plane) and the shroud exactly as the game draws them:
// ground never uncovered is the game's own black. Units are sprites and are not in it: once a
// second the watch draws every unit as the game's sprite routine would (sprites.ts: its frame,
// flips and house colour, from the tiles in video memory) and sends those small pictures with
// their places; others' units only on uncovered squares, as the game hides them.
//
// A picture is taken only while the battlefield is in play (the layout of play, the
// screen lit and steady, both planes on the console's picture equal to the grid), and a build that
// a fade or a menu interrupts is dropped. The ground and the shroud change in play (a building put
// down, damaged or destroyed, ground uncovered), so the area's key holds a sum of the squares'
// picture numbers (every number the planes are drawn from); it is looked at every 40 frames, so
// with the 12 calm frames and the build a change shows within a second, and an unchanged picture
// is not sent again.

import { STATUS_OFF, readStatus } from "./status.ts";
import type { DuneStatusView } from "./status.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artMapWatch,
  artPictureFromEvent,
  base64ToBytes,
  bytesToBase64,
  rememberArtPicture,
} from "../shared/artmap.ts";
import type { ArtMapFacts } from "../shared/artmap.ts";
import { isDark } from "../shared/fog.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { CameraJumper } from "./jump.ts";
import { BuildRunner, MENU_CLOSED, playerFactories, readBuildMenu, readCatalogue } from "./build.ts";
import type { BuildAction, BuildMenuView, Catalogue, PlayerBuilding } from "./build.ts";
import { CAMERA_X, CAMERA_Y, GRID, GRID_SIDE, MAP_OFF, SQUARE_PIXELS, missionBounds, radarOn, readMap } from "./panels.ts";
import { copiedFrames, encodeUnits, unitsPicture } from "./sprites.ts";
import type { DuneMapView } from "./panels.ts";
import { GRACE, cellEntry, contradictions, picturesKnown, playLayout } from "./wideview.ts";
import { u16 as word } from "../shared/bytes.ts";

/** Cells (8 pixels) to a square. */
const CELLS = SQUARE_PIXELS / 8;
/** The area's key is worked out again at most this often, in frames (with the calm frames and the build, under a second). */
const KEY_EVERY = 40;
/** The units' pictures are drawn and sent this often, in frames (a second). */
export const UNITS_EVERY = 60;
/** The event that carries them (sprites.ts encodeUnits). */
export const UNITS_EVENT = "dune_units";

/** On the battlefield in play, and both planes on the console's picture are the grid's (so not a menu or a briefing). */
export function battlefieldInPlay(machine: Genesis): boolean {
  if (!picturesKnown(machine.rom) || isDark(machine) || !playLayout(machine)) return false;
  return contradictions(machine, word(machine.ram, CAMERA_X), word(machine.ram, CAMERA_Y), GRACE) <= GRACE;
}

/** A sum of the picture numbers (ground and shroud) of every square of the mission (FNV-1a). */
export function squaresStamp(ram: Uint8Array, b: { left: number; top: number; width: number; height: number }): number {
  let h = 0x811c9dc5;
  for (let y = b.top; y < b.top + b.height; y++) {
    for (let x = b.left; x < b.left + b.width; x++) {
      const at = GRID + (y * GRID_SIDE + x) * 4;
      h = Math.imul(h ^ ram[at], 0x01000193);
      h = Math.imul(h ^ ram[at + 1], 0x01000193);
    }
  }
  return h >>> 0;
}

/** Dune's facts for the shared builder: the mission's part of the grid, in cells from its first square. */
export function duneArtMapFacts(): ArtMapFacts {
  let bounds: ReturnType<typeof missionBounds> = null;
  let boundsRam: Uint8Array | null = null;
  let key = "";
  let keyAge = KEY_EVERY;
  const boundsOf = (ram: Uint8Array) => {
    if (boundsRam !== ram || !bounds) {
      boundsRam = ram;
      bounds = missionBounds(ram);
    }
    return bounds;
  };
  return {
    areaSize(_rom, ram) {
      const b = missionBounds(ram);
      bounds = b;
      boundsRam = ram;
      if (!b || b.width < 8 || b.height < 8) return null;
      return [b.width * SQUARE_PIXELS, b.height * SQUARE_PIXELS];
    },
    areaKey(_rom, ram) {
      // Once a frame from the builder: worked out again every KEY_EVERY calls.
      if (++keyAge < KEY_EVERY && key) return key;
      keyAge = 0;
      const b = missionBounds(ram);
      bounds = b;
      boundsRam = ram;
      key = b ? `dune:${b.left},${b.top},${b.width}x${b.height}:${squaresStamp(ram, b).toString(36)}` : "";
      return key;
    },
    inPlay: battlefieldInPlay,
    prepare: battlefieldInPlay,
    cell(rom, ram, layer, cellX, cellY) {
      const b = boundsOf(ram);
      if (!b) return 0;
      return cellEntry(rom, ram, layer, cellX + b.left * CELLS, cellY + b.top * CELLS);
    },
  };
}

/**
 * `GameModule.watch` for Dune: the battlefield's picture, built a few rows a frame once play has
 * settled, and once a second in play the units' pictures (UNITS_EVENT).
 */
export function watch(machine: Genesis, sink: WatchFeed) {
  const art = artMapWatch(duneArtMapFacts(), { rowsPerFrame: 32, settleFrames: 12, calmFrames: 12 })(machine, sink as never);
  const copied = copiedFrames(machine.rom);
  let age = UNITS_EVERY;
  let serial = 0;
  return {
    reset() {
      art.reset();
      age = UNITS_EVERY;
    },
    afterFrame() {
      art.afterFrame();
      if (++age < UNITS_EVERY || !battlefieldInPlay(machine)) return;
      age = 0;
      const b = missionBounds(machine.ram);
      if (!b || b.width < 8 || b.height < 8) return;
      const origin = { x: b.left * SQUARE_PIXELS, y: b.top * SQUARE_PIXELS };
      const { picture, drawn, missing } = unitsPicture(machine.rom, machine.ram, machine.vdp.vram, machine.vdp.cram, origin, copied);
      sink.push(
        UNITS_EVENT,
        { key: `dune:${b.left},${b.top},${b.width}x${b.height}:${++serial}`, drawn: String(drawn), missing: String(missing) },
        encodeUnits(picture),
      );
    },
  };
}

/** The units' pictures for the panel: the bytes of encodeUnits as base64, for the map whose key starts `area`. */
export interface DuneUnitsView {
  key: string;
  b64: string;
  drawn: number;
  /** Units seen whose picture was not in video memory, so drawn as nothing. */
  missing: number;
}

export interface DuneArtView {
  on: boolean;
  key: string;
  width: number;
  height: number;
  storeKey: string;
  storeReady: boolean;
}

export interface DuneViews {
  map: DuneMapView;
  art: DuneArtView;
  /** The console's picture in the picture's pixels, or null outside play. */
  screen: { x: number; y: number; width: number; height: number } | null;
  /** The units in their own pictures (the last sent for this battlefield), or null before the first. */
  units: DuneUnitsView | null;
  /** The world pixel of the picture's top left (to turn a tap into a place on the battlefield). */
  origin: { x: number; y: number };
  /** True while the battlefield is in play (the builder's scene): a tap may jump the camera then. */
  playing: boolean;
  /** The game's radar is on (an Outpost built and enough power: panels.ts radarOn). */
  radar: boolean;
  /** The camera jump: what became of the last tap ("" when it was made or none was asked), and jumps made. */
  jump: { note: string; waiting: boolean; made: number };
  /** The Build panel: the open menu's items, or the player's buildings that build with the menu closed. */
  build: DuneBuildView;
  /** The Status panel: credits, power, units and buildings by house, and the quota (status.ts). */
  status: DuneStatusView;
  /** The game's own look for the panels (gamestyle.ts), once its watcher has sent it. */
  gameStyle?: GameStyleView | null;
}

export interface DuneBuildView {
  /** False on a cartridge whose tables are not known: no buttons. */
  known: boolean;
  menu: BuildMenuView;
  /** With no menu open: the player's buildings that build (a yard with its options worked out). */
  factories: PlayerBuilding[];
  /** What became of the last button ("" for none), and whether one is still being carried out. */
  note: string;
  busy: boolean;
}

const ART_OFF: DuneArtView = { on: false, key: "", width: 0, height: 0, storeKey: ART_STORE_KEY, storeReady: false };

/**
 * Dune's companion in the page: work RAM and the builder's pictures in, the Map panel's views out,
 * the jump a tap asks for (`act`) made between two frames (`between`).
 */
export class DunePanelObserver implements PageObserver<DuneViews> {
  private readonly store: PanelStore | null;
  readonly jumper = new CameraJumper();
  private built: { key: string; areaKey: string; width: number; height: number } | null = null;
  private storedKey = "";
  private map: DuneMapView = MAP_OFF;
  private screen: DuneViews["screen"] = null;
  private units: DuneUnitsView | null = null;
  private origin = { x: 0, y: 0 };
  private bounds = "";
  private playing = false;
  private radar = false;
  private status: DuneStatusView = STATUS_OFF;
  private readonly rom: Uint8Array;
  private readonly catalogue: Catalogue | null;
  readonly builder = new BuildRunner();
  private menu: BuildMenuView = MENU_CLOSED;
  private factories: PlayerBuilding[] = [];
  private gameStyle: GameStyleView | null = null;

  constructor(store: PanelStore | null = null, rom: Uint8Array = new Uint8Array(0)) {
    this.store = store;
    this.rom = rom;
    this.catalogue = picturesKnown(rom) ? readCatalogue(rom) : null;
  }

  take(_frame: number, ram: Uint8Array | null, events: readonly HookEvent[]): void {
    for (const ev of events) {
      this.gameStyle = gameStyleFromEvent(ev) ?? this.gameStyle;
      if (ev.kind === ART_SCENE_EVENT) this.playing = ev.fields.on === "1";
      if (ev.kind === UNITS_EVENT) {
        const bytes = ev.data.length > 0 ? ev.data : ev.fields.b64 ? base64ToBytes(ev.fields.b64) : null;
        if (bytes)
          this.units = {
            key: ev.fields.key ?? "",
            b64: bytesToBase64(bytes),
            drawn: Number(ev.fields.drawn) || 0,
            missing: Number(ev.fields.missing) || 0,
          };
        continue;
      }
      const pic = artPictureFromEvent(ev);
      if (!pic) continue;
      this.built = { key: pic.key, areaKey: ev.fields.areaKey ?? "", width: pic.width, height: pic.height };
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
    this.map = readMap(ram);
    this.radar = radarOn(ram);
    this.status = readStatus(ram, this.map.on);
    this.menu = readBuildMenu(ram, this.catalogue);
    this.factories = !this.menu.open && this.map.on ? playerFactories(ram, this.rom, this.catalogue) : [];
    if (!this.map.on) {
      this.screen = null;
      return;
    }
    const b = this.map;
    this.bounds = `dune:${b.left},${b.top},${b.width}x${b.height}:`;
    this.origin = { x: b.left * SQUARE_PIXELS, y: b.top * SQUARE_PIXELS };
    this.screen = { x: word(ram, CAMERA_X) - this.origin.x, y: word(ram, CAMERA_Y) - this.origin.y, width: 320, height: 224 };
  }

  /** `{ jump: { x, y } }`: a tap at that place in the picture's pixels. `{ choose }` or `{ open }`: a Build button (BuildAction). */
  act(action: unknown): void {
    if (!action || typeof action !== "object") return;
    if (this.catalogue && ("choose" in action || "open" in action)) {
      this.builder.ask(action as BuildAction);
      return;
    }
    const j = (action as { jump?: { x?: unknown; y?: unknown } }).jump;
    if (!j || typeof j.x !== "number" || typeof j.y !== "number") return;
    if (!this.map.on) {
      this.jumper.note = "Not now: no battlefield.";
      return;
    }
    this.jumper.note = "";
    this.jumper.ask(this.origin.x + j.x, this.origin.y + j.y);
  }

  between(machine: Genesis): void {
    if (this.jumper.waiting) this.jumper.between(machine);
    if (this.builder.busy) this.builder.between(machine);
  }

  /** A Build button's presses, once a frame; nothing when none was pressed. */
  pad(ram: Uint8Array, held: { buttons: number; any: boolean }): number {
    return this.builder.busy ? this.builder.pad(ram, held) : 0;
  }

  views(): DuneViews {
    const b = this.built;
    const art: DuneArtView =
      this.map.on &&
      b &&
      b.areaKey.startsWith(this.bounds) &&
      b.width === this.map.width * SQUARE_PIXELS &&
      b.height === this.map.height * SQUARE_PIXELS
        ? { on: true, key: b.key, width: b.width, height: b.height, storeKey: ART_STORE_KEY, storeReady: this.storedKey === b.key }
        : ART_OFF;
    return {
      map: this.map,
      art,
      screen: this.screen,
      units: this.units && this.units.key.startsWith(this.bounds) ? this.units : null,
      origin: this.origin,
      playing: this.playing && this.map.on,
      radar: this.radar,
      jump: { note: this.jumper.note, waiting: this.jumper.waiting, made: this.jumper.made },
      build: {
        known: this.catalogue !== null,
        menu: this.menu,
        factories: this.factories,
        note: this.builder.note,
        busy: this.builder.busy,
      },
      status: this.status,
      gameStyle: this.gameStyle,
    };
  }
}
