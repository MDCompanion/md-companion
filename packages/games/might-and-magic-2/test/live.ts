// The game with its companion as the app runs them, for tests by buttons: the player's own pacer,
// watch, feed, link and Rewind, and the page host with its 60 milliseconds, on a clock of display
// ticks. No page and no window. Not a test file itself. Never writes the game's memory.

import { readFileSync } from "node:fs";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { companionLink } from "../../../player/companionlink.ts";
import type { CompanionLinkParts } from "../../../player/companionlink.ts";
import { REWIND_EVERY, RewindHistory } from "../../../player/rewind.ts";
import { rewindControl } from "../../../player/rewindcontrol.ts";
import type { RewindParts } from "../../../player/rewindcontrol.ts";
import { FramePacer } from "../../../player/speed.ts";
import { PageHost, setupObserver } from "../../../standalone/pagehost.ts";
import type { PageContext } from "../../../companion-kit/src/pagepanels.ts";
import { findGames } from "../../library.ts";
import { layoutChecked } from "../layout.ts";
import { game } from "../module.ts";
import { areaOf, partyView, routeTo } from "../panels.ts";
import type { Side } from "../panels.ts";
import { openCompanion } from "../views.ts";
import type { PageViews } from "../views.ts";
import { planPresses } from "../walk.ts";

export const found = findGames().find((f) => f.known.game.id === game.id);
export type Files = Record<string, Uint8Array>;
/** A saved state as the player keeps it, and the squares really walked up to it. */
export interface Saved {
  machine: MachineState;
  tag: string;
  trod: Set<string>;
}
const TICK = 1000 / 60;

export class Live {
  readonly rom = new Uint8Array(readFileSync(found!.path));
  machine!: Genesis;
  /** What the companion keeps. */
  files: Files;
  /** Stops every write to a file from here on, as when the app is stopped before it. */
  refuse: (name: string) => boolean = () => false;
  readonly wrote: string[] = [];
  /** The squares the party has really stood on, on the way it is on now, from the machine at every frame. */
  trod = new Set<string>();
  /** The watch and the page's work: milliseconds. */
  readonly cost = { watch: 0, page: 0, frames: 0 };
  private feed!: CompanionFeed;
  private watch: ReturnType<NonNullable<typeof game.watch>> | null = null;
  private host!: PageHost;
  private views!: PageViews;
  private clock = 1000;
  private tags = 0;
  private readonly name: string;
  private readonly watched: boolean;
  private readonly named: boolean;
  private readonly history = new RewindHistory(900);
  private readonly was = new Map<number, Set<string>>();
  private readonly pacer = new FramePacer();
  private readonly link;
  private readonly rewinding;

  private constructor(name: string, files: Files, watched: boolean, named: boolean) {
    this.name = name;
    this.files = files;
    this.watched = watched;
    this.named = named;
    const live = this;
    const state = {
      get machine() {
        return live.machine;
      },
      get feed() {
        return live.feed;
      },
      rewinding: false,
      superseded: false,
    };
    this.link = companionLink({
      state,
      log() {},
      send: async (_url: string, init: RequestInit) => {
        const { frame, ram, events } = decodeState(init.body as Uint8Array) as unknown as Parameters<typeof live.offer>[0];
        live.offer({ frame, ram, events });
        return { ok: true, status: 200, json: async () => ({ commands: [] }) } as Response;
      },
    } as unknown as CompanionLinkParts);
    this.rewinding = rewindControl({
      state,
      history: this.history,
      audio: { clear() {} },
      audioL: new Float32Array(4000),
      audioR: new Float32Array(4000),
      frameMs: () => TICK,
      syncWorldZoom: () => false,
      layoutChanged() {},
      jumpingFrom() {},
      afterJump: (tag: string) => this.jumped(tag),
      releaseInput() {},
      showBadge() {},
      say() {},
      log() {},
    } as unknown as RewindParts);
  }

  /** The app opened on this game: at power-on, or going on from a state. Without `watched`, as before there was a watch; without `named`, runs give states no name. */
  static async open(
    name: string,
    files: Files = {},
    options: { from?: Saved; battery?: Uint8Array; watched?: boolean; named?: boolean } = {},
  ): Promise<Live> {
    const live = new Live(name, files, options.watched ?? true, options.named ?? true);
    await live.page();
    live.power(options.battery, options.from);
    return live;
  }

  private offer(d: { frame: number; ram: Uint8Array | null; events: Parameters<PageHost["offer"]>[2] }): void {
    const t = performance.now();
    this.host.offer(d.frame, d.ram, d.events);
    this.cost.page += performance.now() - t;
  }

  /** The companion opened from its files, as when the app starts. */
  async page(): Promise<void> {
    const { files } = this;
    const store = {
      keys: async () => Object.keys(files),
      get: async (k: string) => files[k] ?? null,
      set: async (k: string, bytes: Uint8Array) => {
        if (this.refuse(k)) return;
        files[k] = bytes;
        this.wrote.push(k);
      },
      unreadable() {},
    };
    const panels = { open: (setup: Parameters<typeof openCompanion>[0]) => openCompanion(setup, () => this.clock) };
    const observer = await setupObserver(panels as never, { store, rom: this.rom } as unknown as PageContext);
    const { views } = observer;
    observer.views = () => {
      this.views = views() as PageViews;
      return this.views;
    };
    this.host = new PageHost({ id: game.id, title: "" }, {} as never, () => {}, { observer, now: () => this.clock });
    this.host.act({ kind: "set", settings: { layout: true, automap: "off" } });
  }

  private power(battery?: Uint8Array, from?: Saved): void {
    this.machine = new Genesis(this.rom, {
      render: false,
      sound: false,
      cartridge: readCartridge(this.rom, game.cartridge),
      ...(battery ? { battery: battery.slice() } : {}),
    });
    if (from) this.machine.restore(structuredClone(from.machine));
    this.feed = new CompanionFeed(this.machine, () => `${this.name}-${++this.tags}`);
    const { feed } = this;
    const plain = { push: feed.push.bind(feed) };
    this.watch = this.watched ? game.watch!(this.machine, this.named ? feed : plain) : null;
    if (from) this.feed.tag = from.tag;
    this.trod = new Set(from?.trod);
    this.history.clear();
    this.was.clear();
    this.pacer.reset();
  }

  /** The app closed and opened again on the same files and save memory. */
  async again(name: string, from?: Saved): Promise<Live> {
    await this.settle();
    return Live.open(name, this.files, { from, battery: this.machine.battery!, watched: this.watched, named: this.named });
  }

  private jumped(tag: string): void {
    this.watch?.reset();
    this.feed.loaded(tag);
    this.pacer.reset();
  }

  get at(): { x: number; y: number; facing: Side } {
    const { ram } = this.machine;
    return { x: ram[0xf3a4], y: ram[0xf3a6], facing: String.fromCharCode(ram[0xf3b4]) as Side };
  }
  get area(): number {
    return areaOf(this.machine.ram);
  }
  get box(): boolean {
    return (this.machine.ram[0x3d04] & 0x80) !== 0;
  }

  /** One frame, in the player's order (frameloop.ts). */
  private frame(button: string): void {
    const m = this.machine;
    m.setButtons(0, button ? buttonMask(button) : 0);
    m.runFrame();
    this.cost.frames++;
    const t = performance.now();
    this.watch?.afterFrame();
    this.cost.watch += performance.now() - t;
    const events = this.feed.afterFrame();
    if (events.length) this.link.queue(events);
    if (m.frame % 4 === 0 && !this.link.busy()) void this.link.push(m.frame, m.ram.slice());
    if (m.frame % REWIND_EVERY === 0) this.history.push(m.snapshot(), m.frame, this.feed.tag);
    if (layoutChecked(m.ram, this.rom) && partyView(m.ram).length < 8) {
      const square = `${this.area}:${this.at.x},${this.at.y}`;
      if (!this.trod.has(square)) this.trod = new Set([...this.trod, square]);
    }
    this.was.set(m.frame, this.trod);
    this.was.delete(m.frame - 4000);
  }

  /** Lets what is on its way to the companion and to the files arrive. */
  async settle(): Promise<void> {
    for (let i = 0; i < 3; i++) await new Promise((done) => setImmediate(done));
  }

  async run(frames: number, button = "", speed = 1): Promise<void> {
    const to = this.machine.frame + frames;
    while (this.machine.frame < to) {
      this.clock += TICK;
      const due = Math.min(this.pacer.due(TICK, speed, TICK), to - this.machine.frame);
      for (let i = 0; i < due; i++) this.frame(button);
      await new Promise((done) => setImmediate(done));
    }
  }

  async press(button: string, after = 40, speed = 1): Promise<void> {
    await this.run(4, button, speed);
    await this.run(after, "", speed);
  }

  /** From power-on: a new game with the first members of the inn, on the street before it. */
  async newGame(members = 2): Promise<void> {
    await this.run(900);
    await this.press("Start", 200);
    for (let i = 0; i < 3; i++) await this.press("Down");
    await this.press("C", 200);
    await this.press("C", 400);
    for (let i = 0; i < 3; i++) await this.press("Up");
    await this.press("C", 200);
    await this.choose(members);
  }

  /** From power-on: the inn's save. */
  async loadGame(members = 2): Promise<void> {
    await this.run(900);
    await this.press("Start", 200);
    await this.press("C", 200);
    await this.press("C", 200);
    await this.choose(members);
  }

  private async choose(members: number): Promise<void> {
    await this.press("C", 120);
    for (let i = 0; i < members; i++) {
      if (i) await this.press("Down");
      await this.press("C", 60);
    }
    await this.press("B", 120);
    this.trod = new Set();
    await this.leave();
  }

  /** Out of the inn's list. */
  async leave(): Promise<void> {
    for (let i = 0; i < 4; i++) await this.press("Down");
    await this.press("C", 300);
  }

  /** Answers "no" to whoever asks. */
  async no(): Promise<void> {
    for (let i = 0; i < 4 && this.box; i++) {
      await this.press("Right", 60);
      await this.press("C", 200);
    }
  }

  async walkTo(x: number, y: number, speed = 1): Promise<void> {
    for (let i = 0; i < 12 && (this.at.x !== x || this.at.y !== y); i++) {
      const walls = Array.from(this.machine.ram.subarray(0xf422, 0xf522));
      const way = routeTo(walls, this.at, { x, y }, false, new Set());
      for (const step of (way && planPresses(this.at, way)) ?? []) {
        await this.press(step.press, 34, speed);
        if (this.at.x !== step.expect.x || this.at.y !== step.expect.y) break;
      }
      if (this.at.x !== x || this.at.y !== y) {
        await this.run(60);
        await this.no();
      }
    }
    if (this.at.x !== x || this.at.y !== y) throw new Error(`no way to ${x},${y}`);
  }

  async face(side: Side): Promise<void> {
    for (let i = 0; i < 4 && this.at.facing !== side; i++) await this.press("Left", 34);
  }

  save(): Saved {
    return { machine: structuredClone(this.machine.snapshot()) as MachineState, tag: this.feed.tag, trod: this.trod };
  }
  load(s: Saved): void {
    this.machine.restore(structuredClone(s.machine));
    this.trod = s.trod;
    this.history.clear();
    this.jumped(s.tag);
  }

  /** The player's Rewind, held until play is about this many frames back. Returns the frame it went back to. */
  rewind(frames: number): number {
    const from = this.machine.frame;
    this.rewinding.startRewind();
    for (let i = 0; i < 4000 && (this.history.frame ?? from) > from - frames && this.history.size > 1; i++) {
      this.clock += TICK;
      this.rewinding.rewindStep(this.machine, TICK);
    }
    this.rewinding.finishRewind();
    this.trod = this.was.get(this.history.frame!) ?? this.trod;
    return this.history.frame!;
  }

  /** The squares the map shows bright, in the area the party is in. */
  bright(): string[] {
    return [...this.views.layout.visited].flatMap((c, i) => (c === "1" ? [`${i % 16},${i >> 4}`] : [])).sort();
  }
  /** The ones really walked there. */
  own(): string[] {
    return [...this.trod].flatMap((s) => (s.startsWith(`${this.area}:`) ? [s.slice(s.indexOf(":") + 1)] : [])).sort();
  }
  get note(): string {
    return this.views.layout.record;
  }
}
