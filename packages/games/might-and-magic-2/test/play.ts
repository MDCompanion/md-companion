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
import { game } from "../module.ts";
import { isSector } from "../places.ts";
import { areaOf, onMap, partyView, routeTo } from "../panels.ts";
import type { Side } from "../panels.ts";
import { openCompanion } from "../views.ts";
import type { PageViews, Settings } from "../views.ts";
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

export class Play {
  readonly rom = new Uint8Array(readFileSync(found!.path));
  machine!: Genesis;
  /** What the companion keeps. */
  files: Files;
  /** Stops every write to a file from here on, as when the app is stopped before it. */
  refuse: (name: string) => boolean = () => false;
  readonly wrote: string[] = [];
  /** The squares the party has really stood on, on the way it is on now, from the machine at every frame. */
  trod = new Set<string>();
  /** What the panels show now. */
  views!: PageViews;
  /** Called after each frame. */
  onFrame: () => void = () => {};
  private logic!: ReturnType<typeof openCompanion>;
  private feed!: CompanionFeed;
  private watch: ReturnType<NonNullable<typeof game.watch>> | null = null;
  private host!: PageHost;
  private clock = 1000;
  private tags = 0;
  private readonly name: string;
  private readonly history = new RewindHistory(900);
  private readonly was = new Map<number, Set<string>>();
  private readonly pacer = new FramePacer();
  private readonly link;
  private readonly rewinding;

  private constructor(name: string, files: Files) {
    this.name = name;
    this.files = files;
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

  /** The app opened on this game: at power-on, or going on from a state. */
  static async open(name: string, files: Files = {}, options: { from?: Saved; battery?: Uint8Array } = {}): Promise<Play> {
    const live = new Play(name, files);
    await live.page();
    live.power(options.battery, options.from);
    return live;
  }

  private offer(d: { frame: number; ram: Uint8Array | null; events: Parameters<PageHost["offer"]>[2] }): void {
    this.host.offer(d.frame, d.ram, d.events);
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
    const panels = { open: (setup: Parameters<typeof openCompanion>[0]) => (this.logic = openCompanion(setup, () => this.clock)) };
    const observer = await setupObserver(panels as never, { store, rom: this.rom } as unknown as PageContext);
    const { views } = observer;
    observer.views = () => {
      this.views = views() as PageViews;
      return this.views;
    };
    this.host = new PageHost({ id: game.id, title: "" }, {} as never, () => {}, { observer, now: () => this.clock });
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
    this.watch = game.watch!(this.machine, this.feed);
    if (from) this.feed.tag = from.tag;
    this.trod = new Set(from?.trod);
    this.history.clear();
    this.was.clear();
    this.pacer.reset();
  }

  /** The app closed and opened again on the same files and save memory. */
  async again(name: string, from?: Saved): Promise<Play> {
    await this.settle();
    return Play.open(name, this.files, { from, battery: this.machine.battery! });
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
    const buttons = button ? buttonMask(button) : 0;
    // The player's own buttons go first; Tap to walk presses when nothing is held.
    m.setButtons(0, buttons || this.logic.pad(m.ram, { buttons, any: buttons !== 0 }));
    m.runFrame();
    this.watch?.afterFrame();
    const events = this.feed.afterFrame();
    if (events.length) this.link.queue(events);
    if (m.frame % 4 === 0 && !this.link.busy()) void this.link.push(m.frame, m.ram.slice());
    if (m.frame % REWIND_EVERY === 0) this.history.push(m.snapshot(), m.frame, this.feed.tag);
    if (onMap(m.ram) && this.area < 60 && partyView(m.ram).length < 8) {
      const square = `${this.area}:${this.at.x},${this.at.y}`;
      if (!this.trod.has(square)) this.trod = new Set([...this.trod, square]);
    }
    this.was.set(m.frame, this.trod);
    this.was.delete(m.frame - 4000);
    this.onFrame();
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
  async newGame(members = 2, on = true): Promise<void> {
    if (on) await this.run(900);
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

  /** To the teacher at Middlegate 0,15: the first member learns Cartographer for 10 gold. */
  async learnCartographer(): Promise<void> {
    await this.walkTo(5, 13);
    await this.step(0, 15);
    await this.run(100);
    await this.press("C", 200);
    await this.press("C", 200);
    for (let i = 0; i < 2; i++) await this.press("B", 200);
  }

  /** Through Middlegate's portal at 0,5, to Sandsobar. */
  async portal(): Promise<void> {
    await this.walkTo(5, 6);
    await this.step(0, 5);
    await this.run(150);
    await this.press("C", 200);
    await this.press("C", 300);
    // The arrival has something to close before the game takes a step.
    for (let i = 0; i < 2; i++) await this.press("B", 200);
  }

  /** Down Middlegate's stairs at 8,0, to the cavern under it. */
  async stairsDown(): Promise<void> {
    await this.walkTo(9, 0);
    await this.face("W");
    await this.press("Up", 60);
    for (let i = 0; i < 3 && this.area === 0; i++) await this.press("C", 200);
  }

  /** Out of Middlegate's gate at 5,15, to the sector outside. */
  async gate(): Promise<void> {
    await this.step(5, 15);
    await this.run(150);
    for (let i = 0; i < 3 && this.area === 0; i++) await this.press("C", 300);
  }

  /** At the inn's square 7,3: signs and goes to the main menu. */
  async signOut(): Promise<void> {
    await this.walkTo(7, 3);
    await this.run(150);
    await this.press("C", 200);
    for (let i = 0; i < 3; i++) await this.press("Down");
    await this.press("C", 300);
  }

  /** To a square that asks something: the question is left open. */
  async step(x: number, y: number): Promise<void> {
    for (let i = 0; i < 60 && (this.at.x !== x || this.at.y !== y); i++) {
      if (this.box) await this.no();
      const way = routeTo(Array.from(this.machine.ram.subarray(0xf422, 0xf522)), this.at, { x, y });
      const [next] = (way && planPresses(this.at, way)) ?? [];
      if (!next) break;
      await this.press(next.press, 34);
    }
    if (this.at.x !== x || this.at.y !== y) throw new Error(`no way to ${x},${y}`);
  }

  /** Walks on to so many squares not stood on yet, the nearest first; whoever asks something is told no. */
  async wander(count: number, speed = 1): Promise<number> {
    const { area } = this;
    const tried = new Set<number>();
    let n = 0;
    for (let i = 0; i < count * 6 && n < count && this.area === area; i++) {
      if (this.box) await this.no();
      const walls = Array.from(this.machine.ram.subarray(0xf422, 0xf522));
      let best: { x: number; y: number }[] | null = null;
      for (let q = 0; q < 256; q++) {
        const to = { x: q % 16, y: q >> 4 };
        if (this.trod.has(`${area}:${to.x},${to.y}`) || tried.has(q)) continue;
        const way = routeTo(walls, this.at, to, isSector(area));
        if (way?.length && (!best || way.length < best.length)) best = way;
      }
      if (!best) break;
      const goal = best.at(-1)!;
      const [next] = planPresses(this.at, best)!;
      await this.press(next.press, 34, speed);
      await this.run(12, "", speed);
      if (this.at.x === goal.x && this.at.y === goal.y) n++;
      else if (next.press === "Up" && (this.at.x !== next.expect.x || this.at.y !== next.expect.y)) tried.add(goal.y * 16 + goal.x);
    }
    return n;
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

  /** The player's Rewind, held until play is about this many frames back. */
  rewind(frames: number): void {
    const from = this.machine.frame;
    this.rewinding.startRewind();
    for (let i = 0; i < 4000 && (this.history.frame ?? from) > from - frames && this.history.size > 1; i++) {
      this.clock += TICK;
      this.rewinding.rewindStep(this.machine, TICK);
    }
    this.rewinding.finishRewind();
    this.trod = this.was.get(this.history.frame!) ?? this.trod;
  }

  /** A setting changed, or a walk asked for, on the panel. */
  act(action: unknown): void {
    this.host.act(action);
  }
  set(settings: Partial<Settings>): void {
    this.act({ kind: "set", settings });
  }

  /** The squares the map shows, in the area the party is in. */
  shown(): string[] {
    return this.views.automap.cells.flatMap((c, i) => (c >= 0 ? [`${i % 16},${i >> 4}`] : [])).sort();
  }
  /** The ones really walked there. */
  own(): string[] {
    return [...this.trod].flatMap((s) => (s.startsWith(`${this.area}:`) ? [s.slice(s.indexOf(":") + 1)] : [])).sort();
  }
  /** What the companion kept under a name. */
  kept(name: string): Record<string, never> | null {
    return this.files[name] ? JSON.parse(new TextDecoder().decode(this.files[name])) : null;
  }
}
