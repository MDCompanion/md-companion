// What our own runtime reports to a companion, frame by frame: which playthrough is being
// played (its tag), that time jumped (a saved state was loaded, the player rewound), and
// whatever a game module's own watchers noticed in between. No side effects.
//
// A playthrough tag is a short random name given to a game when it starts from the title
// screen. Saved states carry it, so that a companion's log of what the player has seen follows
// the playthrough through saves, loads and rewinds instead of mixing two games together.
//
// Nothing here knows a game. A game module says when no game is in progress (`atTitle`) and
// adds its own events with `push` (for example from a watch on the game's text routine).

import type { Genesis } from "../../machine/src/genesis.ts";

export interface FeedEvent {
  frame: number;
  kind: string;
  fields: Record<string, string>;
  data: Uint8Array;
}

const MAX_QUEUE = 400;

/** How long after a game starts we wait to learn whether it was loaded from a save slot (1.5 seconds). */
const SETTLE_FRAMES = 90;

export class CompanionFeed {
  /** The playthrough tag in force ("" before any game). Saved states should carry it. */
  tag = "";

  private readonly machine: Genesis;
  private readonly newTag: () => string;
  private readonly atTitle: (machine: Genesis) => boolean;
  private queue: FeedEvent[] = [];
  private wasAtTitle: boolean | null = null;
  private tagSent: string | null = null;
  private startTag = "";
  private settle = 0;
  /** A state was loaded or the player rewound: a "jump" event is due (see `loaded`). */
  private jumped = false;

  /**
   * `newTag` makes a fresh playthrough tag (it needs randomness, which this file does not have).
   * `atTitle` is the game module's rule for "no game in progress"; without one a game is taken
   * to be in progress from power-on.
   */
  constructor(machine: Genesis, newTag: () => string, atTitle: (machine: Genesis) => boolean = () => false) {
    this.machine = machine;
    this.newTag = newTag;
    this.atTitle = atTitle;
  }

  /** Adds an event noticed while the game ran (by a game module's watcher). Sent after the frame. */
  push(kind: string, fields: Record<string, string>, data: ArrayLike<number> = []): void {
    if (this.queue.length < MAX_QUEUE) this.queue.push({ frame: this.machine.frame, kind, fields, data: Uint8Array.from(data) });
  }

  /**
   * True for a moment after a game starts from the title screen, while it is not yet known
   * whether it is a new game or one loaded from the cartridge's save memory. Nothing should be
   * sent to the companion meanwhile (not the work RAM either), so that no log is opened under a
   * wrong name. `afterFrame` returns nothing while it lasts and keeps the events for afterwards.
   */
  get settling(): boolean {
    return this.settle > 0;
  }

  /**
   * True when events pushed now, during a frame (before this frame's `afterFrame`), will be held
   * rather than sent with this frame's report: `settling` as it will be once this frame is counted.
   * For a game module's watcher that reports a state (a screen's text) rather than a happening,
   * and so leaves it out while held.
   */
  get holding(): boolean {
    if (this.atTitle(this.machine)) return false;
    if (this.wasAtTitle === true) return !this.startTag;
    if (this.settle > 0) return !this.tag && this.settle > 1;
    return false;
  }

  /**
   * The game has just read one of its own save slots, and that slot belongs to this playthrough.
   * At the title screen the game that starts next is that playthrough; in a game it is so at once.
   */
  adopt(tag: string): void {
    if (this.wasAtTitle === true) {
      this.startTag = tag;
      return;
    }
    this.tag = tag;
    this.settle = 0;
    this.tagSent = null;
  }

  /**
   * A saved state was put into the machine, or the player rewound: it brings its own playthrough
   * tag ("" if it has none). Events not yet sent are dropped: they belong to the time that was
   * just left (while rewinding, the frames shown run the game's routines again), and were they
   * sent now they would be logged under the playthrough just restored. The companion is then
   * told outright that time jumped (a "jump" event, before anything else), because it cannot
   * tell a small jump back from something the player did.
   */
  loaded(tag: string): void {
    this.tag = tag;
    this.wasAtTitle = null; // not "a game starting from the title screen"
    this.startTag = "";
    this.settle = 0;
    this.queue = [];
    this.jumped = true;
    this.resend();
  }

  /**
   * Call once after every frame. Returns the events to send now, in order: the jump, the
   * playthrough tag (kind "campaign", field `id`; empty at the title), then the queued events.
   */
  afterFrame(): FeedEvent[] {
    const m = this.machine;
    const out: FeedEvent[] = [];
    // Playthrough tag. A game that starts from the title screen is either one loaded from the
    // cartridge's save memory (the caller says so with `adopt`, possibly a moment after the
    // start) or a new one, which gets a new tag once that moment has passed. A game found in
    // progress with no tag gets a new one at once.
    const title = this.atTitle(m);
    if (title) {
      this.settle = 0;
    } else if (this.wasAtTitle === true) {
      this.tag = this.startTag;
      this.startTag = "";
      this.settle = this.tag ? 0 : SETTLE_FRAMES;
    } else if (this.settle > 0) {
      if (this.tag) this.settle = 0;
      else if (--this.settle === 0) this.tag = this.newTag();
    } else if (!this.tag) {
      this.tag = this.newTag();
    }
    this.wasAtTitle = title;
    if (this.settle > 0) return out;
    if (this.jumped) {
      out.push({ frame: m.frame, kind: "jump", fields: {}, data: new Uint8Array(0) });
      this.jumped = false;
    }
    const reported = title ? "" : this.tag;
    if (reported !== this.tagSent) {
      out.push({ frame: m.frame, kind: "campaign", fields: { id: reported }, data: new Uint8Array(0) });
      this.tagSent = reported;
    }
    if (this.queue.length) {
      out.push(...this.queue);
      this.queue = [];
    }
    return out;
  }

  /** After the listener was away, or the machine was replaced: say again which playthrough this is. */
  resend(): void {
    this.tagSent = null;
  }
}
