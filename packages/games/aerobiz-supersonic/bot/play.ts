// Spoilers. Run with --out <folder> only to remake saved positions for checks.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { screenText } from "../screen.ts";

/** The command screen's date row: " APR.1955". */
const COMMAND_DATE = /^ (JAN|APR|JUL|OCT)\.(\d{4})$/m;

class Driver {
  readonly m: Genesis;
  constructor(m: Genesis) {
    this.m = m;
  }
  text(): string {
    return screenText(this.m.vdp);
  }
  idle(frames: number): void {
    this.m.setButtons(0, 0);
    for (let i = 0; i < frames; i++) this.m.runFrame();
  }
  press(button: string, hold = 10, after = 50): void {
    this.m.setButtons(0, buttonMask(button));
    for (let i = 0; i < hold; i++) this.m.runFrame();
    this.idle(after);
  }
  /** Wait (pressing `button` once a second, or nothing for ""; "Start|C" takes turns) until the text matches; false after `seconds`. */
  until(pattern: RegExp, button = "", seconds = 120): boolean {
    for (let s = 0; s < seconds; s++) {
      if (pattern.test(this.text())) return true;
      if (button) this.press(button.split("|")[s % button.split("|").length], 10, 50);
      else this.idle(60);
    }
    return pattern.test(this.text());
  }
}

/** The command screen's date, or null when another screen shows. */
export function commandDate(text: string): string | null {
  const m = COMMAND_DATE.exec(text);
  return m ? `${m[1]}.${m[2]}` : null;
}

/** Start the first scenario and stop at the first command screen. */
function startGame(d: Driver): void {
  const step = (n: number, ok: boolean) => {
    if (!ok) throw new Error(`step ${n}: unexpected screen:\n${d.text()}`);
  };
  step(1, d.until(/Choose a scenario\./, "Start|C", 300));
  d.idle(60);
  d.press("C");
  step(2, d.until(/Is this scenario OK\?/));
  d.idle(60);
  d.press("C");
  step(3, d.until(/Choose skill level\./));
  d.idle(60);
  d.press("C");
  step(4, d.until(/How many people will\s+play\?/));
  d.idle(60);
  d.press("C");
  step(5, d.until(/Choose a region for\s+player 1's home base\./));
  d.idle(60);
  d.press("C");
  step(6, d.until(/Choose a city for\s+player 1's home base\./));
  d.idle(60);
  d.press("C", 10, 150);
  d.press("Up", 14, 10);
  d.press("Right", 5, 10);
  d.press("C", 10, 150);
  step(6, d.until(/Is Rome OK\?/));
  d.press("C");
  step(7, d.until(/Customize each\s+company's name\?/));
  d.idle(120);
  d.press("Right", 10, 30);
  d.press("C");
  step(8, d.until(/We're ready to begin\./));
  d.idle(120);
  d.press("C");
  // The map at the start of the turn wants a longer press than the menus.
  let seen = false;
  for (let s = 0; s < 300 && !seen; s++) {
    seen = commandDate(d.text()) !== null;
    if (!seen) d.press("C", 20, 40);
  }
  step(9, seen);
}

/** Steps 10-11: end the turn and play through the computer airlines' turns and the reports. */
function passTurn(d: Driver): string {
  const before = commandDate(d.text());
  d.press("Down", 8, 20);
  for (let i = 0; i < 5; i++) d.press("Right", 8, 20);
  d.press("C", 10, 100);
  for (let s = 0; s < 400; s++) {
    const text = d.text();
    const date = commandDate(text);
    if (date && date !== before) return date;
    if (/Quarterly Report|Regional Rankings/.test(text)) d.press("B", 10, 100);
    else d.press("C", 20, 40);
  }
  throw new Error(`step 11: no new turn after ${before}:\n${d.text()}`);
}

if (import.meta.main) {
  const at = process.argv.indexOf("--out");
  const out = at > 0 && process.argv[at + 1];
  if (!out) throw Error("Pass --out <folder> for the test positions");
  mkdirSync(out, { recursive: true });
  const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (!found) throw Error("No verified Aerobiz Supersonic ROM");
  const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
  const m = new Genesis(rom, { sound: true, battery: true, cartridge: readCartridge(rom, game.cartridge) });
  const d = new Driver(m);
  startGame(d);
  const first = encodeState(m.snapshot());
  // Check that this command screen can advance before keeping the position.
  if (passTurn(d) !== "JUL.1955") throw Error("Unexpected quarter after the first turn");
  writeFileSync(join(out, "first-turn.state"), first, { flag: "wx" });
}
