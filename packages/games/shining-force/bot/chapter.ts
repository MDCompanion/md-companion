// SPOILERS: follows Chapter 1 from the Ancients' Gate, after RPGClassics' walkthrough
// (shrines.rpgclassics.com/genesis/shiningforce/walkthrough1.shtml).
// node packages/games/shining-force/bot/chapter.ts [--out folder] [--attempt]
// Starts with the saved positions from play.ts. No Tweaks or memory edits.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { Driver } from "./play.ts";
import { COMBATANT_DATA, CURSOR_POSITION, CURRENT_GOLD, FORCE_MEMBERS_DATA, FORCE_ENTRY_SIZE, readCombatants } from "../panels.ts";

const file = findGames().find((g) => g.known.game.id === "shining-force" && g.identity.support === "supported");
if (!file) throw Error("Verified cartridge required");
const m = new Genesis(cartridgeImage(readFileSync(file.path)), { sound: true, battery: true });
const outIndex = process.argv.indexOf("--out");
const out = outIndex > 0 ? process.argv[outIndex + 1] : undefined;
const load = (name: string) => m.restore(decodeState(readFileSync(localPath("states/shining-force/" + name + ".state"))) as MachineState);
const r = m.ram;
const top = () => u32(r, m.cpu.r[15] & 65535);
const x = () => r[CURSOR_POSITION],
  y = () => r[CURSOR_POSITION + 1];
const stop = (name: string) => {
  const enemies = readCombatants(r).filter((u) => u.enemy).length;
  console.log(name, "frame", m.frame, "region", r[0x9c01], "cursor", x(), y(), "foes", enemies, "coins", u32(r, CURRENT_GOLD));
  if (out) writeFileSync(join(out, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
};
function run(n: number, button = "") {
  m.setButtons(0, button ? buttonMask(button) : 0);
  for (let i = 0; i < n; i++) m.runFrame();
}
function tap(button: string, n = 12) {
  run(2, button);
  run(n);
}
// Return addresses from the game's wait-for-input loops. Cursor movement
// and the attack selector share coordinates, but take different buttons.
const move = 0x9e42,
  menu = 0xc046,
  target = 0xa9b8,
  talk = 0x23ce;
function takeTurn(second = false) {
  const slot = r[0xb4c5],
    id = r[COMBATANT_DATA + slot * 16];
  const magic = id === 12 && r[FORCE_MEMBERS_DATA + FORCE_ENTRY_SIZE * id + 23] >= 2;
  const range = id === 19 ? 2 : 1,
    maxRange = id === 3 || magic ? 2 : range;
  const width = u16(r, 0xbc52),
    height = u16(r, 0xbc54);
  const units = readCombatants(r);
  const foes = units.filter((u) => u.enemy);
  // At the gate focus on the knight while keeping Max and Lowe behind
  // the fighting line. On the road follow the north side of the mountains.
  let best = Infinity,
    bx = x(),
    by = y(),
    attack = false;
  for (let i = 0; i < width * height; i++) {
    if (!(r[0xa4c0 + i] & 2)) continue;
    const a = i % width,
      b = Math.floor(i / width);
    if (units.some((u) => u.x === a && u.y === b && (u.enemy || u.entity !== id))) continue;
    for (const foe of foes) {
      const d = Math.abs(foe.x - a) + Math.abs(foe.y - b);
      const can = d >= range && d <= maxRange;
      if (!second && id === 0 && (b < 11 || foes.some((f) => Math.abs(f.x - a) + Math.abs(f.y - b) < 2))) continue;
      const [tx, ty] = [23, 13];
      const score = second
        ? (Math.abs(tx - a) + Math.abs(ty - b)) * 5 +
          (can ? -10 : 0) +
          (id === 0 ? foes.filter((f) => Math.abs(f.x - a) + Math.abs(f.y - b) < 2).length * 6 : 0)
        : (can ? -100 : 0) +
          Math.abs(d - maxRange) * 10 +
          (foe.entity === 0 ? -18 : 0) +
          Math.abs(a - 8) +
          Math.abs(b - 9) +
          (id === 14 && b < 10 ? 55 : 0);
      if (score < best) {
        best = score;
        bx = a;
        by = b;
        attack = can;
      }
    }
  }
  // The game marks intermediate squares with bit 0 and legal stops
  // with bit 1. Route the pad through those marks, including allies.
  const queue = [{ a: x(), b: y(), steps: [] as string[] }];
  const seen = new Set<number>();
  for (const { a, b, steps } of queue) {
    const index = a + b * width;
    if (a < 0 || b < 0 || a >= width || b >= height || seen.has(index) || !(r[0xa4c0 + index] & 1)) continue;
    seen.add(index);
    if (a === bx && b === by) {
      for (const dir of steps) {
        tap(dir, 10);
        for (let j = 0; j < 30 && top() !== move; j++) run(1);

        if (top() !== move) throw Error((second ? "Step 13" : "Step 12") + " movement " + top().toString(16));
      }
      break;
    }
    queue.push(
      { a, b: b - 1, steps: [...steps, "Up"] },
      { a: a + 1, b, steps: [...steps, "Right"] },
      { a: a - 1, b, steps: [...steps, "Left"] },
      { a, b: b + 1, steps: [...steps, "Down"] },
    );
  }
  if (x() !== bx || y() !== by) throw Error((second ? "Step 13" : "Step 12") + " no path");
  tap("C", 20);
  for (let j = 0; j < 90 && top() !== menu; j++) run(1);
  if (top() !== menu) throw Error((second ? "Step 13" : "Step 12") + " command " + top().toString(16));
  tap(attack ? (magic ? "Left" : "Up") : "Down");
  tap("C", 14);
  if (magic && attack) {
    run(20);
    tap("C", 18);
  }
}
function battle(second: boolean) {
  let idle = 0,
    turns = 0;
  while (idle++ < 3600 && turns < 32) {
    if (second && r[0x9c01] !== 0) {
      if (r[0x9c01] !== 4) throw Error("Step 13: unexpected region");
      run(300);
      stop("road-defeat");
      throw Error("Step 13: Max fell before reaching the western road");
    }
    if (!second && r[0x9c01] !== 1) throw Error("Step 12: left Gate before victory");
    if (top() === move) {
      if (!readCombatants(r).some((u) => u.enemy)) {
        if (second) throw Error("Step 13: now walk home");
        stop("gate-clear");
        if (x() !== 9 || y() !== 11) throw Error("Step 12: unexpected finish");
        run(3, "Left");
        run(26);
        run(120, "Down");
        run(200);
        if (r[0x9c01] !== 0 || r[0x9c03] !== 1) throw Error("Step 13: south exit");
        stop("battle2");
        return;
      }
      if (second && turns === 9) {
        if (x() !== 26 || y() !== 15) throw Error("Step 13: missed the north approach");
        stop("battle2-north");
        if (!process.argv.includes("--attempt")) return;
      }
      takeTurn(second);
      turns++;
      idle = 0;
    } else if (top() === talk || top() === target || top() === 0xc358 || top() === 0x124ec6) {
      tap("C");
    } else run(2);
  }
  throw Error("Step " + (second ? 13 : 12) + ": no progress");
}
load("gate");
if (!new Driver(m).walk("U1R2D3")) throw Error("Step 11: south gate");
run(90);
if (r[0x9c01] !== 6) throw Error("Step 11: march to the gate");
stop("march");
load("battle1");
battle(false);
battle(true);
console.log("Reached step 13, the north approach in Battle 2.");
