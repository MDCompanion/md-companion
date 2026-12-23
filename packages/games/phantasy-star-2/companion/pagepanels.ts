// Phantasy Star II's panels: the party and the map: a town, the field or a dungeon floor as the
// game-art picture (artmap.ts), with Phantasy Star IV's "Game art / Simple" and "Unexplored"
// buttons, kept in the game's own settings.json; the surface follows the game (the party in a
// battle). The page host feeds panels.ts (the floor is dungeon.ts's FloorBook, the same one the
// Node host uses for the page beside the game on the PC); the panels are Phantasy Star IV's, which
// draw any party rows and any area map. The floors seen are one JSON record, "explored.json", kept
// in the game's companion storage (so the Saves page carries it) and read again when the game page
// opens.

import type { PageContext, PageObserver, PagePanels, PagePanel, PanelDisplaySetting } from "../../../companion-kit/src/pagepanels.ts";
import { readStoreRecord, writeStoreRecord } from "../../../companion-kit/src/storekept.ts";
import { QUICK_MAP, STYLE, followScene, mapPanelOf, partyPanel } from "../../phantasy-star-4/companion/pagepanels.ts";
import { actOnMapSettings, readMapSettings } from "../../phantasy-star-4/artmap.ts";
import { panelViews } from "../panels.ts";
import type { PanelViews } from "../panels.ts";
import { ART_STORE_KEY, artPictureFromEvent, pictureViewFromEvent, rememberArtPicture, screenRect } from "../../shared/artmap.ts";
import type { PictureView } from "../../shared/artmap.ts";
import type { ArtPanelView } from "../../phantasy-star-4/panels.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { PS2_PANEL_STYLE } from "./panelstyle.ts";

import { techniqueView } from "../techniques.ts";
import { shopView } from "../shop.ts";
import { drawShop } from "./shop.ts";
import { TECH_STYLE, techniquePanel } from "./techniques.ts";
import { Walk, shure, floorKey } from "../walk.ts";
import { withTrail, WALK_STYLE } from "./walk.ts";

let showGoal = false;
const guidance: PanelDisplaySetting = {
  key: "phantasy-star-2.guidance",
  label: "Guidance",
  normal: "off",
  choices: [
    { value: "off", label: "Off" },
    { value: "next", label: "Next goal" },
  ],
  hint: () => "Show the next story step above the map. Tap it for the full hint.",
  changed: (value) => {
    showGoal = value === "next";
  },
};

/** The name of the record of floors seen among the game's kept records. */
export const KEPT_NAME = "explored.json";

/** The PageObserver the page host feeds: every delivery observed in order, the views as the last one left them. */
export async function observeCompanion(context: PageContext): Promise<PageObserver<PanelViews>> {
  const walk = new Walk();
  const observe = panelViews(
    {
      kept: await readStoreRecord(context.store, KEPT_NAME),
      keep: (value) => writeStoreRecord(context.store, KEPT_NAME, value),
      now: () => context.now(),
    },
    context.rom,
  );
  let views: PanelViews = observe(new Uint8Array(0x10000));
  let settings = await readMapSettings(context.store);
  // The latest snapshot is looked at when views are asked for (a few times a second), not at every delivery.
  let latest: { ram: Uint8Array; frame: number } | null = null;
  let looked: Uint8Array | null = null;
  // The game-art picture of the town or field last built (artmap.ts), kept for the panel's window as Phantasy Star IV's is.
  let built: { key: string; areaKey: string; width: number; height: number } | null = null;
  let storedKey = "";
  let pictureView: PictureView | null = null;
  let gameStyle: GameStyleView | null = null;
  return {
    take(frame, ram, events) {
      for (const ev of events) {
        if (ev.kind === "jump") {
          walk.reset();
          latest = null;
          looked = null;
          views = observe(new Uint8Array(0x10000));
          built = null;
          storedKey = "";
        }
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        pictureView = pictureViewFromEvent(ev) ?? pictureView;
        const pic = artPictureFromEvent(ev);
        if (!pic) continue;
        const key = pic.key;
        built = { key, areaKey: ev.fields.areaKey ?? "", width: pic.width, height: pic.height };
        rememberArtPicture(key, pic.bytes);
        const map = Number(ev.fields.areaKey?.split(":")[1]);
        if (shure(map)) void context.store.set(floorKey(map), pic.bytes).catch(() => {});
        void context.store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (built?.key === key) storedKey = key;
          })
          .catch(() => {});
      }
      if (ram) {
        walk.take(frame, ram);
        latest = { ram, frame };
      }
    },
    views() {
      if (latest && latest.ram !== looked) {
        looked = latest.ram;
        views = observe(latest.ram, latest.frame, pictureView);
        const technique = techniqueView(latest.ram, context.rom, views.party);
        const shop = shopView(latest.ram, context.rom);
        if (technique) views.technique = technique;
        if (shop) views.shop = shop;
      }
      const { area, spot } = views;
      const { goal, ...rest } = views;
      const showing = showGoal && goal ? views : rest;
      if (!spot) return { ...showing, gameStyle };
      const matches = built !== null && built.areaKey === `ps2:${area.map}:${area.width}x${area.height}`;
      const art: ArtPanelView =
        matches && built
          ? {
              on: true,
              key: built.key,
              width: built.width,
              height: built.height,
              storeKey: ART_STORE_KEY,
              storeReady: storedKey === built.key,
              party: spot.party,
              screen: screenRect(spot.screen.x, spot.screen.y, pictureView),
              chests: views.chests ?? [],
              places: [],
            }
          : {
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
      // A place whose picture is not built yet says "Loading", as Phantasy Star IV's map does.
      const journey = art.on && views.scene === "walking" ? walk.view(area.map, art.key, area.cells, views.chests ?? []) : undefined;
      return {
        ...showing,
        ...(journey ? { journey } : {}),
        art,
        loading: !matches,
        gameStyle,
        mapStyle: settings.mapStyle,
        unexplored: settings.unexplored,
      };
    },
    act(action) {
      settings = actOnMapSettings(settings, action, context.store);
    },
    close: () => observe.flush(),
  };
}

const map = withTrail(mapPanelOf("phantasy-star-2"));
const tech = PS2_PANEL_STYLE.wrap(techniquePanel);
const storePanel: PagePanel<PanelViews> = {
  id: "shop",
  title: "Shop",
  draw(root, v, size) {
    drawShop(root, v.shop ?? null, size);
  },
};
const shop = PS2_PANEL_STYLE.wrap(storePanel);

export const pagePanels: PagePanels<PanelViews> = {
  oneScreenTabs: {},
  observe: observeCompanion,
  style: STYLE + TECH_STYLE + WALK_STYLE + PS2_PANEL_STYLE.css,
  temporary: (v) => (v.technique ? tech : v.shop ? shop : null),
  follow: followScene,
  quick: QUICK_MAP,
  panels: [PS2_PANEL_STYLE.wrap(map), PS2_PANEL_STYLE.wrap(partyPanel)],
  displaySettings: [PS2_PANEL_STYLE.display, guidance],
  dress: (p) => PS2_PANEL_STYLE.wrap(p),
};
