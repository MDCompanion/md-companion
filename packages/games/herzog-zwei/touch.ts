// Herzog Zwei by touch, by the console's buttons only: the jet flown to a tapped place, a unit
// lifted or dropped there, and a unit bought through the game's own order menu. Each frame the
// pilot or the buyer reads player 1's mech in work RAM and answers with the buttons to hold, as a
// player would; any press of the player's own stops it. Never writes the game's memory, so the
// game's speed, fuel and dangers stay as they are: there is no jump. Pure.
//
// How the game reads the pad (the public hz-engine port, docs/THIRD_PARTY.md: mech_update.c
// mech_buttons, mech_steer, order_menu.c order_menu_input, checked here on the running game): A as
// a robot takes off; A as a jet lifts the own unit under it, or else lands; A while carrying drops
// the unit (only on open ground: the game refuses elsewhere, silently). Held A as a jet over the
// own HQ or outpost collects a unit that is ready. C opens and closes the order menu; in it Up and
// Down pick the row (unit, order, radar), Left and Right step the unit or order through what this
// battlefield sells, and A buys (the money goes at once, the unit is built at the HQ over time).
// Every button acts on its press, so a held button is let go before it is pressed again.

import { buttonMask } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { MAP_NUMBER, MECHS, ORDER_NAMES, SIDE_UNITS, UNIT_LISTS, UNIT_SIZE, WORLD, unitName } from "./panels.ts";

const UP = buttonMask("Up"),
  DOWN = buttonMask("Down"),
  LEFT = buttonMask("Left"),
  RIGHT = buttonMask("Right"),
  A = buttonMask("A"),
  C = buttonMask("C");

// Player 1's mech record (the port's game.h, hz.sym).
const M = MECHS[0];
const FLAGS = 0x00;
const X = 0x10;
const Y = 0x12;
const SPEED = 0x25; // the low byte of mech_speed ($24), the part the steering changes
const FORM = 0x2c;
const ROW = 0x48;
const ROW_SHOWN = 0x49;
const TYPE = 0x4a;
const TYPE_SHOWN = 0x4b;
const ORDER = 0x4c;
const ORDER_SHOWN = 0x4d;
const PROD_STATE = 0x4f;
const MONEY = 0x54;
const MENU_OPEN = 0x40;
/** obj_size in a unit record. */
const UNIT_SIZE_AT = 0x0c;
const DESTROYED = 0x20;
/** mech_form: 0 robot, 1 jet, 2 jet carrying. */
const ROBOT = 0,
  CARRYING = 2;

/** ROM tables (hz.sym): UnitStats ($20 bytes a type: price +8, orders +$1E), UnitAvailByMap (a word a battlefield), OrderInfo ($10 an order: fee +$A). */
const UNIT_STATS = 0x5dc00;
const AVAIL_BY_MAP = 0x5de00;
const ORDER_INFO = 0x5de20;

/** The mech's middle is this far from its record's place (a 32-pixel sprite). */
const HALF = 16;
/** "Here": the mech's middle this close to the place, in pixels on each axis. */
export const NEAR = 24;
/** For a lift the jet's middle must be over the unit's (the game's reach is the unit's size less than 48 pixels). */
export const LIFT_NEAR = 10;
/** A direction is pressed when the place lies within this share of it (8 ways: about 22 degrees either side). */
const SLANT = 0.42;
/** A whole errand gives up after this many frames (30 seconds). */
const GIVE_UP = 1800;

const word = u16;

/**
 * Which errand has the pad, per machine (its work RAM): the picture's taps and the panels' each
 * have their own, and the newest wins, so two never steer at once.
 */
const claims = new WeakMap<Uint8Array, object>();
/** True while `who` may press: it claims the pad on its first frame after `ask`, and loses it to a newer one. */
function holds(ram: Uint8Array, who: object, fresh: boolean): boolean {
  if (fresh) claims.set(ram, who);
  return claims.get(ram) === who;
}

export type Errand = "fly" | "lift" | "drop";

/** The mech's middle in world pixels, its form, and whether it can be flown now. */
export function mech(ram: Uint8Array): { x: number; y: number; form: number; menu: boolean; destroyed: boolean } {
  return {
    x: word(ram, M + X) + HALF,
    y: word(ram, M + Y) + HALF,
    form: word(ram, M + FORM),
    menu: (ram[M + FLAGS] & MENU_OPEN) !== 0,
    destroyed: (ram[M + FLAGS] & DESTROYED) !== 0,
  };
}

/** The directions (8 ways) toward (dx, dy); 0 when within NEAR on both axes. */
export function toward(dx: number, dy: number, near = NEAR): number {
  if (Math.abs(dx) <= near && Math.abs(dy) <= near) return 0;
  const ax = Math.abs(dx),
    ay = Math.abs(dy);
  let b = 0;
  if (ax > ay * SLANT) b |= dx > 0 ? RIGHT : LEFT;
  if (ay > ax * SLANT) b |= dy > 0 ? DOWN : UP;
  return b;
}

/**
 * Where to fly the jet's middle to lift the nearest own unit on the ground within `reach` pixels of
 * (x, y), or null. The game lifts a unit whose place + 8 lies within the mech's place + (48 - the
 * unit's size) on both axes (the port's `liftable`): the middle of that window, for the mech's middle.
 */
export function liftPlace(ram: Uint8Array, x: number, y: number, reach = 40): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestD = reach * reach;
  for (let i = 0; i < SIDE_UNITS; i++) {
    const at = UNIT_LISTS[0] + i * UNIT_SIZE;
    // Active, not carried (game.h UNIT_ACTIVE $80, UNIT_CARRIED $08).
    if ((ram[at] & 0x88) !== 0x80) continue;
    const ux = word(ram, at + X) + 8,
      uy = word(ram, at + Y) + 8;
    const d = (ux - x) ** 2 + (uy - y) ** 2;
    if (d > bestD) continue;
    bestD = d;
    const lead = HALF - ((0x30 - ram[at + UNIT_SIZE_AT]) >> 1);
    best = { x: ux + lead, y: uy + lead };
  }
  return best;
}

/**
 * Flies player 1's jet to a place by the pad, then does the errand there: nothing ("fly"), A to
 * lift the own unit under it or collect one that is ready at an own base ("lift", held until the
 * jet carries it), or A to put down what it carries ("drop"). `pad` is called once a frame.
 */
export class Pilot {
  busy = false;
  note = "";
  errand: Errand = "fly";
  goal = { x: 0, y: 0 };
  /** How close counts as there: a unit is lifted only from just over it. */
  private near = NEAR;
  private phase: "takeoff" | "fly" | "settle" | "release" | "act" | "check" = "fly";
  private frames = 0;
  private step = 0;
  private fresh = false;

  /** A new errand to world place (x, y); the last one is dropped. */
  ask(errand: Errand, x: number, y: number): void {
    this.errand = errand;
    this.goal = { x: Math.max(0, Math.min(WORLD - 1, Math.round(x))), y: Math.max(0, Math.min(WORLD - 1, Math.round(y))) };
    this.near = errand === "lift" ? LIFT_NEAR : NEAR;
    this.busy = true;
    this.note = "";
    this.phase = "fly";
    this.frames = 0;
    this.step = 0;
    this.fresh = true;
  }

  cancel(note = ""): void {
    if (this.busy && note) this.note = note;
    this.busy = false;
  }

  private done(note: string): number {
    this.busy = false;
    this.note = note;
    return 0;
  }

  /** The buttons for this frame; `held` is the player's own (any press stops the errand). */
  pad(ram: Uint8Array, held: { any: boolean }): number {
    if (!this.busy) return 0;
    const mine = holds(ram, this, this.fresh);
    this.fresh = false;
    if (!mine) return this.done("");
    if (held.any) return this.done("Stopped: the pad has the jet.");
    const me = mech(ram);
    if (me.destroyed) return this.done("Stopped: your mech is down.");
    if (me.menu) return this.done("Stopped: the order menu is open.");
    if (++this.frames > GIVE_UP) return this.done("Could not get there in 30 seconds.");
    const dx = this.goal.x - me.x,
      dy = this.goal.y - me.y;
    switch (this.phase) {
      case "takeoff":
        // A as a robot takes off; let go once the form has changed, or press again after a pause.
        if (me.form !== ROBOT) {
          this.phase = "fly";
          return 0;
        }
        if (++this.step > 90) return this.done("The robot cannot take off here.");
        return this.step % 20 < 4 ? A : 0;
      case "fly": {
        if (me.form === ROBOT) {
          this.phase = "takeoff";
          this.step = 0;
          return 0;
        }
        const dirs = toward(dx, dy, this.near);
        if (dirs) return dirs;
        this.phase = "settle";
        this.step = 0;
        return 0;
      }
      case "settle":
        // No direction: the jet slows by 4 a frame. Once still, back to flying if it drifted off.
        if (ram[M + SPEED] !== 0 && ++this.step < 120) return 0;
        if (toward(dx, dy, this.near)) {
          this.phase = "fly";
          return 0;
        }
        if (this.errand === "fly") return this.done("");
        if (this.errand === "drop" && me.form !== CARRYING) return this.done("The jet carries nothing to drop.");
        if (this.errand === "lift" && me.form === CARRYING) return this.done("The jet already carries a unit.");
        this.phase = "act";
        this.step = 0;
        return 0;
      case "act":
        // A held until the game shows it took it (collecting at a base needs it held).
        this.step++;
        if (this.errand === "lift" ? me.form === CARRYING : me.form !== CARRYING) {
          this.phase = "release";
          this.step = 0;
          return 0;
        }
        if (this.step > (this.errand === "lift" ? 150 : 10)) {
          this.phase = "check";
          this.step = 0;
          return 0;
        }
        return A;
      case "release":
        return this.done(this.errand === "lift" ? "Lifted." : "Put down.");
      case "check":
        if (this.errand === "drop") return this.done("The game will not put it down there: try open ground.");
        return this.done(me.form === ROBOT ? "Nothing of yours to lift there: the jet landed." : "Nothing of yours to lift there.");
    }
  }
}

/** What this battlefield's order menu sells, read from the ROM's tables (hz.sym; prices as the menu shows them, in G). */
export interface ShopItem {
  type: number;
  name: string;
  price: number;
  orders: { order: number; name: string; fee: number }[];
}

export function shop(rom: Uint8Array, map: number): ShopItem[] {
  if (rom.length < ORDER_INFO + 0x100) return [];
  const avail = word(rom, AVAIL_BY_MAP + (map & 7) * 2);
  const out: ShopItem[] = [];
  for (let type = 0; type < 16; type++) {
    if (!(avail & (1 << type))) continue;
    const at = UNIT_STATS + type * 0x20;
    const mask = word(rom, at + 0x1e);
    const orders: ShopItem["orders"] = [];
    for (let o = 0; o < 16; o++)
      if (mask & (1 << o))
        orders.push({ order: o, name: ORDER_NAMES[o] ?? `order ${o}`, fee: word(rom, ORDER_INFO + o * 0x10 + 0x0a) * 10 });
    out.push({ type, name: unitName(type), price: word(rom, at + 8) * 10, orders });
  }
  return out;
}

/** The battlefield's number, for `shop`. */
export function mapNumber(ram: Uint8Array): number {
  return word(ram, MAP_NUMBER);
}

/**
 * Buys a unit with an order through the order menu, by the pad: C to open it, Up or Down to the
 * unit row, Right until the unit is the one asked for, Down, Right until the order is, A, then C
 * to close it. Each press is let go and the menu read again before the next. A unit or order the
 * menu never comes round to is refused by name.
 */
export class Buyer {
  busy = false;
  note = "";
  private type = 0;
  private order = 0;
  private label = "";
  private gap = 0;
  private presses = 0;
  private money = 0;
  private fresh = false;
  private phase: "open" | "row0" | "type" | "row1" | "order" | "buy" | "close" = "open";

  ask(type: number, order: number): void {
    this.type = type;
    this.order = order;
    this.label = `${unitName(type)} (${ORDER_NAMES[order] ?? `order ${order}`})`;
    this.busy = true;
    this.note = "";
    this.phase = "open";
    this.gap = 0;
    this.presses = 0;
    this.fresh = true;
  }

  cancel(note = ""): void {
    if (this.busy && note) this.note = note;
    this.busy = false;
  }

  private finish(note: string, ram: Uint8Array): number {
    this.note = note;
    this.phase = "close";
    this.presses = 0;
    return this.pad(ram, { any: false });
  }

  pad(ram: Uint8Array, held: { any: boolean }): number {
    if (!this.busy) return 0;
    const mine = holds(ram, this, this.fresh);
    this.fresh = false;
    if (!mine) {
      this.busy = false;
      return 0;
    }
    if (held.any) {
      this.busy = false;
      this.note = "Stopped: the pad has the menu.";
      return 0;
    }
    if (ram[M + FLAGS] & DESTROYED) {
      this.busy = false;
      this.note = "Stopped: your mech is down.";
      return 0;
    }
    // A button is let go for a few frames between presses, so each one is a new press.
    if (this.gap > 0) {
      this.gap--;
      return 0;
    }
    const open = (ram[M + FLAGS] & MENU_OPEN) !== 0;
    // The menu has caught up with the last change (OrderMenu_Settle copies these).
    const settled = ram[M + ROW] === ram[M + ROW_SHOWN] && ram[M + TYPE] === ram[M + TYPE_SHOWN] && ram[M + ORDER] === ram[M + ORDER_SHOWN];
    const press = (b: number): number => {
      this.gap = 6;
      if (++this.presses > 40) {
        this.busy = false;
        this.note = "The order menu did not answer.";
        return 0;
      }
      return b;
    };
    switch (this.phase) {
      case "open":
        if (word(ram, M + FORM) === CARRYING) {
          this.busy = false;
          this.note = "Put down the unit you carry first: the menu then re-orders it instead.";
          return 0;
        }
        if (open && settled) {
          this.phase = "row0";
          this.presses = 0;
          return 0;
        }
        return open ? 0 : press(C);
      case "row0":
        if (!settled) return 0;
        if (ram[M + ROW] === 0) {
          this.phase = "type";
          this.presses = 0;
          return 0;
        }
        return press(ram[M + ROW] === 1 ? UP : DOWN);
      case "type":
        if (!settled) return 0;
        if (ram[M + TYPE] === this.type) {
          this.phase = "row1";
          this.presses = 0;
          return 0;
        }
        if (this.presses >= 16) return this.finish(`This battlefield does not sell the ${unitName(this.type)}.`, ram);
        return press(RIGHT);
      case "row1":
        if (!settled) return 0;
        if (ram[M + ROW] === 1) {
          this.phase = "order";
          this.presses = 0;
          return 0;
        }
        return press(DOWN);
      case "order":
        if (!settled) return 0;
        if (ram[M + ORDER] === this.order) {
          this.phase = "buy";
          this.presses = 0;
          this.money = word(ram, M + MONEY);
          return press(A);
        }
        if (this.presses >= 16) return this.finish(`The ${unitName(this.type)} does not take that order.`, ram);
        return press(RIGHT);
      case "buy": {
        // Bought when the HQ starts building; refused when it is busy or the money is short.
        const state = ram[M + PROD_STATE];
        if (state === 1 && word(ram, M + MONEY) < this.money) return this.finish(`Bought: ${this.label}.`, ram);
        if (state === 0xff) return this.finish(`Not enough money for ${this.label}: the HQ builds it once there is.`, ram);
        return this.finish(
          state === 2
            ? "Your HQ has a unit ready: collect it first."
            : state === 1
              ? "Your HQ is still building."
              : `Not bought: ${this.label}.`,
          ram,
        );
      }
      case "close":
        if (!open) {
          this.busy = false;
          return 0;
        }
        return press(C);
    }
  }
}
