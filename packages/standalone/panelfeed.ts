// The panel page and its feed: a game page's messages (from the panel channel, or the over layer's
// own page) drawn on a PanelSurface (panelpage.ts), with the panels every game gets and commands sent back.

import type { PagePanel, PagePanels, PanelSize } from "../companion-kit/src/pagepanels.ts";
import { openPanelChannel } from "./panelchannel.ts";
import type { Command, GameMessage, PanelMessage, SlotInfo, ViewsMessage } from "./panelchannel.ts";
import { kitPanels } from "./kitpanels.ts";
import { panelTabPreferences } from "./paneltabprefs.ts";
import { SessionFollower } from "./remote.ts";
import {
  EDGE_CHECK_COLOURS,
  NOBODY_SENDING,
  PanelSurface,
  QUIET_MS,
  addKitStyle,
  backToGameTarget,
  edgeCheckLine,
  offersTweaks,
  surfaceSize,
} from "./panelpage.ts";
import type { SurfaceOptions } from "./panelpage.ts";

export interface PanelPageOptions extends Pick<SurfaceOptions, "storeFor"> {
  /** A state slot's small picture (PNG bytes) from the storage the game page keeps its saves in. */
  picture?: (gameId: string, slot: number) => Promise<Uint8Array | null>;
  /** True for a game with Tweaks (its module's house rules): its panels then include the Tweaks. */
  hasTweaks?: (gameId: string) => boolean;
}

export interface PanelFeedOptions extends PanelPageOptions, Pick<SurfaceOptions, "show" | "trailing" | "remember" | "nav" | "onBack"> {
  /** More panels after the kit's, made afresh for each set of tabs (the over layer's own). */
  extraPanels?: () => PagePanel<unknown>[];
  /** The followed game page's title when it changes, null when none is followed. */
  onTitle?: (title: string | null) => void;
}

/**
 * The surface fed by a game page's messages (`views`, `game`, `result`, `bye`), with the panels
 * every game gets added to the game's own, and its commands and actions sent back through `post`.
 * It follows one game page at a time, by session. The panel page feeds it from the channel; the
 * over layer on the game page (overlayer.ts) from that page's own messages, so both draw alike.
 */
export class PanelFeed {
  readonly surface: PanelSurface;
  private readonly post: (message: PanelMessage) => void;
  private readonly options: PanelFeedOptions;
  private readonly follower = new SessionFollower(QUIET_MS);
  /** The followed game page's latest state and views. */
  private game: GameMessage | null = null;
  private views: ViewsMessage | null = null;
  /** True while the surface shows only the panels every game gets, before (or without) the game's own views. */
  private synthetic = false;
  private said: { text: string; ok: boolean; at: number } | null = null;
  /** The ids of the commands this feed sent, so only their results are shown here. */
  private readonly mine = new Set<number>();
  private heardAt = -Infinity;
  private readonly merged = new Map<string, PagePanels>();

  constructor(
    host: HTMLElement,
    lookup: (gameId: string) => PagePanels | undefined,
    size: PanelSize,
    options: PanelFeedOptions,
    post: (message: PanelMessage) => void,
  ) {
    this.post = post;
    this.options = options;
    const link = {
      state: () => this.game,
      send: (command: Command) => {
        if (!this.game) return;
        const id = Math.floor(Math.random() * 1e9);
        this.mine.add(id);
        this.post({ kind: "command", session: this.game.session, id, command });
      },
      said: () => this.said,
      picture: async (gameId: string, slot: SlotInfo) => {
        const bytes = await options.picture?.(gameId, slot.slot).catch(() => null);
        return bytes ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" })) : null;
      },
      redraw: () => this.surface.redraw(),
    };
    // A game's own panels (when its page posts views for them) and then the panels every game gets.
    const panelsFor = (gameId: string): PagePanels | undefined => {
      const game = lookup(gameId);
      const own = this.views && this.views.game === gameId ? game : undefined;
      const tweaks = this.tweaksFor(gameId);
      const key = `${gameId}:${own ? "own" : "kit"}:${tweaks ? "tweaks" : ""}`;
      let m = this.merged.get(key);
      if (!m) {
        // Dressed (with the game's style) before its first views too, so a kept look shows from the start.
        const kit = kitPanels(link, tweaks).map((p) => game?.dress?.(p) ?? p);
        const extra: PagePanel<unknown>[] = [...kit, ...(options.extraPanels?.() ?? [])].map((p) => ({ ...p, menuOnly: true as const }));
        m = own
          ? { ...own, panels: [...own.panels, ...extra] }
          : { panels: extra, ...(game?.dress && game.style ? { style: game.style } : {}) };
        this.merged.set(key, m);
      }
      return m;
    };
    this.surface = new PanelSurface(host, panelsFor, size, {
      extraTab: (id) => panelTabPreferences.has(id),
      show: options.show,
      storeFor: options.storeFor,
      trailing: options.trailing,
      remember: options.remember,
      // The panel page and the over layer: the compact row unless asked otherwise.
      nav: options.nav ?? "row",
      onBack: options.onBack,
      act: (gameId, action) =>
        this.post({ kind: "act", game: gameId, action, ...(this.follower.session ? { session: this.follower.session } : {}) }),
    });
    this.surface.idle(NOBODY_SENDING);
    panelTabPreferences.onChange(() => this.surface.redraw());
  }

  /** Whether the game's panels include the Tweaks (offersTweaks). */
  private tweaksFor(gameId: string): boolean {
    return offersTweaks(this.options.hasTweaks?.(gameId) ?? false, this.game, gameId);
  }

  /** Whether a game page's message is the followed one's; a newly followed page starts afresh. */
  private followed(session: string | undefined): boolean {
    const before = this.follower.session;
    if (!this.follower.take(session)) return false;
    if (session !== undefined && before !== session) {
      this.game = null;
      this.views = null;
      this.synthetic = false;
      this.said = null;
      this.surface.reset(true);
    }
    this.heardAt = performance.now();
    return true;
  }

  /** A message from a game page. */
  receive(message: PanelMessage): void {
    const shown = this.surface;
    if (message.kind === "views") {
      if (!this.followed(message.session)) return;
      this.views = message;
      this.options.onTitle?.(message.title);
      // The game's own panels join the shelf once its first views arrive.
      if (this.synthetic) shown.reset(true);
      this.synthetic = false;
      shown.update(message);
    } else if (message.kind === "game") {
      if (!this.followed(message.session)) return;
      const hadTweaks = this.tweaksFor(message.game);
      this.game = message;
      this.options.onTitle?.(message.title);
      // The first state to list Tweaks the module did not name (a picture aid): make the tabs again with the Tweaks.
      if (hadTweaks !== this.tweaksFor(message.game)) {
        shown.reset();
        if (this.views && this.views.game === message.game) {
          shown.update(this.views);
          return;
        }
      }
      // A game with no panels of its own (or a copy played plainly, or before its first views) still has the shelf and the Tweaks.
      if (!this.views || this.views.game !== message.game) {
        this.synthetic = true;
        shown.update({ kind: "views", game: message.game, title: message.title, frame: 0, views: null, session: message.session });
      } else if (!shown.idling) shown.redraw();
    } else if (message.kind === "step") {
      if (message.session === this.follower.session) shown.step(message.delta);
    } else if (message.kind === "result") {
      if (message.session !== this.follower.session || !this.mine.delete(message.id)) return;
      this.said = { text: message.text, ok: message.ok, at: Date.now() };
      shown.redraw();
    } else if (message.kind === "bye") {
      if (!this.follower.drop(message.session)) return;
      this.heardAt = -Infinity;
      this.game = null;
      this.views = null;
      this.synthetic = false;
      shown.reset(true);
      this.options.onTitle?.(null);
      shown.idle(NOBODY_SENDING);
    }
  }

  /** Says so when the followed game page has been quiet for QUIET_MS (call once a second). */
  checkQuiet(): void {
    if (this.surface.idling || performance.now() - this.heardAt <= QUIET_MS) return;
    this.options.onTitle?.(null);
    this.surface.idle(NOBODY_SENDING);
  }
}

/**
 * Says hello once more to each game page first heard after the panel page opened (on the handheld
 * the chooser comes first, so the game page never heard the first hello), so it knows the panels show here.
 */
export function greeter(post: (message: PanelMessage) => void): (message: PanelMessage) => void {
  const greeted = new Set<string | undefined>();
  return (m) => {
    if (m.kind !== "game" || greeted.has(m.session)) return;
    greeted.add(m.session);
    post({ kind: "hello" });
  };
}

/** The panel page: no game; draws what the game page in another window sends on the channel. */
export function mountPanelPage(
  host: HTMLElement,
  lookup: (gameId: string) => PagePanels | undefined,
  options: PanelPageOptions = {},
): void {
  document.title = "Companion panels";
  addKitStyle();
  const query = new URLSearchParams(location.search);
  const sizeNow = () => surfaceSize(query, { width: innerWidth, height: innerHeight }, devicePixelRatio || 1);
  const goBack = () => {
    const app = (window as unknown as Record<string, { backToGame?: unknown } | undefined>).megadriveApp;
    const hasBridge = !!app && typeof app.backToGame === "function";
    let hasOpener = false;
    try {
      hasOpener = !!window.opener && !window.opener.closed;
    } catch {
      hasOpener = false;
    }
    let sameOriginReferrer = false;
    try {
      sameOriginReferrer = !!document.referrer && new URL(document.referrer).origin === location.origin;
    } catch {
      sameOriginReferrer = false;
    }
    let lastGame: string | null = null;
    try {
      lastGame = localStorage.getItem("psc.lastGame");
    } catch {
      lastGame = null;
    }
    const target = backToGameTarget({ hasOpener, hasBridge, historyLength: history.length, sameOriginReferrer, lastGame });
    if (target.kind === "close") {
      try {
        window.opener?.focus?.();
      } catch {
        // opener may refuse focus
      }
      window.close();
    } else if (target.kind === "bridge") {
      (app as { backToGame(): void }).backToGame();
    } else if (target.kind === "history") {
      history.back();
    } else {
      location.href = target.url ?? "/";
    }
  };
  let trailing: HTMLElement | undefined;
  // A standalone panel-only page (not a fixed-size second screen) keeps a visible Back button on the nav row too.
  if (!query.has("size")) {
    const back = document.createElement("button");
    back.type = "button";
    back.className = "pp-back-nav";
    back.dataset.id = "back-to-game";
    back.textContent = "Back";
    back.setAttribute("aria-label", "Back to the game");
    back.title = "Back to the game";
    back.addEventListener("click", () => {
      if (!feed.surface.back()) goBack();
    });
    trailing = back;
  }
  let channel: ReturnType<typeof openPanelChannel> = null;
  const feed = new PanelFeed(
    host,
    lookup,
    sizeNow(),
    {
      ...options,
      show: query.get("show"),
      trailing,
      onBack: goBack,
      onTitle: (title) => (document.title = title ? `${title}: panels` : "Companion panels"),
    },
    (m) => channel?.post(m),
  );
  addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.key !== "Escape" && e.key !== "Backspace") return;
    e.preventDefault();
    if (feed.surface.back()) return;
    goBack();
  });
  const greet = greeter((m) => channel?.post(m));
  channel = openPanelChannel((message) => {
    feed.receive(message);
    greet(message);
  });
  if (!channel) {
    feed.surface.idle("This browser cannot pass messages between pages, so the panels cannot be shown.");
    return;
  }
  channel.post({ kind: "hello" });
  setInterval(() => feed.checkQuiet(), 1000);
  addEventListener("resize", () => feed.surface.resize(sizeNow()));
  if (query.get("edges") === "1") mountEdgeCheck(query, sizeNow);
}

/**
 * The second screen's edge check (the Android app's Diagnostics row asks for it with `edges=1`):
 * the page behind the panels takes one colour and a line just inside the panels' edge another, so
 * a band of colour at an edge of the screen names the layer that stops short there, and a line of
 * sizes at the top says how large each layer is.
 */
function mountEdgeCheck(query: URLSearchParams, sizeNow: () => PanelSize): void {
  const style = document.createElement("style");
  style.textContent = `
  html, body { background: ${EDGE_CHECK_COLOURS.page} !important; }
  .pp-surface::after { content: ""; position: absolute; inset: 0; z-index: 1999; border: 3px solid ${EDGE_CHECK_COLOURS.panels}; pointer-events: none; }
  .pp-edge-line { position: fixed; left: 50%; top: 5px; transform: translateX(-50%); z-index: 2000; box-sizing: border-box; width: max-content; max-width: 94%; padding: 2px 6px; background: #000; color: #fff; font: 12px/1.3 monospace; text-align: center; pointer-events: none; }`;
  document.head.appendChild(style);
  const line = document.createElement("div");
  line.className = "pp-edge-line";
  document.body.appendChild(line);
  const app = (window as unknown as Record<string, { edgeReport?: () => unknown } | undefined>).megadriveApp;
  const show = () => {
    let said: string | null = null;
    try {
      const report = app?.edgeReport?.();
      said = typeof report === "string" && report ? report : null;
    } catch {
      said = null;
    }
    line.textContent = edgeCheckLine({
      named: query.get("size"),
      viewport: { width: innerWidth, height: innerHeight },
      surface: sizeNow(),
      dpr: devicePixelRatio || 1,
      app: said,
    });
  };
  show();
  setInterval(show, 1000);
}
