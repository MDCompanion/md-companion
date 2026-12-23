// The page host: a game's companion panels fed inside the page, with no server.
// Plain logic, no browser: tested in Node (test/pagehost.test.ts).
//
// On the PC the player sends work RAM and its events to the Node host every few frames
// (/native/push); here the page's stand-in for the server hands the same deliveries to this host
// instead (routes.ts). Every delivery goes to the game's companion (PageObserver.take); no more
// than once per `everyMs` (each delivery, not every frame) the host asks it for its views and
// posts them on the panel channel when they change. `beat()` posts the latest again, so a panel
// page opened later, or one that missed a message, catches up and knows the game page is still
// there. A game whose panels need only work RAM (PagePanels.views) gets an observer made here
// that looks at the latest snapshot when the views are asked for; one with PagePanels.open (the
// ROM, a few JSON records kept by name, actions from its panels) gets one made by setupObserver,
// its records in the same companion storage. An action from a panel (`act`) is answered at once
// with new views when the companion's views changed, so a panel shows the result even while the
// game page is not delivering (its tab behind another).

import type { HookEvent } from "../companion-kit/src/memory/source.ts";
import type { HeldInput, PageContext, PageObserver, PagePanels, PanelSetup, PanelStore } from "../companion-kit/src/pagepanels.ts";
import type { PanelMessage, ViewsMessage } from "./panelchannel.ts";

/**
 * The least time between two looks: every delivery (the player sends one each 4th frame, 15 a
 * second), so a map follows the party smoothly; at 250 ms (4 a second) the party's marker visibly
 * jumps.
 */
export const PAGE_HOST_EVERY_MS = 60;

export interface PageHostOptions {
  everyMs?: number;
  /** The clock, in milliseconds; replaceable in tests. */
  now?: () => number;
  /** The game's companion, already opened (PagePanels.observe); otherwise made from PagePanels.views. */
  observer?: PageObserver<unknown>;
}

/** An observer for a game whose panels need only work RAM: the latest snapshot, looked at when asked. */
export function ramObserver(panels: PagePanels): PageObserver<unknown> {
  if (!panels.views) throw new Error("these panels need PagePanels.observe");
  const { take, views } = latestLook(panels.views());
  return { take, views };
}

/** The latest snapshot, looked at with `observe` only when asked and only when it changed; `again` looks next time anyway. */
function latestLook(observe: (ram: Uint8Array, frame: number) => unknown) {
  let ram: Uint8Array | null = null;
  let at = 0;
  let views: unknown = null;
  let looked: Uint8Array | null = null;
  return {
    take(frame: number, snapshot: Uint8Array | null) {
      if (snapshot) {
        ram = snapshot;
        at = frame;
      }
    },
    views() {
      if (ram && ram !== looked) {
        looked = ram;
        views = observe(ram, at);
      }
      return views;
    },
    again() {
      looked = null;
    },
  };
}

/**
 * The setup for a PagePanels.open companion from the game's companion storage: every record kept
 * there by name that reads as JSON (another is left out, and left alone), and `keep`, which
 * writes one back. A failed write never stops the panels.
 */
export async function panelSetup(store: PanelStore, rom: Uint8Array | null): Promise<PanelSetup> {
  const kept: Record<string, unknown> = {};
  const unreadable = new Set<string>();
  for (const name of await store.keys("")) {
    if (!KEPT_NAME.test(name)) continue;
    try {
      const bytes = await store.get(name);
      if (!bytes) throw new Error("Missing companion record");
      kept[name] = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      unreadable.add(name);
      if (unreadable.size === 1) store.unreadable?.();
    }
  }
  return {
    rom: rom && rom.length ? rom : null,
    kept,
    keep(name, value) {
      if (!KEPT_NAME.test(name) || unreadable.has(name)) return;
      let bytes: Uint8Array;
      try {
        bytes = new TextEncoder().encode(JSON.stringify(value));
      } catch {
        return;
      }
      void store.set(name, bytes).catch(() => {});
    },
  };
}
const KEPT_NAME = /^[a-z0-9-]{1,40}\.json$/;

/** A PageObserver for a game with PagePanels.open: the latest snapshot, looked at when asked, and again after an action. */
export async function setupObserver(panels: PagePanels, context: PageContext): Promise<PageObserver<unknown>> {
  if (!panels.open) throw new Error("these panels have no PagePanels.open");
  const logic = panels.open(await panelSetup(context.store, context.rom));
  const { take, views, again } = latestLook((ram, frame) => logic.observe(ram, frame));
  return {
    take(frame, ram, events) {
      take(frame, ram);
      if (!logic.event || !events.length) return;
      for (const ev of events) logic.event(ev);
      again();
    },
    views,
    act(action) {
      logic.act?.(action);
      again();
    },
    // Only a companion that presses buttons has one (PanelLogic.pad); the page gives it to the player.
    ...(logic.pad ? { pad: (live: Uint8Array, held: HeldInput) => logic.pad!(live, held) } : {}),
  };
}

export class PageHost {
  private readonly game: { id: string; title: string };
  private readonly post: (message: PanelMessage) => void;
  readonly observer: PageObserver<unknown>;
  private readonly everyMs: number;
  private readonly now: () => number;
  private lastAt = -Infinity;
  private lastKey = "";
  private latestMessage: ViewsMessage | null = null;
  private readonly listeners: ((message: ViewsMessage) => void)[] = [];
  /** What it cost: deliveries offered, looks taken, and the milliseconds spent (companion code and posting). */
  readonly cost = { offered: 0, observed: 0, ms: 0 };

  constructor(
    game: { id: string; title: string },
    panels: PagePanels,
    post: (message: PanelMessage) => void,
    options: PageHostOptions = {},
  ) {
    this.game = game;
    this.post = post;
    this.observer = options.observer ?? ramObserver(panels);
    this.everyMs = options.everyMs ?? PAGE_HOST_EVERY_MS;
    this.now = options.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  }

  /** A host for any game with page panels: opens its companion first when it has `observe`. */
  static async open(
    game: { id: string; title: string },
    panels: PagePanels,
    post: (message: PanelMessage) => void,
    context: PageContext,
    options: PageHostOptions = {},
  ): Promise<PageHost> {
    const observer =
      options.observer ?? (panels.observe ? await panels.observe(context) : panels.open ? await setupObserver(panels, context) : undefined);
    return new PageHost(game, panels, post, { ...options, observer });
  }

  /**
   * A delivery from the game: work RAM (null for events only) and the events since the last.
   * The companion takes every one; the views are looked at only when `everyMs` has passed since
   * the last look. Returns true when they were.
   */
  offer(frame: number, ram: Uint8Array | null, events: HookEvent[] = []): boolean {
    this.cost.offered++;
    const started = this.now();
    this.observer.take(frame, ram, events);
    if (!ram || (started - this.lastAt < this.everyMs && !events.some((event) => event.kind === "panel_refresh"))) {
      this.cost.ms += this.now() - started;
      return false;
    }
    this.lastAt = started;
    this.look(frame);
    this.cost.observed++;
    this.cost.ms += this.now() - started;
    return true;
  }

  /** Asks the companion for its views and posts them when they changed. */
  private look(frame: number): void {
    const version = this.observer.version?.();
    if (version === undefined || version !== this.lastKey || !this.latestMessage) {
      const views = this.observer.views();
      const key = version ?? JSON.stringify(views);
      const changed = key !== this.lastKey;
      this.lastKey = key;
      this.latestMessage = { kind: "views", game: this.game.id, title: this.game.title, frame, views };
      if (changed) this.send(this.latestMessage);
    } else this.latestMessage = { ...this.latestMessage, frame };
  }

  /** The views last made, as posted. */
  latest(): ViewsMessage | null {
    return this.latestMessage;
  }

  /** Calls `fn` with every views message this host posts (the panels on the game page itself). */
  listen(fn: (message: ViewsMessage) => void): void {
    this.listeners.push(fn);
  }

  /**
   * A message from the channel: a panel page that says hello gets the latest views; an action a
   * panel asked for goes to the companion.
   */
  receive(message: PanelMessage): void {
    if (message.kind === "hello") this.beat();
    if (message.kind === "act" && message.game === this.game.id) this.act(message.action);
  }

  /**
   * An action from a panel on this page or another (PageObserver.act). The views are looked at
   * again at once (once there have been any), and the next delivery looks again too, for a
   * companion that finishes the action later.
   */
  act(action: unknown): void {
    if (!this.observer.act) return;
    this.observer.act(action);
    this.lastAt = -Infinity;
    if (this.latestMessage) this.look(this.latestMessage.frame);
  }

  /** Posts the latest views again (once a second, and on hello). */
  beat(): void {
    if (this.latestMessage) this.post(this.latestMessage);
  }

  /** The game page is closing. */
  bye(): void {
    this.observer.close?.();
    this.post({ kind: "bye", game: this.game.id });
  }

  private send(message: ViewsMessage): void {
    this.post(message);
    for (const fn of this.listeners) fn(message);
  }
}
