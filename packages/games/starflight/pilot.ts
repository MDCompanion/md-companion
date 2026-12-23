// The touch bridge and "Fly here": the companion presses the console's buttons for the player, as
// a player would, while the game is watched in work RAM. Pure (no Node, no browser): the page that
// owns the player hands `Pilot.pad` to the player's input path once a frame
// (PlayerHandle.setAutoPad). It reads work RAM and never writes the game's memory.
//
// Measured on the running game (revision 01), buttons only, from the flight, orbit and surface
// positions:
// - The 68000's stack starts at $FFFFF8, so the outermost return address is always at $FFFFF4:
//   $B41C in flight with nothing open, $B4AC while the bridge menu or one of its commands runs
//   (and for the whole of a landing), $B58E for a message box, $B582 in an encounter.
// - C in flight opens the list of the five stations. With it open the stack reads $B4AC, $BAE6,
//   $BBB4, $C8CA, $2664 ($FFFFF4 down to $FFFFE4); the list's draw routine ($FF93B2) is $C8F0.
//   A on station s gives its own list: $FFFFE8 = $C8DA, $FFFFE4 = $C928 + 16 s, $FFFFE0 one address
//   per station, $FFFFDC = $2664, and a draw routine per station. $FFC4B2 is 1 while a list is open.
//   The highlighted row is $FF9392 / 8 and the last row $FF9396 / 8; up and down join at the ends.
// - A press counts once, when the game first sees it ($FF8332 is what it saw held), so each press
//   is held until its change shows and the next waits until the game has seen the button up.
// - Left and Right turn the ship one step of 128 a frame; Up thrusts. The ship flies one of 16
//   directions: heading / 8 (0 is north on the map, 4 east, 8 south, 12 west). In hyperspace it
//   coasts about 28 fine units (0.9 of a map unit) after Up is let go, and fuel burns only while
//   Up is held. Up with A breaks orbit. Leaving a system the outermost address is $B4B0 for a
//   moment. Entering a system needs the player's A over the star: the pilot stops there.
// - Inside a star system $FFA7D4/$FFA7D6 are in the units of the system's own table of objects
//   ($FFA7E4, 38 bytes each, x and y words; the count at $FFAAE6; object 0 is the star), y growing
//   north as in hyperspace, so the same steering takes the ship to a planet. Thrust there burns no
//   fuel and the ship coasts (about 400 fine units after 360 frames of thrust).
// - Inside a system each body (the star too) pulls the ship ($00E5F6, run on two frames in four):
//   r is the whole-number distance in table units, and the velocity ($FF85C2 east, $FF85C4 south)
//   gains k x (body - ship) with k 8 for r up to 3, 5 at 4, 3 at 5, 1 at 6 and 7, nothing from 8.
//   Thrust adds at most 4 a frame (per band: THRUST), so within about 5 of a body no heading gets
//   clear, and on the diagonals not even at 6 or 7 ("does not get clear of the planet").
//   Speed is capped per axis at $FF85C8 times the band's share; drag 1 a frame on an axis not thrust.
// - Orbit ($00E788): every 30 looks while the ship is within 3 of a planet, the game notes the
//   heading ($FFADDC, armed flag $FFADDA) if the ship is at or east of it; at a later look at or west
//   of it with the heading in the other half (32-95 against the rest) it puts the ship in orbit. So a
//   turn near a planet can drop the ship into orbit ("went into orbit on the way").
// - In orbit the game turns the ship round by itself (it reads Up with Left or Right as held), so the
//   pilot waits for the heading it wants. Breaking orbit (Up and A) turns the pull off for 40 looks
//   ($FFB780, 80 frames): the way out of any pull is orbit, then break it on a good heading.
// - In hyperspace the game now and then pauses flight for a few seconds by itself ($00C27A; the
//   outermost return address $B50A) and goes on with no press.
// - The starport corridor: the location class is 1, $FFFFF4 = $6E44 and $FFFFF0 = $13130. The
//   walker's place on screen is $FF85B8 (one pixel a frame while Left or Right is held; 144 to
//   328); past those the corridor scrolls instead and $FF93BA goes down (it is 0 at the left end).
//   So the place along the corridor is $FF85B8 - $FF93BA (signed): 144 to 719. Up enters the door
//   in front: Operations 152-184, Personnel 260-292, Ship Configuration 372-412, Trade Depot
//   496-532, the Docking Bay 616-676 (every fourth place tried from a new game's corridor).

import { REV01 } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";
import {
  BTN,
  COMMANDS,
  CREW_ROWS,
  DOORS,
  FUEL_FLOOR,
  STATION_NAMES,
  STATION_ROWS,
  bridgeOf,
  busy,
  commandRefusal,
  stationAtWork,
  corridorPlace,
  doorRefusal,
  flyRefusal,
  inRoom,
  localRefusal,
  planetsOutward,
  systemTable,
} from "./pilot-read.ts";
import type { BridgeAt, BridgeCommand } from "./pilot-read.ts";
import {
  CLEAR,
  WELL,
  courseRound,
  directionTo,
  escapeBand,
  offCourse,
  pullOf,
  roomToPush,
  stepToward,
  turnToward,
} from "./pilot-course.ts";

export type PilotState = "idle" | "working" | "done" | "stopped";

/** What the panels show of the pilot. */
export interface PilotView {
  /** False with a ROM these addresses were not measured in: nothing is offered. */
  known: boolean;
  /** Each command and why it cannot be asked for now ("" when it can). */
  commands: { id: string; station: number; label: string; off: string }[];
  /** Why "Fly here" cannot be asked for now, or "". */
  flyOff: string;
  state: PilotState;
  /** One plain line: what it is doing, that it is done, or why it stopped. */
  text: string;
  /** Where a flight under way is going. */
  target: { x: number; y: number } | null;
  /** The starport doors and why each cannot be walked to now ("" when it can). */
  doors: { id: string; label: string; off: string }[];
  /** True while the crew is in the starport's corridor. */
  corridor: boolean;
  /** The door a walk under way is going to (its id), or null. */
  going: string | null;
  /** Inside a star system: its planets numbered from the star, and why a flight to one cannot be asked for now. */
  planets: { index: number; number: number; off: string }[];
  /** Why "Leave the system" cannot be asked for now, or "". */
  leaveOff: string;
}

export type PilotAction =
  | { on: "pilot"; do: "command"; id: string }
  | { on: "pilot"; do: "fly"; x: number; y: number; star?: boolean }
  /** `fast`: ask the player to run the game at its fast-forward speed until the room is entered or the walk ends (Pilot.fast). */
  | { on: "pilot"; do: "door"; id: string; fast?: boolean }
  | { on: "pilot"; do: "planet"; index: number }
  | { on: "pilot"; do: "leave" }
  | { on: "pilot"; do: "stop" };

/** True for something a panel may ask of the pilot. */
export function isPilotAction(a: unknown): a is PilotAction {
  const p = a as { on?: unknown; do?: unknown; id?: unknown; x?: unknown; y?: unknown } | null;
  if (!p || p.on !== "pilot") return false;
  if (p.do === "stop" || p.do === "leave") return true;
  if (p.do === "door") return typeof p.id === "string" && DOORS.some((d) => d.id === p.id);
  if (p.do === "planet")
    return (
      Number.isInteger((p as { index?: unknown }).index) && (p as { index: number }).index >= 1 && (p as { index: number }).index <= 11
    );
  if (p.do === "command") return typeof p.id === "string" && COMMANDS.some((c) => c.id === p.id);
  return (
    p.do === "fly" &&
    Number.isInteger(p.x) &&
    Number.isInteger(p.y) &&
    (p.x as number) >= 0 &&
    (p.x as number) <= 250 &&
    (p.y as number) >= 0 &&
    (p.y as number) <= 220
  );
}

export interface Held {
  buttons: number;
  any: boolean;
}

/** A press is given up when the game has not shown it after this many frames (a list is drawn within 20). */
export const PRESS_TIMEOUT = 90;
/** Frames C is held to close a window, and those flight runs before the next press. */
const CLOSE_PRESS = 8;
const CLOSE_SETTLE = 12;
/** Frames the pilot waits for the game to see a button let go. */
export const RELEASE_TIMEOUT = 60;
/** A thrust that moves nothing for this long ends the flight (the game holds the ship for up to 172 frames now and then). */
export const STALL_FRAMES = 360;
const LEAVE_SYSTEM_FRAMES = 7200;
const SETTLE_FRAMES = 600;
/** Thrust out of a pull that has not got clear in this many frames gives way to the orbit route. */
const ESCAPE_FRAMES = 240;
/** Frames to bring the ship into orbit before giving up; tries of the whole way out before giving up. */
const CAPTURE_FRAMES = 1500;

/** A heading (one of 16 steps) at most one step from the aim, either way round. */
const nearAim = (band: number, aim: number) => {
  const off = Math.abs(band - aim) % 16;
  return Math.min(off, 16 - off) <= 1;
};
const ESCAPE_TRIES = 3;
const PULSE_FRAMES = 8;
/** A walk that has not reached its door in this many frames ends (the corridor is 575 places long). */
const WALK_FRAMES = 1500;
/** A held direction that moves the crew nowhere for this long ends the walk. */
const WALK_STALL = 60;
/** Frames the crew stands still at the door before Up, and the most the game may take to show the room. */
const DOOR_SETTLE = 10;
const ROOM_FRAMES = 240;

type Job =
  | {
      kind: "command";
      command: BridgeCommand;
      holding: number;
      expect: ((at: BridgeAt) => boolean) | null;
      from: string;
      frames: number;
      releasing: number;
      /** Frames since C was given to the window to be closed first (0: none is). */
      closing: number;
    }
  | {
      kind: "door";
      door: (typeof DOORS)[number];
      /** "walk" along the corridor, "enter" holds Up until the corridor is left, "inside" waits for the room. */
      phase: "walk" | "enter" | "inside";
      fast: boolean;
      frames: number;
      still: number;
      last: number;
      settled: number;
      entering: number;
    }
  | {
      kind: "fly";
      /** Fly here, and the game was in plain flight on the last frame: nothing to see, so it may run fast. */
      cruising?: boolean;
      x: number;
      y: number;
      star: boolean;
      /** "galaxy": a place in hyperspace; "planet": a planet of this system (planet is its number); "edge": out into hyperspace. */
      to: "galaxy" | "planet" | "edge";
      planet: number;
      /** In a system: "orbit" waits for the heading and breaks orbit, "escape" thrusts out of a pull, "capture" brings the ship into orbit, "cruise" flies round the bodies. */
      phase: "orbit" | "escape" | "capture" | "cruise" | "settle" | "hyper";
      frames: number;
      /** Frames since the flight began (in a system). */
      total: number;
      aim: number;
      /** The direction out of a pull (0 to 15), or -1 until chosen. */
      band: number;
      /** The table index of the planet flown to, or -1; of the body whose pull is being left, or -1. */
      dest: number;
      leave: number;
      tries: number;
      fuelStart: number;
      still: number;
      stalled: number;
      pulse: number;
      lastFine: string;
      busy?: number;
    };

/**
 * One job at a time: a bridge command or a flight. `ask` takes what a panel asked for; `pad` is
 * called once a frame before the buttons are shown to the game and gives the buttons to hold. It
 * stops at the first surprise with one line saying why, and never tries again by itself.
 */
export class Pilot {
  readonly known: boolean;
  /** The addresses of the revision being played (addresses.ts). */
  private readonly a: Addresses;
  state: PilotState = "idle";
  text = "";
  /** Goes up with every change, for a host that posts views only when they change. */
  version = 0;
  private job: Job | null = null;
  private asked: PilotAction | null = null;
  private waitRelease = false;

  constructor(known: boolean, a: Addresses = REV01) {
    this.known = known;
    this.a = a;
  }

  /** Something a panel asked for: taken up at the next frame, when the live game can be looked at. */
  ask(action: PilotAction): void {
    if (!this.known) return;
    if (action.do === "stop") {
      this.asked = null;
      if (this.job) this.end("stopped", "Stopped.");
      return;
    }
    this.asked = action;
    this.version++;
  }

  /** Drops any running or queued job and old status line (a saved state was loaded or the game rewound). */
  reset(): void {
    if (!this.job && !this.asked && this.state === "idle" && !this.text) return;
    this.job = null;
    this.asked = null;
    this.waitRelease = false;
    this.state = "idle";
    this.text = "";
    this.version++;
  }

  /**
   * True while a walk to a door asked to be fast is under way, and while Fly here is in plain
   * flight: the page asks the player to run at its fast-forward speed for as long as this says
   * so (PlayerHandle.setAutoFast). It follows the job, so the speed is back the moment the job
   * ends for any reason; a flight also drops it on any frame the game is busy with something else.
   */
  fast(): boolean {
    const job = this.job;
    return job?.kind === "door" ? job.fast : job?.kind === "fly" && !!job.cruising;
  }

  target(): { x: number; y: number } | null {
    return this.job?.kind === "fly" && this.job.to === "galaxy" ? { x: this.job.x, y: this.job.y } : null;
  }

  /** One frame: the buttons to hold for it, or 0. */
  pad(ram: Uint8Array, held: Held): number {
    if (!this.known) return 0;
    if (this.asked) {
      const a = this.asked;
      this.asked = null;
      this.begin(ram, a);
    }
    const job = this.job;
    if (!job) return 0;
    if (this.waitRelease) {
      if (held.any || held.buttons) return 0;
      this.waitRelease = false;
    } else if (held.any || held.buttons) return this.halt("you pressed a button or a key");
    return job.kind === "command" ? this.commandFrame(ram, job) : job.kind === "door" ? this.doorFrame(ram, job) : this.flyFrame(ram, job);
  }

  /** What the panels show, from any snapshot of work RAM (null: no game yet). */
  view(ram: Uint8Array | null): PilotView {
    const none = "no game in flight";
    const off = (why: string) => (!this.known ? "not for this copy of the game" : !ram ? "no game yet" : this.job ? "busy" : why);
    const local = ram ? localRefusal(ram, this.a) : "";
    return {
      known: this.known,
      commands: COMMANDS.map((c) => ({
        id: c.id,
        station: c.station,
        label: c.label,
        off: !this.known
          ? "not for this copy of the game"
          : !ram
            ? none
            : this.job
              ? "busy"
              : commandRefusal(ram, c, this.a, this.closes(ram)),
      })),
      flyOff: !this.known ? "not for this copy of the game" : !ram ? none : flyRefusal(ram, this.a),
      state: this.state,
      text: this.text,
      target: this.target(),
      doors: DOORS.map((d) => ({ id: d.id, label: d.label, off: off(ram ? doorRefusal(ram, this.a) : "") })),
      corridor: !!ram && this.known && corridorPlace(ram, this.a) !== null,
      going: this.job?.kind === "door" ? this.job.door.id : null,
      planets: ram && this.known ? planetsOutward(ram, this.a).map((p) => ({ index: p.index, number: p.number, off: off(local) })) : [],
      leaveOff: off(local),
    };
  }

  private begin(ram: Uint8Array, a: PilotAction): void {
    this.job = null;
    if (a.do === "command") {
      const command = COMMANDS.find((c) => c.id === a.id)!;
      const why = commandRefusal(ram, command, this.a, this.closes(ram));
      if (why) {
        this.end("stopped", `${command.label}: ${why}.`);
        return;
      }
      this.job = { kind: "command", command, holding: 0, expect: null, from: "", frames: 0, releasing: 0, closing: +this.closes(ram) };
      this.say(`${STATION_NAMES[command.station]}: ${command.label}…`);
    } else if (a.do === "fly") {
      const why =
        flyRefusal(ram, this.a) ||
        (ram[this.a.ram.LOCATION_CLASS + 1] === 2 && u16(ram, this.a.ram.SYSTEM_X) === a.x && u16(ram, this.a.ram.SYSTEM_Y) === a.y
          ? "the ship is in that system"
          : "");
      if (why) {
        this.end("stopped", `Fly here: ${why}.`);
        return;
      }
      this.job = {
        kind: "fly",
        x: a.x,
        y: a.y,
        star: !!a.star,
        to: "galaxy",
        planet: 0,
        phase: ram[this.a.ram.LOCATION_CLASS + 1] === 3 ? "hyper" : startPhase(ram, -1, this.a),
        frames: 0,
        total: 0,
        aim: -1,
        band: -1,
        dest: -1,
        leave: -1,
        tries: 0,
        fuelStart: u16(ram, this.a.ram.FUEL),
        still: 0,
        stalled: 0,
        pulse: 0,
        lastFine: "",
      };
      this.say(`Flying to ${a.x}, ${a.y}. Any button stops it.`);
    } else if (a.do === "door") {
      const door = DOORS.find((d) => d.id === a.id)!;
      const why = doorRefusal(ram, this.a);
      if (why) {
        this.end("stopped", `${door.label}: ${why}.`);
        return;
      }
      this.job = {
        kind: "door",
        door,
        phase: "walk",
        fast: !!a.fast,
        frames: 0,
        still: 0,
        last: corridorPlace(ram, this.a)!,
        settled: 0,
        entering: 0,
      };
      this.say(`Going to ${door.label}. Any button stops it.`);
    } else if (a.do === "planet" || a.do === "leave") {
      const why = localRefusal(ram, this.a);
      const planet = a.do === "planet" ? planetsOutward(ram, this.a).find((p) => p.index === a.index) : null;
      const name = planet ? `Planet ${planet.number}` : "Leave the system";
      if (why || (a.do === "planet" && !planet)) {
        this.end("stopped", `${name}: ${why || "no such planet here"}.`);
        return;
      }
      if (
        planet &&
        ram[this.a.ram.IN_ORBIT] === 1 &&
        Math.abs(u16(ram, this.a.ram.COORD_X) - planet.x) <= 1 &&
        Math.abs(u16(ram, this.a.ram.COORD_Y) - planet.y) <= 1
      ) {
        this.end("stopped", `${name}: the ship is in orbit round it.`);
        return;
      }
      const star = systemTable(ram, this.a)[0];
      const dest = planet ? planet.index : -1;
      this.job = {
        kind: "fly",
        x: planet ? planet.x : star.x,
        y: planet ? planet.y : star.y,
        star: false,
        to: planet ? "planet" : "edge",
        planet: planet ? planet.number : 0,
        phase: startPhase(ram, dest, this.a),
        frames: 0,
        total: 0,
        aim: -1,
        band: -1,
        dest,
        leave: -1,
        tries: 0,
        fuelStart: u16(ram, this.a.ram.FUEL),
        still: 0,
        stalled: 0,
        pulse: 0,
        lastFine: "",
      };
      this.say(planet ? `Flying to planet ${planet.number}. Any button stops it.` : "Flying out of the system. Any button stops it.");
    }
    this.state = "working";
    this.waitRelease = true;
  }

  // ---- a bridge command: C, the station's row, A, the command's row, A

  /** The last command the pilot gave was Scan or Analyse: its window only shows what was found. */
  private readout = false;
  /** The window open now is that one, which C closes: another order can follow without a press by the player. */
  private closes(ram: Uint8Array): boolean {
    if (this.readout && bridgeOf(ram, this.a).where !== "other") this.readout = false;
    return this.readout && stationAtWork(ram, this.a) === 0;
  }

  private commandFrame(ram: Uint8Array, job: Extract<Job, { kind: "command" }>): number {
    const at = bridgeOf(ram, this.a);
    const key = JSON.stringify(at);
    const { command } = job;
    if (job.closing) {
      // The window goes when C is let go again; flight then runs a moment before it takes a button.
      if (at.where !== "flight") {
        if (++job.closing > PRESS_TIMEOUT) return this.halt("the game did not take the press");
        return job.closing < CLOSE_PRESS ? BTN.C : 0;
      }
      job.closing = job.closing < PRESS_TIMEOUT + CLOSE_SETTLE ? Math.max(job.closing, PRESS_TIMEOUT) + 1 : 0;
      return 0;
    }
    if (job.holding) {
      if (job.expect!(at)) {
        // The game took the press: let go, and wait until it has seen the button up.
        job.releasing = job.holding;
        job.holding = 0;
        job.frames = 0;
        if (at.where === "other" || at.where === "flight") {
          // The command was chosen: the game has it from here.
          this.end("done", `${STATION_NAMES[command.station]}: ${command.label}.`);
          this.readout = command.id === "scan" || command.id === "analyse";
        }
        return 0;
      }
      if (key !== job.from && !(at.where === "other" && job.from.includes('"flight"'))) return this.halt("the game did something else");
      if (++job.frames > PRESS_TIMEOUT) return this.halt("the game did not take the press");
      return job.holding;
    }
    if (job.releasing) {
      if (ram[this.a.ram.PAD_HELD] & job.releasing) {
        if (++job.frames > RELEASE_TIMEOUT) return this.halt("the game did not see the button let go");
        return 0;
      }
      job.releasing = 0;
      job.frames = 0;
    }
    let press = 0;
    let expect: (at: BridgeAt) => boolean;
    if (at.where === "flight") {
      press = BTN.C;
      expect = (b) => b.where === "crew";
    } else if (at.where === "crew") {
      const step = stepToward(at.row, command.station, CREW_ROWS);
      const next = step === BTN.Down ? (at.row + 1) % CREW_ROWS : (at.row + CREW_ROWS - 1) % CREW_ROWS;
      press = step || BTN.A;
      expect = step ? (b) => b.where === "crew" && b.row === next : (b) => b.where === "station" && b.station === command.station;
    } else if (at.where === "station" && at.station === command.station) {
      const rows = STATION_ROWS[command.station];
      const step = stepToward(at.row, command.row, rows);
      const next = step === BTN.Down ? (at.row + 1) % rows : (at.row + rows - 1) % rows;
      press = step || BTN.A;
      expect = step
        ? (b) => b.where === "station" && b.station === command.station && b.row === next
        : (b) => b.where === "other" || b.where === "flight";
    } else return this.halt(at.where === "other" ? at.why : "another station's list is open");
    job.holding = press;
    job.expect = expect;
    job.from = key;
    job.frames = 0;
    return press;
  }

  // ---- a flight: out of orbit, out of the system, then across hyperspace to the place

  private flyFrame(ram: Uint8Array, job: Extract<Job, { kind: "fly" }>): number {
    const loc = ram[this.a.ram.LOCATION_CLASS + 1];
    const bottom = u32(ram, this.a.ram.STACK_TOP);
    job.frames++;
    job.cruising = job.to === "galaxy" && bottom === this.a.rom.FLIGHT_IDLE;
    if (loc !== 2 && loc !== 3) return this.halt("the ship is no longer in flight");
    if (job.phase !== "settle" && job.phase !== "hyper") return this.systemFrame(ram, job, loc, bottom);
    if (loc !== 3)
      return this.halt(
        u16(ram, this.a.ram.SYSTEM_X) === job.x && u16(ram, this.a.ram.SYSTEM_Y) === job.y
          ? "the ship is in the system"
          : "the ship entered a star system",
      );
    if (job.phase === "settle") {
      // The game changes scene: nothing is pressed until flight is back and has run a moment.
      if (bottom !== this.a.rom.FLIGHT_IDLE) {
        if (job.frames > SETTLE_FRAMES) return this.halt(busy(bottom, this.a));
        job.still = 0;
        return 0;
      }
      if (++job.still < 30) return 0;
      if (job.to === "edge") {
        this.end("done", "Out of the system, in hyperspace.");
        return 0;
      }
      job.phase = "hyper";
      job.aim = -1;
      job.still = 0;
      job.lastFine = "";
    }
    if (bottom !== this.a.rom.FLIGHT_IDLE) {
      // Now and then in hyperspace the game pauses flight by itself for a few seconds (at $00C27A,
      // the outermost return address $B50A) and goes on with no press: wait, then aim again.
      if (bottom !== this.a.rom.HYPER_PAUSE || (job.busy = (job.busy ?? 0) + 1) > SETTLE_FRAMES) return this.halt(busy(bottom, this.a));
      job.aim = -1;
      job.lastFine = "";
      return 0;
    }
    job.busy = 0;
    return this.steer(ram, job, true);
  }

  /**
   * Inside a star system: out of orbit and out of any pull, then round the bodies to the planet or
   * out of the system. Near a body the game's pull beats thrust (see the notes at the top), so a
   * ship held by one is brought into orbit and leaves by breaking orbit, which turns the pull off.
   */
  private systemFrame(ram: Uint8Array, job: Extract<Job, { kind: "fly" }>, loc: number, bottom: number): number {
    if (loc === 3) {
      if (job.to === "planet") return this.halt("the ship left the system");
      job.phase = "settle";
      job.frames = 0;
      job.still = 0;
      return 0;
    }
    if (++job.total > LEAVE_SYSTEM_FRAMES)
      return this.halt(job.to === "planet" ? `the ship did not reach planet ${job.planet}` : "the ship did not leave the system");
    const bodies = systemTable(ram, this.a);
    if (!bodies.length) return this.halt("the system's table is not readable");
    const at = { x: u16(ram, this.a.ram.COORD_X), y: u16(ram, this.a.ram.COORD_Y) };
    const heading = u16(ram, this.a.ram.HEADING);
    const orbit = ram[this.a.ram.IN_ORBIT] === 1;
    const dest = job.dest >= 0 ? bodies[job.dest] : null;
    if (orbit && dest && Math.max(Math.abs(at.x - dest.x), Math.abs(at.y - dest.y)) <= 3) {
      if (
        bottom !== this.a.rom.FLIGHT_IDLE &&
        bottom !== this.a.rom.MESSAGE &&
        bottom !== this.a.rom.ENCOUNTER &&
        (job.busy = (job.busy ?? 0) + 1) <= SETTLE_FRAMES
      )
        return 0;
      this.end("done", `In orbit round planet ${job.planet}.`);
      return 0;
    }
    if (bottom !== this.a.rom.FLIGHT_IDLE) {
      // Coming into orbit the game is busy a moment; anything else stops the flight.
      const atBody = bodies.some((b) => Math.max(Math.abs(at.x - b.x), Math.abs(at.y - b.y)) <= 4);
      if (!atBody || bottom === this.a.rom.MESSAGE || bottom === this.a.rom.ENCOUNTER || (job.busy = (job.busy ?? 0) + 1) > SETTLE_FRAMES)
        return this.halt(busy(bottom, this.a));
      return 0;
    }
    job.busy = 0;
    const want = this.wayOut(ram, job, at, bodies);
    if (orbit) {
      // The game turns a ship in orbit round by itself: wait for the heading that points the way out, then Up and A.
      if (job.phase !== "orbit") {
        job.phase = "orbit";
        job.frames = 0;
        job.band = -1;
      }
      if (job.band < 0) {
        job.leave = nearestBody(bodies, at);
        job.band = escapeBand(bodies, at, want, job.dest);
      }
      if (heading >> 3 !== job.band) {
        if (job.frames > 600) return this.halt("the ship does not turn in orbit");
        return 0;
      }
      return BTN.Up | BTN.A;
    }
    const pull = pullOf(bodies, at, job.dest);
    if (job.phase === "orbit") {
      // Orbit broken: the pull is off for 80 frames; thrust straight out on the heading the ship has.
      job.phase = "escape";
      job.frames = 0;
      job.tries++;
    }
    if (job.phase === "escape") {
      // Clear of the body being left: from here the course keeps round the others.
      const left = bodies.find((b) => b.index === job.leave);
      if (job.leave < 0 && pull) job.leave = pull.index;
      if (!pull || !left || (left.x - at.x) ** 2 + (left.y - at.y) ** 2 >= CLEAR * CLEAR) {
        job.phase = "cruise";
        job.aim = -1;
        job.frames = 0;
      } else if (job.frames > ESCAPE_FRAMES) {
        if (job.tries >= ESCAPE_TRIES || pull.index === 0) return this.halt(holdText(pull.index));
        job.phase = "capture";
        job.frames = 0;
      } else {
        if (job.band < 0) job.band = escapeBand(bodies, at, want, job.dest, job.leave);
        return turnToward(heading, job.band) || BTN.Up;
      }
    }
    if (job.phase === "capture") {
      // The body being brought into orbit round: the planet flown to, or the one whose pull holds the ship.
      const body = bodies.find((b) => b.index === (pull ? pull.index : job.dest));
      if (body && (body.x - at.x) ** 2 + (body.y - at.y) ** 2 <= 36) return this.captureFrame(ram, job, heading, body.index === job.dest);
      // Slid out past it (or out of the pull): fly on (or back) from here.
      job.phase = "cruise";
      job.aim = -1;
      job.frames = 0;
    }
    // Cruising: a pull met on the way (a body the course could not keep clear of) is left as at the start.
    if (pull && pull.r2 < (WELL - 1) * (WELL - 1)) {
      if (job.tries >= ESCAPE_TRIES) return this.halt(holdText(pull.index));
      job.phase = pull.r2 <= 25 && pull.index !== 0 ? "capture" : "escape";
      job.frames = 0;
      job.band = -1;
      job.leave = pull.index;
      if (job.phase === "escape") job.tries++;
      return 0;
    }
    if (dest && (dest.x - at.x) ** 2 + (dest.y - at.y) ** 2 <= 25) {
      // Over the planet flown to: its own pull holds the ship; bring it into orbit.
      job.phase = "capture";
      job.frames = 0;
      return 0;
    }
    const target = dest ?? { x: at.x + want.x * 400, y: at.y + want.y * 400 };
    const way = courseRound(
      at,
      target,
      bodies.filter((b) => b.index !== job.dest),
    );
    const len = Math.hypot(way.x - at.x, way.y - at.y);
    if (len < 0.5) return 0;
    // Thrust goes where the ship's way differs from the way wanted (a full in-system speed, 256): the
    // ship slides for a long time after a turn, and steering by heading alone ran it into pulls.
    // Toward the planet flown to, slower as it nears, so that its pull can hold the ship.
    const pace = dest && way === dest ? Math.min(1, Math.max(0.25, len / 16)) : 1;
    const ex = ((way.x - at.x) / len) * pace - s16(ram, this.a.ram.VEL_X) / 256,
      ey = ((way.y - at.y) / len) * pace + s16(ram, this.a.ram.VEL_Y) / 256;
    const [dx, dy] = Math.hypot(ex, ey) < 0.25 ? [way.x - at.x, way.y - at.y] : [ex, ey];
    if (job.aim < 0 || offCourse(dx, dy, job.aim) > 0.75) job.aim = directionTo(dx, dy);
    if (job.frames % 60 === 0)
      this.say(
        job.to === "planet" ? `Flying to planet ${job.planet}. Any button stops it.` : "Flying out of the system. Any button stops it.",
      );
    const turn = turnToward(heading, job.aim);
    if (!turn) return BTN.Up;
    return turn | (nearAim(heading >> 3, job.aim) ? BTN.Up : 0);
  }

  /**
   * Into orbit round the planet whose pull holds the ship (or the planet flown to): coast until the
   * pull and the drag have nearly stopped it over the planet, then turn the heading into the other
   * half from the one the game noted ($FFADDC) at its last look; at its next look the ship is in orbit.
   */
  private captureFrame(ram: Uint8Array, job: Extract<Job, { kind: "fly" }>, heading: number, own: boolean): number {
    if (job.frames === 1)
      this.say(
        own
          ? `Bringing the ship into orbit round planet ${job.planet}. Any button stops it.`
          : "Held by a planet's pull: going into orbit to leave it. Any button stops it.",
      );
    if (job.frames > CAPTURE_FRAMES)
      return this.halt(
        own
          ? `the ship did not go into orbit round planet ${job.planet}`
          : "the ship is held by a planet's pull and did not go into orbit to leave it. Fly clear by hand, then ask again",
      );
    const speed = Math.abs(s16(ram, this.a.ram.VEL_X)) + Math.abs(s16(ram, this.a.ram.VEL_Y));
    if (speed > 48 && job.frames < 900) return 0;
    if (ram[this.a.ram.ORBIT_ARMED] !== 1) return 0;
    const south = (h: number) => h >= 32 && h < 96;
    const goal = south(u16(ram, this.a.ram.ORBIT_HEADING)) ? 0 : 8;
    return south(heading) === south(goal * 8) ? 0 : turnToward(heading, goal);
  }

  /** The way the flight wants to go from here, as a unit vector (x east, y north). */
  private wayOut(
    ram: Uint8Array,
    job: Extract<Job, { kind: "fly" }>,
    at: { x: number; y: number },
    bodies: { index: number; x: number; y: number }[],
  ): { x: number; y: number } {
    let dx: number, dy: number;
    if (job.to === "planet" && job.dest >= 0) [dx, dy] = [bodies[job.dest].x - at.x, bodies[job.dest].y - at.y];
    else if (job.to === "edge") [dx, dy] = [at.x - bodies[0].x, at.y - bodies[0].y];
    else [dx, dy] = [job.x - u16(ram, this.a.ram.SYSTEM_X), job.y - u16(ram, this.a.ram.SYSTEM_Y)];
    const len = Math.hypot(dx, dy);
    if (!len) {
      const a = ((u16(ram, this.a.ram.HEADING) >> 3) * Math.PI) / 8;
      return { x: Math.sin(a), y: Math.cos(a) };
    }
    return { x: dx / len, y: dy / len };
  }

  /** Steers for (job.x, job.y) in $FFA7D4's units: in hyperspace the galaxy's, in a system its table's. */
  private steer(ram: Uint8Array, job: Extract<Job, { kind: "fly" }>, hyper: boolean): number {
    const fuel = u16(ram, this.a.ram.FUEL);
    const dx = job.x - u16(ram, this.a.ram.COORD_X),
      dy = job.y - u16(ram, this.a.ram.COORD_Y);
    const far = Math.max(Math.abs(dx), Math.abs(dy));
    // In hyperspace the view ($FF8AA6) follows the ship only once it nears the screen's edge, so the
    // ship's place on screen counts too: without it a ship sliding across the middle looks at rest.
    const fine =
      `${u16(ram, this.a.ram.FINE_X)},${u16(ram, this.a.ram.FINE_Y)}` +
      (hyper ? `,${u16(ram, this.a.ram.SHIP_SCREEN_X)},${u16(ram, this.a.ram.SHIP_SCREEN_Y)}` : "");
    const moved = job.lastFine !== "" && fine !== job.lastFine;
    job.lastFine = fine;
    job.still = moved ? 0 : job.still + 1;
    const where = hyper ? `${job.x}, ${job.y}` : `planet ${job.planet}`;
    // The game lets A enter a system from the star's square and the squares west, north and
    // north-west of it ($00BFE4): ship x minus star x is 0 or -1, ship y minus star y 0 or 1.
    const atStar = hyper && job.star && (dx === 0 || dx === 1) && (dy === 0 || dy === -1);
    const enters = atStar && !!u16(ram, this.a.ram.STAR_HERE);
    // Ended only at rest; by a star the game's own flag may come up some frames after the ship stops.
    const settling = far === 0 || (atStar && !job.pulse);
    if (settling && job.still >= 20 && (enters || (far === 0 && (!atStar || job.still >= 120)))) {
      this.end(
        "done",
        !hyper
          ? `Over planet ${job.planet}.`
          : enters
            ? `Over the star at ${job.x}, ${job.y}: press A to enter the system.`
            : `Arrived at ${job.x}, ${job.y}.`,
      );
      return 0;
    }
    if (settling && (job.still < 20 || (atStar && job.still < 120))) return 0; // coasting to a stop, then waiting on the game
    if (hyper) {
      if (fuel <= FUEL_FLOOR) return this.halt("the fuel is nearly gone");
      if (fuel * 2 <= job.fuelStart && job.fuelStart - fuel > 5)
        return this.halt(`half the fuel is used (${(fuel / 10).toFixed(1)} left). Fly here again goes on`);
    }
    // Re-aim when the course has left the direction flown by more than three quarters of a step.
    if (job.aim < 0 || offCourse(dx, dy, job.aim) > 0.75) job.aim = directionTo(dx, dy);
    const turn = turnToward(u16(ram, this.a.ram.HEADING), job.aim);
    if (far >= 2) {
      job.stalled = moved ? 0 : job.stalled + 1;
      if (job.stalled > STALL_FRAMES) return this.halt("the ship does not move");
      if (job.frames % 60 === 0)
        this.say(`Flying to ${where}: ${far} to go${hyper ? `, fuel ${(fuel / 10).toFixed(1)}` : ""}. Any button stops it.`);
      // A small turn is made under way; a big one from rest. In hyperspace each frame of Up costs
      // the same fuel ($00A6F8), but a push past an axis's cap ($008026) is thrown away: so Up
      // only while one axis can still take its whole push.
      const push =
        !hyper ||
        roomToPush(
          u16(ram, this.a.ram.HEADING) >> 3,
          s16(ram, this.a.ram.VEL_X),
          s16(ram, this.a.ram.VEL_Y),
          u16(ram, this.a.ram.SPEED_CAP),
        );
      return turn ? turn | (nearAim(u16(ram, this.a.ram.HEADING) >> 3, job.aim) && moved && push ? BTN.Up : 0) : push ? BTN.Up : 0;
    }
    // Close by: short bursts, each coasted out, so that the ship stops on the place.
    if (turn) return turn;
    if (job.pulse > 0) {
      job.pulse--;
      return BTN.Up;
    }
    if (job.still >= 10) {
      if (++job.stalled > 40) return this.halt(`the ship does not reach ${hyper ? "the place" : where}`);
      job.pulse = PULSE_FRAMES;
    }
    return 0;
  }

  // ---- a walk along the starport corridor: Left or Right held until the crew is at the door, then Up into the room

  private doorFrame(ram: Uint8Array, job: Extract<Job, { kind: "door" }>): number {
    const { door } = job;
    job.frames++;
    if (job.phase === "inside") {
      // Up let go: the game draws the room.
      if (inRoom(ram, this.a)) {
        this.end("done", `In ${door.id === "trade" || door.id === "dock" ? "the " : ""}${door.label}.`);
        return 0;
      }
      if (++job.entering > ROOM_FRAMES) return this.halt(`${door.label} did not open`);
      return 0;
    }
    const place = corridorPlace(ram, this.a);
    if (job.phase === "enter") {
      // Up held until the corridor's loop has gone (the game has taken the door), then let go.
      if (place === null) {
        job.phase = "inside";
        job.entering = 0;
        return 0;
      }
      if (place !== door.x) return this.halt("the crew moved away from the door");
      if (++job.entering > PRESS_TIMEOUT) return this.halt(`the door of ${door.label} did not open`);
      return BTN.Up;
    }
    if (place === null)
      return this.halt(ram[this.a.ram.LOCATION_CLASS + 1] === 1 ? "the crew is no longer in the corridor" : "the game left the starport");
    if (place === door.x) {
      // Let go and watch a moment: the crew must stay at the door; then Up goes in.
      if (++job.settled < DOOR_SETTLE) return 0;
      job.phase = "enter";
      job.entering = 0;
      return BTN.Up;
    }
    job.settled = 0;
    job.still = place === job.last ? job.still + 1 : 0;
    job.last = place;
    if (job.still > WALK_STALL) return this.halt("the crew does not move");
    if (job.frames > WALK_FRAMES) return this.halt(`the crew did not reach ${door.label}`);
    return place < door.x ? BTN.Right : BTN.Left;
  }

  private say(text: string): void {
    this.text = text;
    this.version++;
  }

  private halt(why: string): number {
    this.end("stopped", `Stopped: ${why}.`);
    return 0;
  }

  private end(state: PilotState, text: string): void {
    this.job = null;
    this.state = state;
    this.text = text;
    this.version++;
  }
}

/** The table index of the body nearest to `at`. */
function nearestBody(bodies: readonly { index: number; x: number; y: number }[], at: { x: number; y: number }): number {
  let best = -1,
    d = Infinity;
  for (const b of bodies) {
    const r2 = (b.x - at.x) ** 2 + (b.y - at.y) ** 2;
    if (r2 < d) (d = r2), (best = b.index);
  }
  return best;
}

function holdText(index: number): string {
  return index === 0
    ? "the ship is held by the star's pull. Fly clear by hand, then ask again"
    : "the ship is held by a planet's pull and cannot get clear. Fly clear by hand, then ask again";
}

/** Where a flight begun inside a system starts: in orbit, held by a pull (too near a body for thrust to win, or at its edge), or free. */
function startPhase(ram: Uint8Array, dest: number, a: Addresses): "orbit" | "escape" | "capture" | "cruise" {
  if (ram[a.ram.IN_ORBIT] === 1) return "orbit";
  const pull = pullOf(systemTable(ram, a), { x: u16(ram, a.ram.COORD_X), y: u16(ram, a.ram.COORD_Y) }, dest);
  if (!pull) return "cruise";
  return pull.r2 <= 25 && pull.index !== 0 ? "capture" : "escape";
}
