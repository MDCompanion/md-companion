// Phantasy Star III's party and map panels, drawn by the same panels as Phantasy Star IV's (the views
// have the same shape). The map is the game-art picture of the map walked (artmap.ts); Simple draws
// the explored record instead. That record also veils the art when Unexplored is Hidden, so what was
// seen is kept whatever the style.
// The page host (pagehost.ts) hands this observer the frame number and work RAM every few frames and
// asks for views a few times a second. The record is one JSON record, "explored.json", in the game's
// companion storage (IndexedDB; the app's own storage on Android). host.ts runs the same logic in
// Node and keeps the record as a file.
//
// The record is read when the page opens, written at most once every WRITE_EVERY_MS while it changes,
// and at once when the page closes (PageObserver.close, called on pagehide).
//
// Rewind, state loads and power cycles keep the record: a rewind is most often a retry of a battle or
// a wrong turn, and forgetting the ground walked would only make the map less use. The first snapshot
// after a jump in time marks nothing, as the camera and map may be mid-change.

import type { PageContext, PageObserver, PagePanels, PanelSetup } from "../../../companion-kit/src/pagepanels.ts";
import { QUICK_MAP, STYLE, followScene, mapPanelOf, partyPanel } from "../../phantasy-star-4/companion/pagepanels.ts";
import { actOnMapSettings, readMapSettings } from "../../phantasy-star-4/artmap.ts";
import type { ArtPanelView, ChestDetail } from "../../phantasy-star-4/panels.ts";
import { ART_STORE_KEY, artPictureFromEvent, pictureViewFromEvent, rememberArtPicture, screenRect } from "../../shared/artmap.ts";
import type { PictureView } from "../../shared/artmap.ts";
import { inFreePlay, ps3AreaKey } from "../artmap.ts";
import { readStoreRecord, writeStoreRecord } from "../../../companion-kit/src/storekept.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { BATTLE_SCENE, chestsOf, enemiesView, ExploredMap, partyView, SCENE, sceneOf, spotOf } from "../panels.ts";
import type { PanelViews, Spot } from "../panels.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { PS3_PANEL_STYLE } from "./panelstyle.ts";
import { goalOf } from "../goals.ts";

export const KEPT_NAME = "explored.json";
/** A change is written no more often than this (and the first change at once). */
export const WRITE_EVERY_MS = 3000;
/** A step forward of more frames than this between deliveries is a state from later on, not play. */
export const JUMP_FRAMES = 120;

/** The companion's logic: deliveries in (frame and work RAM), views out, the record kept and taken back. */
export interface Ps3Companion {
  /** One delivery's frame number: a jump in it is not taken as a steady map. */
  frame(frame: number): void;
  observe(ram: Uint8Array): PanelViews;
  /** Writes the record now if anything is not yet kept (the game page is closing). */
  close(): void;
  /** The record now (for tests). */
  map: ExploredMap;
}

/** The logic, from what was kept and a way to keep it (the page host's PanelSetup, the Node host's files, or a stand-in). */
export function openCompanion(
  setup: Pick<PanelSetup, "kept" | "keep"> & { rom?: Uint8Array | null },
  now: () => number = () => Date.now(),
): Ps3Companion {
  const rom = setup.rom ?? null;
  const map = new ExploredMap();
  map.restore(setup.kept[KEPT_NAME]);
  map.dirty = false;
  let writtenAt = -Infinity;
  let last = -1;
  const write = () => {
    writtenAt = now();
    setup.keep(KEPT_NAME, map.keep());
  };
  return {
    map,
    frame(frame) {
      // A jump in time either way (more than a few deliveries forward, or any step back): the record
      // stays, only the next snapshot is not trusted to be steady.
      if (last >= 0 && (frame < last || frame - last > JUMP_FRAMES)) map.jumped();
      last = frame;
    },
    observe(ram) {
      map.take(ram);
      if (map.dirty && now() - writtenAt >= WRITE_EVERY_MS) write();
      return {
        party: partyView(ram),
        area: map.area(),
        scene: sceneOf(ram),
        ...(word(ram, SCENE) === BATTLE_SCENE ? { enemies: enemiesView(ram, rom) } : { goal: goalOf(ram) }),
      };
    },
    close() {
      if (map.dirty) write();
    },
  };
}

/** The PageObserver the page host feeds: every delivery's frame, the latest snapshot looked at when views are asked for. */
export async function observeCompanion(context: PageContext): Promise<PageObserver<PanelViews>> {
  const logic = openCompanion(
    {
      rom: context.rom,
      // A record that does not read as JSON is left out.
      kept: await readStoreRecord(context.store, KEPT_NAME).then((v) => (v === null ? {} : { [KEPT_NAME]: v })),
      keep: (name, value) => writeStoreRecord(context.store, name, value),
    },
    () => context.now(),
  );
  let ram: Uint8Array | null = null;
  let looked: Uint8Array | null = null;
  let views: PanelViews = { party: [], area: logic.map.area() };
  let gameStyle: GameStyleView | null = null;
  let settings = await readMapSettings(context.store);
  // The picture last built (artmap.ts), kept for the panel's own window as Phantasy Star IV's is.
  let built: { key: string; areaKey: string; width: number; height: number } | null = null;
  let storedKey = "";
  let pictureView: PictureView | null = null;
  // The party and the screen while walking; through a battle or a menu the last one stays.
  let spot: Spot | null = null;
  // The chests, read in free play only (while a map loads the table may still hold the last map's).
  let chests: ChestDetail[] = [];
  return {
    take(frame, snapshot, events) {
      for (const ev of events) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        pictureView = pictureViewFromEvent(ev) ?? pictureView;
        const pic = artPictureFromEvent(ev);
        if (!pic) continue;
        const key = pic.key;
        built = { key, areaKey: ev.fields.areaKey ?? "", width: pic.width, height: pic.height };
        rememberArtPicture(key, pic.bytes);
        void context.store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (built?.key === key) storedKey = key;
          })
          .catch(() => {});
      }
      if (!snapshot) return;
      logic.frame(frame);
      ram = snapshot;
    },
    views() {
      if (ram && ram !== looked) {
        looked = ram;
        views = logic.observe(ram);
        if (views.scene === "walking") spot = spotOf(ram) ?? spot;
        if (inFreePlay(ram)) chests = chestsOf(ram);
      }
      const { area } = views;
      const matches = built !== null && area.on && built.areaKey === ps3AreaKey(area.map, area.width >> 2, area.height >> 2);
      const art: ArtPanelView = {
        on: matches,
        key: matches ? built!.key : "",
        width: matches ? built!.width : 0,
        height: matches ? built!.height : 0,
        storeKey: ART_STORE_KEY,
        storeReady: matches && storedKey === built!.key,
        party: matches ? (spot?.party ?? null) : null,
        screen: matches && spot ? screenRect(spot.screen.x, spot.screen.y, pictureView) : null,
        chests: matches ? chests : [],
        places: [],
      };
      return { ...views, gameStyle, art, mapStyle: settings.mapStyle, unexplored: settings.unexplored, loading: area.on && !matches };
    },
    act(action) {
      settings = actOnMapSettings(settings, action, context.store);
    },
    close: () => logic.close(),
  };
}

export const pagePanels: PagePanels<PanelViews> = {
  oneScreenTabs: {},
  observe: observeCompanion,
  style: STYLE + PS3_PANEL_STYLE.css,
  follow: followScene,
  // The map over the game at one key (N) or the Map button, as Phantasy Star IV's.
  quick: QUICK_MAP,
  panels: [PS3_PANEL_STYLE.wrap(mapPanelOf("phantasy-star-3")), PS3_PANEL_STYLE.wrap(partyPanel)],
  displaySettings: [PS3_PANEL_STYLE.display],
  dress: (p) => PS3_PANEL_STYLE.wrap(p),
};
