// Spoilers. Run with --out <folder> only to remake saved positions for checks.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { inBattle, readViews } from "../panels.ts";

export class Driver {
  readonly m: Genesis;
  constructor(m: Genesis) {
    this.m = m;
  }
  idle(frames: number): void {
    this.m.setButtons(0, 0);
    for (let i = 0; i < frames; i++) this.m.runFrame();
  }
  press(button: string, hold = 5, after = 40): void {
    this.m.setButtons(0, buttonMask(button));
    for (let i = 0; i < hold; i++) this.m.runFrame();
    this.idle(after);
  }
  /** Runs (pressing nothing) until `done` or `frames` pass; true when done. */
  until(done: () => boolean, frames: number): boolean {
    for (let i = 0; i < frames && !done(); i++) this.idle(1);
    return done();
  }
}

/**
 * Power-on to a one-player battle: Start through the title to the configuration screen (its
 * defaults are one player against the computer, wide display), then A to start and through the
 * map's briefing. Measured: the battle starts about frame 3,450. Throws when it does not.
 */
export function startBattle(d: Driver): void {
  d.idle(400);
  // Title, then the menus up to the configuration screen (START highlighted).
  for (let i = 0; i < 5; i++) d.press("Start", 5, 295);
  d.idle(700);
  // An A here is read but does nothing (the reason is not known); four more start the battle.
  for (let i = 0; i < 4 && !inBattle(d.m.ram); i++) d.press("A", 5, 295);
  if (!d.until(() => inBattle(d.m.ram), 600)) throw new Error(`no battle by frame ${d.m.frame}`);
}

/** Buys the menu's first unit with its first order at the HQ the jet starts beside, waits for it, and lifts it. Throws naming the step that failed. */
function buyAndLift(d: Driver): void {
  const side = () => readViews(d.m.ram).sides![0];
  // C opens the order menu; A buys what it shows (money goes at once); C closes it.
  d.press("C", 5, 60);
  d.press("A", 5, 60);
  d.press("C", 5, 60);
  if (side().production !== "building") throw new Error(`step buy: production is ${side().production}`);
  if (!d.until(() => side().production === "ready", 60 * 60)) throw new Error("step wait: the unit was not built in a minute");
  // Held A as a jet over the own HQ collects the unit (Outpost_PickUpProduct).
  d.m.setButtons(0, buttonMask("A"));
  for (let i = 0; i < 120 && !readViews(d.m.ram).carried; i++) d.m.runFrame();
  d.idle(30);
  if (!readViews(d.m.ram).carried) throw new Error("step lift: the jet carries nothing");
}

if (import.meta.main) {
  const at = process.argv.indexOf("--out");
  const out = at > 0 && process.argv[at + 1];
  if (!out) throw Error("Pass --out <folder> for the test positions");
  mkdirSync(out, { recursive: true });
  const file = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
  if (!file) throw new Error("no Herzog Zwei ROM (US/Europe) found");
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(file))), { sound: true });
  const d = new Driver(m);
  startBattle(d);
  const save = (name: string) => writeFileSync(join(out, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
  save("battle-start");
  buyAndLift(d);
  save("carrying");
  // Two minutes on, the computer has bought units and taken outposts.
  d.idle(2 * 60 * 60);
  const later = readViews(m.ram);
  if (!later.on) throw new Error("step wait: the battle ended");
  save("mid-battle");
}
