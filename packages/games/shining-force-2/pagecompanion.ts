// The companion run inside the page (the page host, packages/standalone/pagehost.ts). Pure: tested
// in Node against the Node host (host.ts).
//
// The same working part as the PC's Node host (session.ts), fed the same deliveries; the logs
// live in the page's own storage (the companion kit's pagelog.ts over IndexedDB, under the game's
// id) instead of files. Its views are what the PC's companion page receives over its live updates
// (the view, the live view and the journal), plus where each map's picture comes from, because
// here the panels draw the pictures themselves (companion/pagepanels.ts).

import { PageShelf } from "../../companion-kit/src/pagelog.ts";
import type { PageContext, PageObserver } from "../../companion-kit/src/pagepanels.ts";
import { sceneOf } from "./panels.ts";
import type { JournalLine, LiveView, PageScene, PanelView } from "./panels.ts";
import { CompanionSession, RisingFrames } from "./session.ts";
import type { PictureSource } from "./session.ts";
import { GAME_STYLE_EVENT, gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

export { panelFor, sceneOf } from "./panels.ts";
export type { PageScene } from "./panels.ts";

export interface PageViews {
  view: PanelView;
  live: LiveView;
  /** What the game is doing now (sceneOf), for following the game. */
  scene: PageScene | null;
  lines: readonly JournalLine[];
  /** Where each map's picture comes from: a file kept beside the log (`logDir`/maps/<file>). */
  pictures: Record<number, PictureSource>;
  /** The same for the battlefields, by battle. */
  fields?: Record<number, PictureSource>;
  /** The log on show, as a key prefix in the companion's storage ("" before any). */
  logDir: string;
  /** The running game's window look (gamestyle.ts), when read. */
  gameStyle?: GameStyleView | null;
}

/** What a panel may ask: the player's own name for a map, a portrait or the playthrough. */
export interface LabelAction {
  kind: "label";
  what: "map" | "speaker" | "playthrough";
  index: number;
  label: string;
}

/** A panel needs a picture from the cartridge (art.ts): it is kept beside the log, as `logDir`/art/<name>.bin. */
export interface ArtAction {
  kind: "art";
  names: string[];
}

export interface PageCompanion extends PageObserver<PageViews> {
  session: CompanionSession;
  shelf: PageShelf;
}

/** Opens the companion: reads every playthrough kept in the page's storage, shows the one played last. */
export async function openPageCompanion(
  context: PageContext,
  options: { session?: string; later?: ((fn: () => void, ms: number) => void) | null } = {},
): Promise<PageCompanion> {
  const shelf = await PageShelf.load(context.store, { now: context.now, later: options.later });
  const session = new CompanionSession(context.rom, shelf, { now: context.now, session: options.session });
  const frames = new RisingFrames();
  let view: PanelView | null = null;
  let viewMade = -1;
  let live: LiveView | null = null;
  let gameStyle: GameStyleView | null = null;
  let styleSerial = 0;
  return {
    session,
    shelf,
    take(frame, ram, events) {
      const at = frames.delivery(frame);
      for (const e of events) {
        if (e.kind === GAME_STYLE_EVENT) {
          const s = gameStyleFromEvent(e);
          if (s) {
            gameStyle = s;
            styleSerial++;
          }
          continue;
        }
        session.hook({ ...e, frame: frames.event(e.frame, at) });
      }
      if (ram && ram.length === 0x10000) session.snapshot(at, ram);
      // The panels draw a map from the copy in storage: a roof taken off or a door opened is written at once, not a second later.
      if (events.some((e) => e.kind === "map_picture")) void shelf.flush();
    },
    version() {
      live = session.live();
      return `${session.openSerial}|${session.viewSerial}|${session.journal.length}|${styleSerial}|${JSON.stringify(live)}`;
    },
    views() {
      if (!view || viewMade !== session.viewSerial) {
        view = session.view();
        viewMade = session.viewSerial;
      }
      const log = session.current;
      const now = live ?? session.live();
      return {
        view,
        live: now,
        scene: now.connected ? sceneOf(now) : null,
        lines: session.journal,
        pictures: session.allPictures(),
        fields: session.allFields(),
        logDir: log ? ((log as { dir?: string }).dir ?? "") : "",
        ...(gameStyle ? { gameStyle } : {}),
      };
    },
    act(action) {
      const a = action as Partial<LabelAction | ArtAction> | null;
      if (a && a.kind === "label") session.label(a);
      if (a && a.kind === "art" && Array.isArray(a.names)) {
        for (const name of a.names.slice(0, 64)) session.keepArt(name);
        void shelf.flush();
      }
    },
    close() {
      void shelf.flush();
    },
  };
}
