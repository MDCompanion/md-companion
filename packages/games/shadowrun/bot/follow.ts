// The follower for the opening route (route.ts): buttons only, the debug-menu Tweak never used.
// Deterministic: the same start and the same steps press the same buttons on the same frames, so
// the same runs are offered and the same places reached.
//
// What it reads:
//   $FFDDC4       the area's number (map.ts); 2 is the first district's street, 13 the bar inside
//                 the Jump House
//   $FFDDC6+$26   the area's rectangles (areamap.ts): ways in by kind ($C0 + the place), the way
//                 out of a building ($80), terminals ($DF), people to talk to ($19E in the bar)
//   $FF0100       the player character's record: x +$00, y +$04, heading +$17 (bot/walk.ts)
//   $FFFBFE       nuyen (long)
//   $FFFBEC       the run on offer or taken (runs.ts readRun): word type ($FFFF none, 0 a ghoul hunt, 1 a client to escort, 2 a delivery),
//                 then district and place to collect from (+2, +3), district and place to deliver
//                 to (+5, +6), and the pay (word +8)
// "Free walking" is the wide view's own test (wideview.ts): the planes hold the area the grids
// describe. Talk screens, the terminal and the character screens are not.

import type { Genesis } from "../../../machine/src/genesis.ts";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { areaRects, type AreaRect } from "../areamap.ts";
import { areaNumber } from "../map.ts";
import { NUYEN, PHYSICAL, RECORD } from "../panels.ts";
import { areaLayout, wideView, type AreaWideView } from "../wideview.ts";
import { Walker, playerAt } from "./walk.ts";
import { readRun } from "../runs.ts";
import { u32 } from "../../shared/bytes.ts";

export const JOB_GHOULS = 0;
export const JOB_DELIVERY = 2;
/** A client to collect from one place and see to another. */
export const JOB_ESCORT = 1;
/** The first district's street. */
export const REDMOND = 2;
/** Kinds in the area's rectangle list. */
export const WAY_IN = 0xc0;
export const WAY_OUT = 0x80;
export const TERMINAL = 0xdf;
export const TALK = 0x19e;

/** The run on offer or taken (runs.ts reads the same record for the Runs panel). */
export const readJob = readRun;
export const readNuyen = (ram: Uint8Array): number => u32(ram, NUYEN);

export const FIRE_FRAMES = 64;

export type WalkEnd = "in" | "stuck" | "none";

export class Follower {
  readonly machine: Genesis;
  readonly rules: AreaWideView;
  readonly log: string[] = [];
  /** Times the walker was shot at and fired back. */
  shots = 0;
  /** Times the character's physical health went down. */
  hits = 0;
  private health = 0;
  constructor(machine: Genesis) {
    this.machine = machine;
    // The wide view is used for its test of free walking only; the game runs the same with it.
    this.rules = wideView(machine);
    this.rules.viewWidth = 640;
    this.rules.viewHeight = 360;
  }
  /** The machine as it was at the last `mark`, for a look at a step that went wrong. */
  marked: unknown = null;
  mark(): void {
    this.marked = this.machine.snapshot();
  }
  get ram(): Uint8Array {
    return this.machine.ram;
  }
  frame(buttons: string[] = []): void {
    this.rules.beforeFrame();
    this.machine.setButtons(0, buttons.length ? buttonMask(buttons as never) : 0);
    this.machine.runFrame();
    const health = this.ram[RECORD + PHYSICAL];
    if (health < this.health) this.hits++;
    this.health = health;
  }
  wait(frames: number): void {
    for (let i = 0; i < frames; i++) this.frame();
  }
  /** One press: four frames held, then `after` frames of nothing. */
  tap(button: string, after = 56): void {
    for (let i = 0; i < 4; i++) this.frame([button]);
    this.wait(after);
  }
  area(): number {
    return areaNumber(this.ram);
  }
  free(): boolean {
    return this.rules.scene === "area";
  }
  facts(): string {
    const at = playerAt(this.ram);
    const job = readJob(this.ram);
    return `frame ${this.machine.frame} area ${this.area()} at ${at.x},${at.y} nuyen ${readNuyen(this.ram)}${job ? ` run ${job.type} ${job.fromPlace}>${job.toPlace} pay ${job.pay}` : ""}`;
  }
  note(what: string): void {
    this.log.push(`${what}: ${this.facts()}`);
  }
  /** The area's rectangles of a kind, in the list's order. */
  rects(kind: number): AreaRect[] {
    return areaRects(this.machine.rom, this.ram).filter((r) => r.kind === kind);
  }
  /** The n-th rectangle of a kind in the area now. */
  rect(kind: number, n = 0): AreaRect | undefined {
    return this.rects(kind)[n];
  }
  /**
   * Walk into a rectangle: "in" when the area's layout goes or the area changes (a place, a
   * building, a way out), "stuck" when the walker stops short (a terminal opens its menu with
   * the area still drawn), "none" when the area has no such rectangle or no way to it.
   */
  walk(kind: number, n = 0, tries = 3): WalkEnd {
    const goal = this.rect(kind, n);
    if (!goal) return "none";
    const area = this.area();
    let end: WalkEnd = "none";
    for (let t = 0; t < tries; t++) {
      if (t > 0) {
        // Someone may stand in the way: step back from the goal, wait, and go again.
        const at = playerAt(this.ram);
        const back = goal.bottom < at.y ? "Down" : goal.top > at.y ? "Up" : goal.right < at.x ? "Right" : "Left";
        for (let i = 0; i < 24; i++) this.frame([back]);
        this.wait(40);
      }
      let walker = new Walker(this.machine.rom, goal);
      let health = this.ram[RECORD + PHYSICAL];
      end = "stuck";
      for (let f = 0; f < 4000; f++) {
        if (!areaLayout(this.machine) || this.area() !== area) return "in";
        if (this.ram[RECORD + PHYSICAL] < health) {
          // Shot at: stand and fire back (A shoots at whoever the game has in its sights) for a
          // while, then plan the way again from where the walker is.
          this.shots++;
          for (let i = 0; i < FIRE_FRAMES; i++) this.frame(i % 8 < 3 ? ["A"] : []);
          walker = new Walker(this.machine.rom, goal);
          if (!areaLayout(this.machine) || this.area() !== area) return "in";
        }
        health = this.ram[RECORD + PHYSICAL];
        const dirs = walker.buttons(this.ram);
        if (!dirs) {
          end = walker.path.length ? "stuck" : "none";
          break;
        }
        this.frame(dirs);
      }
      // A terminal opens with the area still drawn: its walk ends stuck, and once is enough.
      if (end === "none" || kind === TERMINAL) return end;
    }
    return end;
  }
  /** Press A every 50 frames until the game is back to free walking for 60 frames. False after `presses` presses. */
  readOn(presses = 24): boolean {
    let calm = 0;
    let pressed = 0;
    for (let f = 0; calm < 60 && f < 6000; f++) {
      if (this.free()) {
        calm++;
        this.frame();
        continue;
      }
      calm = 0;
      if (f % 50 === 0) {
        if (pressed++ >= presses) return false;
        for (let i = 0; i < 4; i++) this.frame(["A"]);
        f += 4;
      } else this.frame();
    }
    return calm >= 60;
  }
}
