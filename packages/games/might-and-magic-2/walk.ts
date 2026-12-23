// Tap to walk (towns only): the known way to a square turned into the game's own presses (turn
// left, turn right, step forward), pressed one at a time while the game is watched. Pure (no
// Node, no browser): the page that owns the player hands `Walker.pad` to the player's input path
// once a frame (PlayerHandle.setAutoPad). Reads work RAM; never writes the game's memory and
// never sets the position.
//
// Measured on the running game, buttons only:
// - Up steps forward, Down steps back, Left and Right turn. The position and the facing letter
//   change on the frame the press is read. A press is read only while the game is idle: standing
//   still, a turn is followed by the next press 13 to 19 frames later and a step 17 to 21; over a
//   walk of 15 steps and 6 turns it was 16 to 25 frames after a turn and 12 to 27 after a step
//   (about three presses a second). A one-frame tap in
//   between is lost, and a button held on repeats, so each press is held until its change shows
//   and then let go. A press the game has already read is still carried out after the button is
//   let go (a walk stopped by the player may end one square or one turn further on).
// - Turning to face a door writes the door's sign into the message buffer some 18 frames later
//   with no box, and the game goes on reading presses. A square with something to say (a service,
//   a gate) reads no press after the step; its box opens 16 to 45 frames later.
// - While a message box is open the byte $FF3D04 has its high bit set (the game's copy of the
//   picture's cells: the box's corner); 0 walking, in the menu and in a fight.

import { battleOf } from "./foes.ts";
import { SIDES, SIZE, areaOf, onMap, passable, routeTo } from "./panels.ts";
import type { AutomapView, Side } from "./panels.ts";
import { SERVICES, isTown, placeName } from "./places.ts";

const X = 0xf3a4;
const Y = 0xf3a6;
const FACING = 0xf3b4;
const WALLS = 0xf422;
const BOX = 0x3d04;

export type Press = "Left" | "Right" | "Up";
/** The pad's bits for the three presses (the machine's order: Up, Down, Left, Right). */
export const PRESS_BITS: Record<Press, number> = { Up: 1, Left: 4, Right: 8 };

export interface Pose {
  x: number;
  y: number;
  facing: Side;
}

/** One press, and where the party must be once the game has taken it. */
export interface PlanStep {
  press: Press;
  expect: Pose;
}

const AHEAD: Record<Side, [number, number]> = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };

/** Where a press leaves the party: Left and Right turn on the spot, Up steps one square the way it faces. */
export function afterPress(pose: Pose, press: Press): Pose {
  const i = SIDES.indexOf(pose.facing);
  if (press === "Left") return { ...pose, facing: SIDES[(i + 3) % 4] };
  if (press === "Right") return { ...pose, facing: SIDES[(i + 1) % 4] };
  return { x: pose.x + AHEAD[pose.facing][0], y: pose.y + AHEAD[pose.facing][1], facing: pose.facing };
}

/**
 * The presses that walk a way (the squares after the first, each beside the one before, as
 * routeTo gives them): for each square, the turns that face it (one Left for a quarter turn to
 * the left, one or two Rights otherwise), then Up. Null when a square is not beside the one before.
 */
export function planPresses(from: Pose, way: readonly { x: number; y: number }[]): PlanStep[] | null {
  const plan: PlanStep[] = [];
  let pose: Pose = { x: from.x, y: from.y, facing: from.facing };
  const add = (press: Press) => {
    pose = afterPress(pose, press);
    plan.push({ press, expect: pose });
  };
  for (const s of way) {
    const dx = s.x - pose.x;
    const dy = s.y - pose.y;
    const side = SIDES.find((d) => AHEAD[d][0] === dx && AHEAD[d][1] === dy);
    if (!side) return null;
    const turn = (SIDES.indexOf(side) - SIDES.indexOf(pose.facing) + 4) % 4;
    if (turn === 3) add("Left");
    else for (let k = 0; k < turn; k++) add("Right");
    add("Up");
  }
  return plan;
}

/** The party's square and facing in one snapshot, or null when it is not on a map. */
export function poseOf(ram: Uint8Array): Pose | null {
  if (!onMap(ram)) return null;
  return { x: ram[X], y: ram[Y], facing: String.fromCharCode(ram[FACING]) as Side };
}

/** True while one of the game's message boxes is open. */
export function boxOpen(ram: Uint8Array): boolean {
  return (ram[BOX] & 0x80) !== 0;
}

/**
 * The way a walk takes on the automap: the shortest through sides known open, going round the
 * squares of the town's services when another way is known (stepping on one opens its box and
 * ends the walk), straight through them when not.
 */
export function wayFor(map: AutomapView, to: { x: number; y: number }): { x: number; y: number }[] | null {
  if (!map.on || !map.party) return null;
  const avoid = new Set<number>();
  for (const s of SERVICES) if (s.area === map.area && s.x !== undefined && s.y !== undefined) avoid.add(s.y * SIZE + s.x);
  avoid.delete(map.party.y * SIZE + map.party.x);
  return (avoid.size ? routeTo(map.cells, map.party, to, map.outdoor, avoid) : null) ?? routeTo(map.cells, map.party, to, map.outdoor);
}

/** The setting "Tap to walk": off as the original game, or on. */
export function walkOn(value: unknown): boolean {
  return value === true || value === "on";
}

/** Why a walk cannot be asked for now, or "" when it can. */
export function walkRefusal(on: boolean, map: AutomapView): string {
  if (!on) return "Tap to walk is off (its setting), as in the original game.";
  if (!map.on || !map.party) return "Tap to walk needs the automap: " + (map.why || "no game in progress") + ".";
  if (!isTown(map.area)) return "Tap to walk works in towns only.";
  return "";
}

/** A press is given up when the game has not taken it after this many frames (27 is the longest seen). */
export const PRESS_TIMEOUT = 60;
/** Frames with nothing held between two presses. */
export const PRESS_GAP = 2;

export type WalkState = "idle" | "walking" | "arrived" | "stopped";

/** What the panels show of a walk. */
export interface WalkView {
  /** The setting. */
  on: boolean;
  /** "" when a walk can be asked for here and now; else why not, in a sentence. */
  refused: string;
  state: WalkState;
  /** One plain line: where it is going, that it arrived, or why it stopped. */
  text: string;
  area: number;
  target: { x: number; y: number } | null;
  /** The squares still to walk, for the map. */
  way: { x: number; y: number }[];
}

/** What the player holds, as the player's input path tells it each frame. */
export interface Held {
  /** The console buttons the player holds (keys, controller, touch). */
  buttons: number;
  /** True while any key or controller button at all is down. */
  any: boolean;
}

/**
 * One walk at a time. `start` takes the plan; `pad` is called once a frame before the buttons
 * are shown to the game, looks at work RAM and gives the button to hold (0 for none). It stops at
 * once, with one line saying why, and never tries again by itself.
 */
export class Walker {
  state: WalkState = "idle";
  text = "";
  area = -1;
  target: { x: number; y: number } | null = null;
  private plan: PlanStep[] = [];
  private next = 0;
  private at: Pose | null = null;
  private held = 0;
  private gap = 0;
  /** What the player held when the walk was asked for (the key that asked) is let go first. */
  private waitRelease = false;
  /** Goes up with every change, for a host that posts views only when they change. */
  version = 0;

  /** Starts walking `way` (routeTo's squares) from where the snapshot has the party. Returns "" or why not. */
  start(ram: Uint8Array | null, way: readonly { x: number; y: number }[] | null): string {
    this.end("idle", "");
    const pose = ram ? poseOf(ram) : null;
    if (!ram || !pose) return this.refuse("No game in progress.");
    if (!isTown(areaOf(ram))) return this.refuse("Tap to walk works in towns only.");
    if (battleOf(ram).state !== "none") return this.refuse("Not in a fight.");
    if (boxOpen(ram)) return this.refuse("The game is showing a message: answer it first.");
    if (!way) return this.refuse("No way known yet through the squares on the map.");
    if (!way.length) return this.refuse("The party is already there.");
    const plan = planPresses(pose, way);
    if (!plan) return this.refuse("No way known yet through the squares on the map.");
    this.plan = plan;
    this.next = 0;
    this.at = pose;
    this.held = 0;
    this.gap = 0;
    this.waitRelease = true;
    this.area = areaOf(ram);
    this.target = { x: way[way.length - 1].x, y: way[way.length - 1].y };
    this.state = "walking";
    this.say();
    return "";
  }

  /** Stops a walk under way (the Stop button). */
  stop(why = "Stopped."): void {
    if (this.state === "walking") this.end("stopped", why);
  }

  /** The squares still to walk. */
  way(): { x: number; y: number }[] {
    if (this.state !== "walking") return [];
    return this.plan
      .slice(this.next)
      .filter((s) => s.press === "Up")
      .map((s) => ({ x: s.expect.x, y: s.expect.y }));
  }

  /** One frame: the button to hold for it (PRESS_BITS), or 0. */
  pad(ram: Uint8Array, held: Held): number {
    if (this.state !== "walking") return 0;
    if (this.waitRelease) {
      if (held.any || held.buttons) return 0;
      this.waitRelease = false;
    } else if (held.any || held.buttons) return this.halt("you pressed a button or a key");
    const done = () => this.next >= this.plan.length;
    const same = (a: Pose, b: Pose) => a.x === b.x && a.y === b.y && a.facing === b.facing;
    const pose = poseOf(ram);
    const here = areaOf(ram) === this.area;
    const want = done() ? null : this.plan[this.next];
    if (pose && here && want && same(pose, want.expect)) {
      // The game took the press: let go, and look again after a moment.
      this.at = want.expect;
      this.next++;
      this.held = 0;
      this.gap = PRESS_GAP;
      this.say();
    }
    if (battleOf(ram).state !== "none") return this.halt("a fight started");
    if (!pose) return this.halt("the game left the map");
    if (!here) return this.halt(`the party is now in ${placeName(areaOf(ram))}`);
    if (!same(pose, this.at!)) return this.halt(`the party is at ${pose.x},${pose.y} facing ${pose.facing}, which is not on the way`);
    if (done()) {
      this.end("arrived", `Arrived at ${this.target!.x},${this.target!.y}.`);
      return 0;
    }
    if (boxOpen(ram)) return this.halt("the game is showing a message");
    if (this.gap > 0) {
      this.gap--;
      return 0;
    }
    const step = this.plan[this.next];
    // Never into a side that is not open now, whatever the map said when the way was made.
    if (step.press === "Up" && !passable(ram[WALLS + pose.y * SIZE + pose.x], pose.facing)) return this.halt("the way ahead is not open");
    if (++this.held > PRESS_TIMEOUT)
      return this.halt(`the game did not take the press (${step.press === "Up" ? "a step forward" : "a turn"})`);
    return PRESS_BITS[step.press];
  }

  view(on: boolean, map: AutomapView): WalkView {
    return { on, refused: walkRefusal(on, map), state: this.state, text: this.text, area: this.area, target: this.target, way: this.way() };
  }

  private say(): void {
    const left = this.plan.slice(this.next).filter((s) => s.press === "Up").length;
    this.text = `Walking to ${this.target!.x},${this.target!.y}: ${left} ${left === 1 ? "step" : "steps"} to go. Any button stops it.`;
    this.version++;
  }

  /** Says why a walk was not started (the line the panels show). */
  refuse(why: string): string {
    this.end("stopped", why);
    return why;
  }

  private halt(why: string): number {
    const at = this.at ? ` at ${this.at.x},${this.at.y}` : "";
    this.end("stopped", `Stopped${at}: ${why}.`);
    return 0;
  }

  private end(state: WalkState, text: string): void {
    this.state = state;
    this.text = text;
    this.plan = [];
    this.next = 0;
    this.held = 0;
    this.version++;
    if (state === "idle") {
      this.target = null;
      this.area = -1;
    }
  }
}
