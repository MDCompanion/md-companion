// Herzog Zwei's battlefield in the game's own art for the Map panel, and the companion that feeds
// the panels.
//
// The picture is built by the shared builder (shared/artmap.ts), as Dune's is: the map is the same
// 64 x 64 squares of 32 pixels, each square a block of 4 x 4 name-table words in work RAM
// (panels.ts mapCell), composed with the tiles and colours in video memory. The ground does not
// change in a battle, so a picture is built once per battlefield; bases, units and both mechs are
// drawn over it by the panel from work RAM. Built only in a battle with the screen lit and the
// player's order menu shut (the menu draws over the view).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import type { ArtMapFacts } from "../shared/artmap.ts";
import { isDark } from "../shared/fog.ts";
import { gameStyleFromEvent, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { HZ_STYLE } from "./gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { LAYOUT, MAP_NUMBER, MECHS, OFF, SQUARES, WORLD, inBattle, mapCell, readViews } from "./panels.ts";
import type { HzViews } from "./panels.ts";
import { Buyer, Pilot, liftPlace, mapNumber, shop } from "./touch.ts";
import type { Errand, ShopItem } from "./touch.ts";

/** obj_flags bit: the order menu is open (game.h MECH_MENU_OPEN). */
const MENU_OPEN = 0x40;
/** The area's key is worked out again this often, in frames. */
const KEY_EVERY = 60;

export function battleInPlay(machine: Genesis): boolean {
  return inBattle(machine.ram) && (machine.ram[MECHS[0]] & MENU_OPEN) === 0 && !isDark(machine);
}

/** The battlefield's number and a sum of its layout (FNV-1a): another map gives another key. */
export function layoutKey(ram: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < SQUARES * SQUARES * 2; i++) h = Math.imul(h ^ ram[LAYOUT + i], 0x01000193);
  return `hz:${u16(ram, MAP_NUMBER)}:${(h >>> 0).toString(36)}`;
}

export function hzArtMapFacts(): ArtMapFacts {
  let key = "";
  let age = KEY_EVERY;
  return {
    areaSize: (_rom, ram) => (inBattle(ram) ? [WORLD, WORLD] : null),
    areaKey(_rom, ram) {
      if (++age < KEY_EVERY && key) return key;
      age = 0;
      key = inBattle(ram) ? layoutKey(ram) : "";
      return key;
    },
    inPlay: battleInPlay,
    // One plane holds the map: the same word on both layers draws it once.
    cell: (_rom, ram, _layer, cellX, cellY) => mapCell(ram, cellX, cellY),
  };
}

/** `GameModule.watch`: the battlefield's picture, built a few rows a frame once the battle has settled. */
export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const art = artMapWatch(hzArtMapFacts(), { settleFrames: 12, calmFrames: 12 })(machine, sink as never);
  // The order menu's look for "Second screen theme: Game" (gamestyle.ts).
  const style = gameStyleWatch(HZ_STYLE)(machine, sink);
  return {
    afterFrame() {
      art.afterFrame();
      style.afterFrame();
    },
    reset() {
      art.reset();
      style.reset();
    },
  };
}

export interface HzArtView {
  on: boolean;
  key: string;
  storeKey: string;
  storeReady: boolean;
}

/** The panels' taps and buttons (touch.ts): what this battlefield sells, and how the last errand went. */
export interface HzTouchView {
  shop: ShopItem[];
  busy: boolean;
  note: string;
}

export interface HzPageViews extends HzViews {
  art: HzArtView;
  touch: HzTouchView;
  gameStyle?: GameStyleView | null;
}

/** What a panel sends (PanelTools.act): an errand at a world place, or a unit to buy. */
export type HzAction = { errand: Errand; x: number; y: number } | { buy: { type: number; order: number } };

const ART_OFF: HzArtView = { on: false, key: "", storeKey: ART_STORE_KEY, storeReady: false };

/**
 * The page's companion: work RAM and the builder's pictures in, the panels' views out, and the
 * panels' errands played as pad presses (touch.ts).
 */
export class HzPanelObserver implements PageObserver<HzPageViews> {
  private readonly store: PanelStore | null;
  private readonly rom: Uint8Array | null;
  readonly pilot = new Pilot();
  readonly buyer = new Buyer();
  private shop: ShopItem[] = [];
  private shopMap = -1;
  private ram: Uint8Array | null = null;
  private built: { key: string; areaKey: string } | null = null;
  private storedKey = "";
  private ramKey = "";
  private age = KEY_EVERY;
  private views_: HzViews = OFF;
  private gameStyle: GameStyleView | null = null;

  constructor(store: PanelStore | null = null, rom: Uint8Array | null = null) {
    this.store = store;
    this.rom = rom;
  }

  /** A panel's errand or purchase (HzAction); anything else is ignored. */
  act(action: unknown): void {
    if (!action || typeof action !== "object") return;
    const a = action as Partial<{ errand: unknown; x: unknown; y: unknown; buy: { type?: unknown; order?: unknown } }>;
    if (!this.views_.on) {
      this.pilot.note = "Not now: no battle.";
      return;
    }
    if (a.buy && typeof a.buy.type === "number" && typeof a.buy.order === "number") {
      this.pilot.cancel();
      this.pilot.note = "";
      this.buyer.ask(a.buy.type, a.buy.order);
      return;
    }
    if ((a.errand !== "fly" && a.errand !== "lift" && a.errand !== "drop") || typeof a.x !== "number" || typeof a.y !== "number") return;
    this.buyer.cancel();
    this.buyer.note = "";
    let { x, y } = a;
    if (a.errand === "lift") {
      const at = this.ram ? liftPlace(this.ram, x, y) : null;
      if (!at) {
        this.pilot.cancel();
        this.pilot.note = "Nothing of yours to lift there: tap one of your units.";
        return;
      }
      ({ x, y } = at);
    }
    this.pilot.ask(a.errand, x, y);
  }

  /** The errand's presses, once a frame; nothing when none was asked. */
  pad(ram: Uint8Array, held: { buttons: number; any: boolean }): number {
    if (this.buyer.busy) return this.buyer.pad(ram, held);
    return this.pilot.busy ? this.pilot.pad(ram, held) : 0;
  }

  take(_frame: number, ram: Uint8Array | null, events: readonly HookEvent[]): void {
    for (const ev of events) {
      this.gameStyle = gameStyleFromEvent(ev) ?? this.gameStyle;
      const pic = artPictureFromEvent(ev);
      if (!pic) continue;
      this.built = { key: pic.key, areaKey: ev.fields.areaKey ?? "" };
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
    this.views_ = readViews(ram);
    if (this.views_.on && this.rom && mapNumber(ram) !== this.shopMap) {
      this.shopMap = mapNumber(ram);
      this.shop = shop(this.rom, this.shopMap);
    }
    if (!this.views_.on) this.ramKey = "";
    else if (++this.age >= KEY_EVERY || !this.ramKey) {
      this.age = 0;
      this.ramKey = layoutKey(ram);
    }
  }

  views(): HzPageViews {
    const b = this.built;
    const art: HzArtView =
      this.views_.on && b && b.areaKey === this.ramKey
        ? { on: true, key: b.key, storeKey: ART_STORE_KEY, storeReady: this.storedKey === b.key }
        : ART_OFF;
    const touch = { shop: this.shop, busy: this.pilot.busy || this.buyer.busy, note: this.buyer.note || this.pilot.note };
    return { ...this.views_, art, touch, ...(this.gameStyle ? { gameStyle: this.gameStyle } : {}) };
  }
}
