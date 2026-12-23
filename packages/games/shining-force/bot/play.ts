// SPOILERS: this file follows a route through the game, after RPGClassics' chapter 1 walkthrough
// (shrines.rpgclassics.com/genesis/shiningforce/walkthrough1.shtml).
//
// Shining Force's bot: from power-on it follows that route to the start of Battle 1, pressing buttons
// only; it never writes the game's memory. It checks each step in work RAM (the leader's square,
// the members who joined, the coins, the battle's combatants) and can save the start of the game
// and the start of Battle 1 as states.
//
// Usage:
//   node packages/games/shining-force/bot/play.ts [--out <folder>]

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { CURRENT_GOLD, CURSOR_POSITION, FORCE_MEMBER_FLAGS, FORCE_MEMBERS_DATA, MAP_SPRITE_POSITION, readCombatants } from "../panels.ts";

const PRESS: Record<string, string> = { U: "Up", D: "Down", L: "Left", R: "Right" };
/** Ken, Luke, Tao, Lowe and Hans: the members the town scene of step 9 adds (bits of FORCE_MEMBER_FLAGS). */
const RECRUITS = (1 << 3) | (1 << 8) | (1 << 12) | (1 << 14) | (1 << 19);

export class Driver {
  readonly m: Genesis;
  constructor(m: Genesis) {
    this.m = m;
  }
  idle(frames: number): void {
    this.m.setButtons(0, 0);
    for (let i = 0; i < frames; i++) this.m.runFrame();
  }
  press(button: string, hold = 8, after = 50): void {
    this.m.setButtons(0, buttonMask(button));
    for (let i = 0; i < hold; i++) this.m.runFrame();
    this.idle(after);
  }
  /** The leader's square on a town map. */
  square(): [number, number] {
    return [this.m.ram[MAP_SPRITE_POSITION], this.m.ram[MAP_SPRITE_POSITION + 1]];
  }
  at(x: number, y: number): boolean {
    const [sx, sy] = this.square();
    return sx === x && sy === y;
  }
  /**
   * A text window is on screen. Over a town map plane A holds only the windows: about 56 cells
   * without one, about 300 with one (measured in Guardiana).
   */
  talking(): boolean {
    const v = this.m.vdp;
    const base = (v.reg[2] & 0x38) << 10;
    let n = 0;
    for (let i = 0; i < 64 * 32; i++) if (((v.vram[base + i * 2] << 8) | v.vram[base + i * 2 + 1]) & 0x7ff) n++;
    return n >= 150;
  }
  /** Waits up to `wait` frames for a window, then presses C until none shows. Returns the presses. */
  talk(wait = 120): number {
    let pages = 0;
    for (let i = 0; i < wait && !this.talking(); i++) this.idle(1);
    while (this.talking() && pages < 120) {
      this.press("C", 4, 30);
      pages++;
    }
    this.idle(30);
    return pages;
  }
  /** Reads every window through until none opens for two seconds. */
  talkAll(): number {
    let pages = 0;
    for (let k = this.talk(); k > 0; k = this.talk()) pages += k;
    return pages;
  }
  /** One square toward `d` (U, D, L, R): holds until the square changes (at most 40 frames), then lets the step finish. */
  step(d: string): boolean {
    const before = this.square().join();
    this.m.setButtons(0, buttonMask(PRESS[d]));
    for (let i = 0; i < 40 && this.square().join() === before; i++) this.m.runFrame();
    this.idle(40);
    return this.square().join() !== before;
  }
  /** A step that waits out a townsperson in the way: up to five tries a second apart. */
  stepPast(d: string): boolean {
    for (let i = 0; i < 5; i++) {
      if (this.step(d)) return true;
      this.idle(60);
    }
    return false;
  }
  /** A path such as "R2D6": each square in turn; false at the first that does not move. */
  walk(path: string): boolean {
    for (const [, d, n] of path.matchAll(/([UDLR])(\d*)/g)) for (let i = 0; i < Number(n || 1); i++) if (!this.stepPast(d)) return false;
    return true;
  }
  /** Holds `d` off the edge of a map section onto the next and waits out the fade. */
  cross(d: string): void {
    this.press(PRESS[d], 20, 150);
  }
  /** Steps `d` until the leader stands at row or column `to`, reading any talk on the way. */
  walkTo(d: string, to: number): boolean {
    const axis = d === "U" || d === "D" ? 1 : 0;
    for (let i = 0; i < 40 && this.square()[axis] !== to; i++) if (!this.step(d)) this.talkAll();
    return this.square()[axis] === to;
  }
  /** Faces up and talks to whoever stands there (C opens the menu, C again picks Talk). */
  talkUp(): number {
    this.press("Up", 3, 20);
    this.press("C", 4, 40);
    this.press("C", 4, 40);
    return this.talkAll();
  }
  gold(): number {
    const r = this.m.ram;
    return ((r[CURRENT_GOLD] << 24) | (r[CURRENT_GOLD + 1] << 16) | (r[CURRENT_GOLD + 2] << 8) | r[CURRENT_GOLD + 3]) >>> 0;
  }
  joined(): number {
    const r = this.m.ram;
    return (
      ((r[FORCE_MEMBER_FLAGS] << 24) | (r[FORCE_MEMBER_FLAGS + 1] << 16) | (r[FORCE_MEMBER_FLAGS + 2] << 8) | r[FORCE_MEMBER_FLAGS + 3]) >>>
      0
    );
  }
  heroName(): string {
    let s = "";
    for (let i = 0; i < 10 && this.m.ram[FORCE_MEMBERS_DATA + i]; i++) s += String.fromCharCode(this.m.ram[FORCE_MEMBERS_DATA + i]);
    return s;
  }
}

const check = (n: number, ok: boolean, d: Driver, what: string) => {
  if (!ok) throw new Error(`step ${n}: ${what} (leader at ${d.square().join(", ")}, joined ${d.joined().toString(16)}, coins ${d.gold()})`);
};

/** A battle with the six of the Force placed and the cursor on Max: the start of Battle 1. */
export function battleReady(ram: Uint8Array): boolean {
  const force = readCombatants(ram).filter((c) => !c.enemy);
  const max = force.find((c) => c.entity === 0);
  return force.length === 6 && !!max && ram[CURSOR_POSITION] === max.x && ram[CURSOR_POSITION + 1] === max.y;
}

/** Steps 1-3 of the route: power-on to the chapel courtyard. */
export function startGame(d: Driver): void {
  d.idle(600);
  for (let i = 0; i < 20; i++) d.press("Start");
  for (let i = 0; i < 60 && d.m.ram[FORCE_MEMBERS_DATA] === 0; i++) d.press("C");
  check(1, d.m.ram[FORCE_MEMBERS_DATA] !== 0, d, "the name screen did not open");
  d.idle(60);
  for (const b of ["Down", "Down", "Left"]) d.press(b, 3, 20);
  d.press("C", 3, 60);
  for (let i = 0; i < 40 && !d.at(6, 9); i++) d.press("C");
  check(2, d.heroName() === "Max", d, `the hero is called ${d.heroName()}`);
  d.talkAll();
  check(3, d.at(6, 9), d, "Max is not in the chapel courtyard");
}

/** Steps 4-11 of the route: the courtyard to the start of Battle 1. */
export function toBattle1(d: Driver, save?: (place: string) => void): void {
  check(4, d.walk("R1U6R1") && d.talkAll() > 0, d, "Lowe did not talk at the top of the stairs");
  check(5, d.walk("L1D3"), d, "the stairs down are blocked");
  for (let i = 0; i < 3; i++) {
    d.talk();
    d.step("D");
  }
  check(5, d.talkAll() > 0 && d.at(7, 9), d, "Varios did not talk on the stairs");
  check(6, d.walk("U6R1") && d.talkAll() > 0, d, "Lowe did not talk the second time");
  check(7, d.walk("R2D6R4D7R6U1R4U1R1U8R1") && d.at(26, 6), d, "the way to the north road is blocked");
  d.cross("U");
  check(7, d.walkTo("U", 14) && d.at(18, 14), d, "the castle road did not lead to the throne");
  save?.("throne");
  check(8, d.talkUp() > 0, d, "the king did not talk");
  check(9, d.walkTo("D", 34), d, "the castle road down is blocked");
  d.cross("D");
  check(9, d.at(26, 6), d, "Max is not back in town");
  for (let i = 0; i < 12 && (d.joined() & RECRUITS) !== RECRUITS; i++) if (!d.step("D")) d.talkAll();
  d.talkAll();
  check(9, (d.joined() & RECRUITS) === RECRUITS, d, "the five did not join");
  save?.("recruits");
  check(10, d.walkTo("U", 6), d, "the way back north is blocked");
  d.cross("U");
  check(10, d.walkTo("U", 14) && d.at(18, 14), d, "the castle road did not lead to the throne again");
  d.talkUp();
  check(10, d.gold() === 100, d, "the king gave no coins");
  check(11, d.walkTo("D", 34), d, "the castle road down is blocked");
  d.cross("D");
  check(11, d.walkTo("D", 16) && d.walk("R2D8R4D11") && d.at(32, 35), d, "the way to the south gate is blocked");
  save?.("gate");
  d.walk("U1R2D3");
  // Out of the gate the world map shows for a moment; going on south brings the battle.
  for (let i = 0; i < 10 && !battleReady(d.m.ram); i++) {
    d.press("Down", 20, 200);
    d.talkAll();
  }
  check(11, battleReady(d.m.ram), d, "Battle 1 did not start with Max's turn");
}

async function main(): Promise<void> {
  const outAt = process.argv.indexOf("--out");
  const out = outAt > 0 ? resolve(process.argv[outAt + 1]) : null;
  const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (!found) {
    console.error("No verified Shining Force ROM in the ROM folders.");
    process.exit(1);
  }
  const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
  const m = new Genesis(rom, { sound: true, battery: true, cartridge: readCartridge(rom, game.cartridge) });
  const d = new Driver(m);
  startGame(d);
  console.log(`start: ${d.heroName()} at ${d.square().join(", ")}, frame ${m.frame}`);
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "start.state"), encodeState(m.snapshot()));
  }
  toBattle1(d, (place) => {
    if (out) writeFileSync(join(out, place + ".state"), encodeState(m.snapshot()));
  });
  const units = readCombatants(m.ram);
  console.log(
    `Battle 1: ${units.filter((c) => !c.enemy).length} of the Force, ${units.filter((c) => c.enemy).length} enemies, coins ${d.gold()}, frame ${m.frame}`,
  );
  if (out) writeFileSync(join(out, "battle1.state"), encodeState(m.snapshot()));
  console.log("PASS: power-on to Battle 1");
}

if (process.argv[1]?.endsWith("play.ts")) await main();
