// Starflight's companion run inside the page (the page host, packages/standalone/pagehost.ts).
// Pure: tested in Node (test/session.test.ts).
//
// The session (session.ts) is fed the player's deliveries; the playthroughs' logs live in the page's
// own storage (the companion kit's pagelog.ts over IndexedDB, under the game's id), in the same lines
// as the PC host's events.jsonl files (host.ts). "splits.json" beside them is the list of untagged
// playthroughs the player split.

import { PageShelf } from "../../companion-kit/src/pagelog.ts";
import type { PageContext, PageObserver } from "../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { addressesOf } from "./addresses.ts";
import { ART_NAME, packArt, readArt } from "./art.ts";
import { Pilot, isPilotAction } from "./pilot.ts";
import { pilotKnows } from "./pilot-read.ts";
import { StarflightSession } from "./session.ts";
import { SURFACE_MAP_NAME, SurfaceMapper } from "./surfacemap.ts";
import type { SessionAction, SessionView } from "./session.ts";

export const SPLITS = "splits.json";
/** Journal lines sent with each view (the session keeps the last 1,000). */
export const JOURNAL_SENT = 100;

export interface PageCompanion extends PageObserver<SessionView> {
  /** True while the pilot asks for its presses to be played fast (Pilot.fast); the page hands it to PlayerHandle.setAutoFast. */
  fast(): boolean;
  session: StarflightSession;
  pilot: Pilot;
  shelf: PageShelf;
}

/** Opens the companion: reads every playthrough kept in the page's storage and shows the one written to last. */
export async function openPageCompanion(
  context: PageContext,
  options: { later?: ((fn: () => void, ms: number) => void) | null } = {},
): Promise<PageCompanion> {
  const shelf = await PageShelf.load(context.store, { now: context.now, later: options.later });
  let splits: Record<string, number> = {};
  try {
    const bytes = await context.store.get(SPLITS);
    if (bytes) splits = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, number>;
  } catch {
    // unreadable: start with none, never repair it in place
  }
  const session = new StarflightSession(context.rom, shelf, {
    now: context.now,
    splits,
    keepSplits: (s) =>
      void context.store
        .set(SPLITS, new TextEncoder().encode(JSON.stringify(s)))
        .catch((e) => console.warn("Starflight: the playthrough split was not saved", e)),
  });
  const latest = shelf.latest();
  if (latest) session.openLog(latest);
  // The touch bridge and "Fly here": the buttons are pressed in the player's own input path (pad below).
  const pilot = new Pilot(pilotKnows(context.rom), addressesOf(context.rom));
  let seen: Uint8Array | null = null;
  let pilotKey = "";
  // The planet's map (surfacemap.ts): its picture kept in the page's storage for the panel page
  // (a few tens of kilobytes, once per planet and hour of its day), what is on it in the views.
  const surface = new SurfaceMapper(context.rom);
  // The game's own pictures for the panels (art.ts), made again each time from the cartridge in play.
  const art = readArt(context.rom);
  if (art) void context.store.set(ART_NAME, packArt(art)).catch(() => {});
  // The game's look (companion.ts watch), and how many have come, so a new one is drawn.
  let gameStyle: GameStyleView | null = null;
  let looks = 0;
  return {
    session,
    shelf,
    pilot,
    take(frame, ram, events) {
      for (const e of events) {
        if (e.kind === "jump") pilot.reset();
        const look = gameStyleFromEvent(e);
        if (look) [gameStyle, looks] = [look, looks + 1];
        session.hook(e);
      }
      if (ram && ram.length === 0x10000) {
        session.snapshot(frame, ram);
        seen = ram;
        pilotKey = JSON.stringify(pilot.view(ram));
        const picture = surface.update(ram);
        if (picture) void context.store.set(SURFACE_MAP_NAME, picture).catch(() => {});
      }
    },
    version() {
      return `${session.stateSerial}|${session.campaignSerial}|${Math.floor(context.now() / 60_000)}|${pilot.version}|${pilotKey}|${surface.json}|${looks}`;
    },
    views() {
      // What goes to the panels a few times a second: the newest journal lines only, and no copy of
      // the screen's text (the panels do not draw either in full).
      const v = session.view();
      return {
        ...v,
        state: v.state && { ...v.state, screenText: null },
        campaign: { ...v.campaign, journal: v.campaign.journal.slice(-JOURNAL_SENT) },
        pilot: pilot.view(seen),
        surfaceMap: surface.view,
        gameStyle,
      };
    },
    pad(ram, held) {
      return ram.length === 0x10000 ? pilot.pad(ram, held) : 0;
    },
    fast() {
      return pilot.fast();
    },
    act(action) {
      if (isPilotAction(action)) return pilot.ask(action);
      const a = action as Partial<SessionAction> | null;
      if (a && (a.on === "leads" || a.on === "plan" || a.on === "objectives" || a.on === "split")) session.act(a as SessionAction);
    },
    close() {
      void shelf.flush();
    },
  };
}
