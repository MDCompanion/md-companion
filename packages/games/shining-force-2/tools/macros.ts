// Steps for play.ts that look at the game's memory to decide which buttons to press (walk to a
// square, press through a conversation). They only ever press buttons, and every press is
// recorded, so what they did can be replayed as a plain button script.

import type { Genesis } from "../../../machine/src/genesis.ts";
import { MAP_BLOCKS, UNITS_PER_BLOCK, layoutWord } from "../map.ts";
import { chainText, stackChain } from "../stack.ts";
import type { Session } from "./harness.ts";
import { hex, u16, u8 } from "./harness.ts";

const ENTITIES = 0xa902;
const DIALOGUE_WINDOW = 0xaf6c;
const MAP_INDEX = 0xf711;

export const chainOf = (m: Genesis) => stackChain(m.ram, m.rom, m.cpu.r[15]);

/** The leader's square, or null while between squares. */
function leaderSquare(m: Genesis): { x: number; y: number } | null {
  const x = u16(m, ENTITIES);
  const y = u16(m, ENTITIES + 2);
  if (x % UNITS_PER_BLOCK || y % UNITS_PER_BLOCK) return null;
  return { x: x / UNITS_PER_BLOCK, y: y / UNITS_PER_BLOCK };
}

/** Squares other entities stand on (they block the way). */
function occupied(m: Genesis): Set<number> {
  const set = new Set<number>();
  for (let e = 1; e < 48; e++) {
    const a = ENTITIES + e * 32;
    const x = Math.round(u16(m, a) / UNITS_PER_BLOCK);
    const y = Math.round(u16(m, a + 2) / UNITS_PER_BLOCK);
    if (x < MAP_BLOCKS && y < MAP_BLOCKS) set.add(y * MAP_BLOCKS + x);
  }
  return set;
}

/** Shortest way over squares the layout allows, as a list of directions; null if there is none. */
function route(m: Genesis, from: { x: number; y: number }, to: { x: number; y: number }, avoid: Set<number>): string[] | null {
  const open = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < MAP_BLOCKS && y < MAP_BLOCKS && (layoutWord(m.ram, x, y) & 0xc000) !== 0xc000;
  const key = (x: number, y: number) => y * MAP_BLOCKS + x;
  const prev = new Map<number, { from: number; dir: string }>();
  const queue = [key(from.x, from.y)];
  prev.set(queue[0], { from: -1, dir: "" });
  const moves: [string, number, number][] = [
    ["Up", 0, -1],
    ["Down", 0, 1],
    ["Left", -1, 0],
    ["Right", 1, 0],
  ];
  while (queue.length) {
    const at = queue.shift()!;
    const x = at % MAP_BLOCKS;
    const y = Math.floor(at / MAP_BLOCKS);
    if (x === to.x && y === to.y) {
      const dirs: string[] = [];
      for (let k = at; prev.get(k)!.from >= 0; k = prev.get(k)!.from) dirs.unshift(prev.get(k)!.dir);
      return dirs;
    }
    for (const [dir, dx, dy0] of moves) {
      // Stairs: on a square of class $8000 Left and Right go along a "/" (right is up), on one
      // of class $4000 along a "\", when the next square on that slope is stairs of the same class.
      let dy = dy0;
      const cls = layoutWord(m.ram, x, y) & 0xc000;
      if (dx !== 0 && (cls === 0x8000 || cls === 0x4000)) {
        const slope = cls === 0x8000 ? -dx : dx;
        if (
          x + dx >= 0 &&
          x + dx < MAP_BLOCKS &&
          y + slope >= 0 &&
          y + slope < MAP_BLOCKS &&
          (layoutWord(m.ram, x + dx, y + slope) & 0xc000) === cls
        )
          dy = slope;
      }
      const nx = x + dx;
      const ny = y + dy;
      const k = key(nx, ny);
      if (prev.has(k) || !open(nx, ny)) continue;
      if (avoid.has(k) && !(nx === to.x && ny === to.y)) continue;
      prev.set(k, { from: at, dir });
      queue.push(k);
    }
  }
  return null;
}

/** Holds one direction until the leader stands on the next square (or a limit passes). */
function stepOne(session: Session, dir: string, limit = 40): boolean {
  const m = session.machine;
  const start = leaderSquare(m);
  const map = u8(m, MAP_INDEX);
  const at = m.frame;
  let frames = 0;
  let moved = false;
  m.setButtons(0, 0);
  // Hold only until the step has begun: a step once begun finishes by itself, and a direction
  // still held when it ends would begin another.
  while (frames < limit && !moved) {
    session.runRaw(dir);
    frames++;
    if (u8(m, MAP_INDEX) !== map) break;
    const now = leaderSquare(m);
    if (!now || (start && (now.x !== start.x || now.y !== start.y))) moved = true;
  }
  session.note(at, frames, dir);
  for (let i = 0; i < 40 && !leaderSquare(m); i++) session.run(1);
  return moved;
}

export const MACROS: Record<string, (session: Session, args: string[]) => string | undefined> = {
  /** walk:x,y  to that square by the shortest open way; stops if the map changes or the way is blocked. */
  walk(session, args) {
    const m = session.machine;
    const [tx, ty] = args[0].split(",").map(Number);
    const map = u8(m, MAP_INDEX);
    let stuck = 0;
    for (let tries = 0; tries < 200; tries++) {
      const here = leaderSquare(m);
      if (!here) {
        session.run(1);
        continue;
      }
      if (here.x === tx && here.y === ty) return `at ${tx},${ty}`;
      const dirs = route(m, here, { x: tx, y: ty }, occupied(m)) ?? route(m, here, { x: tx, y: ty }, new Set());
      if (!dirs || !dirs.length) return `no way from ${here.x},${here.y} to ${tx},${ty}`;
      const before = here;
      if (!stepOne(session, dirs[0], 14) && ++stuck >= 3) return `blocked at ${here.x},${here.y} going ${dirs[0]}`;
      if (u8(m, MAP_INDEX) !== map) return `map changed to ${u8(m, MAP_INDEX)}`;
      const after = leaderSquare(m);
      if (after && (Math.abs(after.x - before.x) > 1 || Math.abs(after.y - before.y) > 1)) return `moved to ${after.x},${after.y} (a warp)`;
      if (u16(m, DIALOGUE_WINDOW) !== 0) return `a text window opened at ${after ? `${after.x},${after.y}` : "?"}`;
    }
    const here = leaderSquare(m);
    return `gave up at ${here ? `${here.x},${here.y}` : "between squares"}`;
  },

  /** talk:e  walks next to entity number e, faces it, presses C and presses through what is said. */
  talk(session, args) {
    const m = session.machine;
    const e = Number(args[0]);
    for (let tries = 0; tries < 6; tries++) {
      const a = ENTITIES + e * 32;
      const ex = Math.round(u16(m, a) / UNITS_PER_BLOCK);
      const ey = Math.round(u16(m, a + 2) / UNITS_PER_BLOCK);
      const here = leaderSquare(m);
      if (!here) {
        session.run(4);
        continue;
      }
      const sides: [number, number, string][] = [
        [0, 1, "Up"],
        [0, -1, "Down"],
        [-1, 0, "Right"],
        [1, 0, "Left"],
        [0, 2, "Up"],
        [0, -2, "Down"],
        [-2, 0, "Right"],
        [2, 0, "Left"],
      ];
      let best: { x: number; y: number; face: string; length: number } | null = null;
      for (const [dx, dy, face] of sides) {
        const x = ex + dx;
        const y = ey + dy;
        // Two squares away only works across a counter or table: the square between must be closed.
        if (Math.abs(dx) + Math.abs(dy) === 2 && (layoutWord(m.ram, ex + dx / 2, ey + dy / 2) & 0xc000) !== 0xc000) continue;
        const dirs = here.x === x && here.y === y ? [] : route(m, here, { x, y }, occupied(m));
        if (dirs && (!best || dirs.length < best.length)) best = { x, y, face, length: dirs.length };
      }
      if (!best) return `no way to entity ${e} at ${ex},${ey}`;
      const said = MACROS.walk(session, [`${best.x},${best.y}`]);
      const now = leaderSquare(m);
      if (!now || now.x !== best.x || now.y !== best.y) return `stopped on the way: ${said}`;
      // The entity may have wandered off meanwhile.
      if (Math.round(u16(m, a) / UNITS_PER_BLOCK) !== ex || Math.round(u16(m, a + 2) / UNITS_PER_BLOCK) !== ey) continue;
      session.run(3, best.face);
      session.run(8);
      session.run(3, "C");
      session.run(30);
      if (u16(m, DIALOGUE_WINDOW) === 0) {
        if (chainText(chainOf(m)).split(">").length > 3) {
          // Something other than talk opened (the menu): back out and try again.
          session.run(3, "B");
          session.run(30);
        }
        continue;
      }
      return `entity ${e} at ${ex},${ey} from ${best.x},${best.y}: ${MACROS.text(session, ["C", "200"])}`;
    }
    return `could not talk to entity ${e}`;
  },

  /** text[:button[:quiet]]  presses the button whenever a text window is open, until none has been open for `quiet` frames. */
  text(session, args) {
    const m = session.machine;
    const button = args[0] || "C";
    const quiet = Number(args[1] ?? 90);
    let idle = 0;
    let presses = 0;
    const start = m.frame;
    // A press is given only while the text routine itself waits for a button (its wait loops lie
    // between $6400 and $6600) or a yes/no choice is up, so that no press is left over to open
    // the menu when the conversation ends.
    const tails = new Set<string>();
    let still = 0;
    let lastKey = "";
    while (idle < quiet && m.frame - start < 20000) {
      const chain = chainOf(m);
      const tail = chain.length ? chain[chain.length - 1] : 0;
      const waiting = (tail >= 0x6400 && tail < 0x6600) || chain.some((v) => v >= YES_NO[0] && v < YES_NO[1]);
      if (u16(m, DIALOGUE_WINDOW) !== 0 || waiting) idle = 0;
      else idle++;
      // Some messages (a jingle playing) wait for a button in a routine of their own: when the
      // window has been open with nothing moving for a second and a half, press once.
      const key = chainText(chain);
      still = key === lastKey && u16(m, DIALOGUE_WINDOW) !== 0 && u8(m, 0xb083) === 0 ? still + 1 : 0;
      lastKey = key;
      if (waiting || still > 90) {
        still = 0;
        session.run(3, button);
        session.run(5);
        presses++;
      } else {
        if (u16(m, DIALOGUE_WINDOW) !== 0 && u8(m, 0xb083) === 0) tails.add(chainText(chain.slice(-3)));
        session.run(1);
      }
    }
    return `${presses} presses, ${m.frame - start} frames${tails.size ? `; open but not typing at ${[...tails].slice(0, 6).join(" | ")}` : ""}`;
  },

  /** idle:max  runs with nothing held until the stack chain has stayed the same for 30 frames. */
  idle(session, args) {
    const m = session.machine;
    const max = Number(args[0] ?? 3000);
    let last = "";
    let same = 0;
    const start = m.frame;
    while (same < 30 && m.frame - start < max) {
      session.run(1);
      const now = chainText(chainOf(m)) + "/" + u16(m, DIALOGUE_WINDOW);
      same = now === last ? same + 1 : 0;
      last = now;
    }
    return `${m.frame - start} frames, chain ${last}`;
  },

  /** info  structural facts about the moment (numbers only). */
  info(session) {
    const m = session.machine;
    const here = leaderSquare(m);
    return `map ${u8(m, MAP_INDEX)} battle ${hex(u8(m, 0xf712), 2)} leader ${here ? `${here.x},${here.y}` : `${(u16(m, ENTITIES) / UNITS_PER_BLOCK).toFixed(2)},${(u16(m, ENTITIES + 2) / UNITS_PER_BLOCK).toFixed(2)}`} facing ${u8(m, ENTITIES + 16)} window ${u16(m, DIALOGUE_WINDOW)} typing ${u8(m, 0xb083)} money ${u16(m, 0xf602)} pc ${hex(m.cpu.pc, 6)} chain ${chainText(chainOf(m))}`;
  },
};

/** Where the yes/no choice waits. */
const YES_NO: [number, number] = [0x015300, 0x015500];

/** watch:N  runs N idle frames and prints each change of the stack chain with the battle's turn position. */
MACROS.watch = (session, args) => {
  const m = session.machine;
  let last = "";
  const out: string[] = [];
  for (let i = 0; i < Number(args[0] ?? 300); i++) {
    session.run(1);
    const now = `${chainText(chainOf(m))} turn ${u16(m, 0xf79a)} win ${u16(m, DIALOGUE_WINDOW)}`;
    if (now !== last) out.push(`${m.frame} ${now}`);
    last = now;
  }
  return "\n" + out.slice(0, Number(args[1] ?? 60)).join("\n");
};

/** grid[:radius[:x,y]]  the layout round the leader (or round x,y) as text: `.` open, `#` closed,
 *  `/` and `\` stairs, a hex digit for a square with type bits (`$3C00` >> 10), `@` the leader,
 *  `e` another entity; then the entities' numbers and squares. Structure only, no picture. */
MACROS.grid = (session, args) => {
  const m = session.machine;
  const r = Number(args[0] ?? 12);
  const lx = Math.round(u16(m, ENTITIES) / UNITS_PER_BLOCK);
  const ly = Math.round(u16(m, ENTITIES + 2) / UNITS_PER_BLOCK);
  const at = new Map<number, number>();
  const [cx, cy] = args[1] ? args[1].split(",").map(Number) : [lx, ly];
  for (let e = 1; e < 48; e++) {
    const a = ENTITIES + e * 32;
    const x = Math.round(u16(m, a) / UNITS_PER_BLOCK);
    const y = Math.round(u16(m, a + 2) / UNITS_PER_BLOCK);
    if (x < MAP_BLOCKS && y < MAP_BLOCKS && !at.has(y * MAP_BLOCKS + x)) at.set(y * MAP_BLOCKS + x, e);
  }
  const rows: string[] = [`map ${u8(m, MAP_INDEX)} leader ${lx},${ly}; columns from ${Math.max(0, cx - r)}`];
  for (let y = Math.max(0, cy - r); y <= Math.min(MAP_BLOCKS - 1, cy + r); y++) {
    let s = String(y).padStart(2) + " ";
    for (let x = Math.max(0, cx - r); x <= Math.min(MAP_BLOCKS - 1, cx + r); x++) {
      const w = layoutWord(m.ram, x, y);
      const type = (w & 0x3c00) >> 10;
      const cls = w & 0xc000;
      s +=
        x === lx && y === ly
          ? "@"
          : at.has(y * MAP_BLOCKS + x)
            ? "e"
            : type
              ? type.toString(16)
              : cls === 0xc000
                ? "#"
                : cls === 0x8000
                  ? "/"
                  : cls === 0x4000
                    ? "\\"
                    : ".";
    }
    rows.push(s);
  }
  rows.push("entities " + [...at.entries()].map(([k, e]) => `${e}@${k % MAP_BLOCKS},${Math.floor(k / MAP_BLOCKS)}`).join(" "));
  return "\n" + rows.join("\n");
};

/** fields  the shop and storage fields (memory-map.ts), money, and the items of the first
 *  eight ally records, as numbers: what the shop and storage check reads after each action. */
MACROS.fields = (session) => {
  const m = session.machine;
  const bytes = (a: number, n: number) => Array.from({ length: n }, (_, i) => hex(u8(m, a + i), 2)).join("");
  const len = u16(m, 0xb12e);
  const items: string[] = [];
  for (let r = 0; r < 8; r++) items.push(`${r}:${bytes(0xe800 + r * 56 + 0x20, 8)}`);
  const storage = u16(m, 0xf644);
  return `shop ${u8(m, 0xb6d2)} list ${bytes(0xb0ae, Math.min(len || 8, 16))} length ${len} money ${(u16(m, 0xf600) << 16) | u16(m, 0xf602)} deals-nonzero ${
    Array.from({ length: 64 }, (_, i) => u8(m, 0xf604 + i))
      .map((v, i) => (v ? `${i}=${hex(v, 2)}` : ""))
      .filter(Boolean)
      .join(",") || "none"
  } storage ${storage} [${bytes(0xf646, Math.min(storage || 4, 16))}] items ${items.join(" ")}`;
};

/** peek:addr[:n]  prints n bytes of work RAM at a hex address. */
MACROS.peek = (session, args) => {
  const a = parseInt(args[0], 16);
  const out: string[] = [];
  for (let i = 0; i < Number(args[1] ?? 1); i++) out.push(hex(u8(session.machine, a + i), 2));
  return out.join(" ");
};

// ---------------------------------------------------------------- battles
// A plain way of playing a battle: each ally walks toward the nearest enemy and attacks when
// one is next to it. Good enough for the first battles, which is all the test positions need.

const ALLIES = 0xe800;
const ENEMIES = 0xef00;
const RECORD = 56;
const TURN_ORDER = 0xf71a;
const TURN_POSITION = 0xf79a;
const TERRAIN = 0x5f00;
const MOVE_COST = 0x4400;
const REACHABLE = 0x4d00;
const GRID = 48;
const TERRAIN_COSTS = 0xb6c2;
const ALLY_ENTITY = 0xb140;
const MENU_CHOICE = 0xafe7;
/** Return addresses that mark what the battle is waiting for. */
const UNIT_CONTROL = 0x022e70;
const DIAMOND_MENU: [number, number] = [0x0101f6, 0x010586];

/** At how few hit points a unit stops fighting and backs away (set by the battle step's fourth and fifth arguments). */
const policy = { leaderFlees: 8, othersFlee: 6, leaderJoinsAt: 2, healAt: 5 };

interface Unit {
  index: number;
  x: number;
  y: number;
  hp: number;
  max: number;
}

function units(m: Genesis, base: number, first: number): Unit[] {
  const out: Unit[] = [];
  for (let n = 0; n < 32; n++) {
    const a = base + n * RECORD;
    const x = u8(m, a + 0x2e);
    const hp = u16(m, a + 0x0e);
    if (x === 0xff || hp === 0 || u16(m, a + 0x0c) === 0) continue;
    out.push({ index: first + n, x, y: u8(m, a + 0x2f), hp, max: u16(m, a + 0x0c) });
  }
  return out;
}

/** The combatant whose turn it is (allies $00-$1F, enemies $80-$9F), or -1. */
export function actor(m: Genesis): number {
  const v = u8(m, TURN_ORDER + u8(m, TURN_POSITION));
  return v === 0xff ? -1 : v;
}

function unitSquare(m: Genesis, ally: number): { x: number; y: number } | null {
  const a = ENTITIES + u8(m, ALLY_ENTITY + ally) * 32;
  const x = u16(m, a);
  const y = u16(m, a + 2);
  if (x % UNITS_PER_BLOCK || y % UNITS_PER_BLOCK) return null;
  // Battle grids and unit squares share one frame: the area corner at $F706 is not taken off (it is 0,0 in the
  // first battle but not on the world-map battles, where taking it off put every unit off the grid).
  return { x: x / UNITS_PER_BLOCK, y: y / UNITS_PER_BLOCK };
}

/** Positions a step saved by itself (the battle step, for moments inside a battle): play.ts lists them. */
export const autoMarks: { name: string; frame: number }[] = [];

interface Plan {
  act: "attack" | "item" | "heal" | "stay";
  x: number;
  y: number;
  slot: number;
}

/** Which of a unit's four item slots holds the healing item (item index 0), or -1. */
function healingSlot(m: Genesis, ally: number): number {
  for (let i = 0; i < 4; i++) if ((u16(m, ALLIES + ally * RECORD + 0x20 + i * 2) & 0x7f) === 0) return i;
  return -1;
}

/** Walks the unit whose turn it is to a reachable square (an index into the 48 x 48 grid). */
function walkTo(session: Session, ally: number, best: number, here: { x: number; y: number }): void {
  const m = session.machine;
  // The way there: from the goal back to the start along falling movement cost.
  const steps: string[] = [];
  let at = best;
  const start = here.y * GRID + here.x;
  for (let guard = 0; at !== start && guard < 60; guard++) {
    let next = -1;
    let dir = "";
    for (const [d, name] of [
      [-1, "Right"],
      [1, "Left"],
      [-GRID, "Down"],
      [GRID, "Up"],
    ] as [number, string][]) {
      const from = at + d;
      if (from < 0 || from >= GRID * GRID || u8(m, REACHABLE + from) !== 0) continue;
      if (next < 0 || u8(m, MOVE_COST + from) < u8(m, MOVE_COST + next)) {
        next = from;
        dir = name;
      }
    }
    if (next < 0 || u8(m, MOVE_COST + next) >= u8(m, MOVE_COST + at)) break;
    steps.unshift(dir);
    at = next;
  }
  for (const dir of steps) {
    const before = unitSquare(m, ally);
    const from = m.frame;
    let held = 0;
    while (held < 20) {
      session.runRaw(dir);
      held++;
      const now = unitSquare(m, ally);
      if (!now || (before && (now.x !== before.x || now.y !== before.y))) break;
    }
    session.note(from, held, dir);
    for (let i = 0; i < 40 && !unitSquare(m, ally); i++) session.run(1);
  }
}

/** One ally's move: chooses what to do and where, walks there, and returns the plan. */
function moveAlly(session: Session, ally: number, hold: boolean): Plan {
  const m = session.machine;
  const foes = units(m, ENEMIES, 0x80);
  const friends = units(m, ALLIES, 0).filter((u) => u.index !== ally);
  const here = unitSquare(m, ally);
  const stay: Plan = { act: "stay", x: 0, y: 0, slot: 0 };
  if (!here || !foes.length) return stay;
  // Distance from every square to the nearest enemy, over squares that can be walked on.
  const dist = new Int16Array(GRID * GRID).fill(-1);
  const queue: number[] = [];
  for (const f of foes) {
    dist[f.y * GRID + f.x] = 0;
    queue.push(f.y * GRID + f.x);
  }
  while (queue.length) {
    const at = queue.shift()!;
    for (const d of [-1, 1, -GRID, GRID]) {
      const to = at + d;
      if (to < 0 || to >= GRID * GRID || dist[to] >= 0 || u8(m, TERRAIN + to) === 0xff) continue;
      // Only over ground this unit can cross (its cost per terrain type; $FF means it cannot).
      if (u8(m, TERRAIN_COSTS + (u8(m, TERRAIN + to) & 15)) === 0xff) continue;
      dist[to] = dist[at] + 1;
      queue.push(to);
    }
  }
  // Each square the unit could stop on gets a score; the best one wins. A weak unit runs away.
  // A healthy one strikes the weakest enemy it can reach, else closes in while keeping the
  // group together: the leader (whose fall loses the battle) never goes ahead of the others,
  // and the others go no more than two squares ahead of the leader.
  const me = units(m, ALLIES, 0).find((u) => u.index === ally);
  const weak = !!me && me.hp <= (ally === 0 ? policy.leaderFlees : policy.othersFlee);
  const canHeal = (u8(m, ALLIES + ally * RECORD + 0x28) & 0x3f) === 0 && u8(m, ALLIES + ally * RECORD + 0x11) >= 3;
  if (canHeal && !hold) {
    const needy = units(m, ALLIES, 0)
      .filter((u) => u.max - u.hp >= policy.healAt)
      .sort((a, b) => (a.index === 0 ? -1 : b.index === 0 ? 1 : a.hp - b.hp));
    for (const u of needy) {
      // From the nearest reachable square next to that ally (or on the spot, for the healer itself).
      let spot = -1;
      for (let at = 0; at < GRID * GRID; at++) {
        if (u8(m, REACHABLE + at) !== 0) continue;
        const x = at % GRID;
        const y = Math.floor(at / GRID);
        const own = x === here.x && y === here.y;
        if (!own && friends.some((v) => v.y * GRID + v.x === at)) continue;
        const reach = Math.abs(u.x - x) + Math.abs(u.y - y);
        if (u.index === ally ? !own : reach !== 1) continue;
        if (spot < 0 || u8(m, MOVE_COST + at) < u8(m, MOVE_COST + spot)) spot = at;
      }
      if (spot < 0) continue;
      walkTo(session, ally, spot, here);
      const end = unitSquare(m, ally);
      const tx = u.index === ally && end ? end.x : u.x;
      const ty = u.index === ally && end ? end.y : u.y;
      return { act: "heal", x: tx, y: ty, slot: 0 };
    }
  }
  // A weak unit that carries the healing item uses it on itself where it stands.
  const slot = healingSlot(m, ally);
  if (weak && slot >= 0) return { act: "item", x: here.x, y: here.y, slot };
  const score = (at: number): number => {
    const d = dist[at];
    if (d < 1) return -1e9;
    if (weak) return d;
    const x = at % GRID;
    const y = Math.floor(at / GRID);
    const next = foes.filter((f) => Math.abs(f.x - x) + Math.abs(f.y - y) === 1);
    const finish = ally === 0 && !!me && me.hp >= 9 && next.some((f) => f.hp <= 3) && next.length <= 2;
    if (next.length && (finish || !(ally === 0 && foes.length > policy.leaderJoinsAt)))
      return 1000 - Math.min(...next.map((f) => f.hp)) * 10 - next.length * 3;
    // The leader keeps out of the enemies' reach (their move of 5 plus 1) until few are left.
    if (ally === 0 && foes.length > policy.leaderJoinsAt && !finish) return d >= 7 ? 100 - d : -500 + d;
    const others = friends
      .filter((u) => u.index !== 0)
      .map((u) => dist[u.y * GRID + u.x])
      .filter((v) => v > 0);
    if (ally !== 0 && others.length && d < Math.min(...others) - 3) return -500 - d;
    return -d;
  };
  let best = here.y * GRID + here.x;
  let attack = false;
  if (!hold) {
    for (let at = 0; at < GRID * GRID; at++) {
      if (u8(m, REACHABLE + at) !== 0) continue;
      if (friends.some((u) => u.y * GRID + u.x === at)) continue;
      if (score(at) > score(best) || (score(at) === score(best) && u8(m, MOVE_COST + at) < u8(m, MOVE_COST + best))) best = at;
    }
  }
  attack = !weak && score(best) > 500;
  walkTo(session, ally, best, here);
  const end = unitSquare(m, ally);
  if (!(attack || hold) || !end) return stay;
  // Strike the weakest enemy next to the square reached.
  const next = foes.filter((f) => Math.abs(f.x - end.x) + Math.abs(f.y - end.y) === 1).sort((a, b) => a.hp - b.hp);
  return next.length ? { act: "attack", x: next[0].x, y: next[0].y, slot: 0 } : stay;
}

const has = (chain: number[], range: [number, number]) => chain.some((v) => v >= range[0] && v < range[1]);

/**
 * battle[:turns[:hold]]  plays ally turns (all of them until the battle ends, or that many) and
 * stops as soon as the last of them is over. With `hold` the allies stay where they are and
 * only attack what comes next to them.
 */
MACROS.battle = (session, args) => {
  const m = session.machine;
  const turns = Number(args[0] || 1000);
  const hold = args[1] === "hold";
  if (args[3]) policy.leaderFlees = Number(args[3]);
  if (args[4]) policy.othersFlee = Number(args[4]);
  if (args[5]) policy.leaderJoinsAt = Number(args[5]);
  if (args[6]) policy.healAt = Number(args[6]);
  const start = m.frame;
  let played = 0;
  let moved = -1;
  let plan: Plan = { act: "stay", x: 0, y: 0, slot: 0 };
  let cursorTries = 0;
  let idleMenu = 0;
  let turnKey = 0;
  let lastSeen = -1;
  // With "marks" as the eighth argument, the first of each kind of moment is saved as a position.
  const want = args[7] === "marks";
  const done = new Set<string>();
  let enemyFrames = 0;
  let sceneFrames = 0;
  const markOnce = (name: string) => {
    if (!want || done.has(name)) return;
    done.add(name);
    session.save(name);
    autoMarks.push({ name, frame: m.frame });
  };
  while (u8(m, 0xf712) !== 0xff && m.frame - start < Number(args[2] ?? 30000)) {
    const chain = chainOf(m);
    const tail = chain.length ? chain[chain.length - 1] : 0;
    const who = actor(m);
    // A new turn is any change of the turn position or of the combatant it names.
    if (want) {
      const sceneOn = chain.some((v) => v >= 0x018000 && v < 0x020000);
      sceneFrames = sceneOn ? sceneFrames + 1 : 0;
      enemyFrames = who >= 0x80 && !sceneOn && chain.some((v) => v >= 0x023f00 && v < 0x023fa0) ? enemyFrames + 1 : 0;
      if (sceneFrames === 150) markOnce("battle_scene");
      if (enemyFrames === 30) markOnce("battle_enemy_turn");
      if (tail === CURSOR_CONTROL && chain.includes(TARGET_SELECT)) markOnce("battle_target");
      if (u16(m, DIALOGUE_WINDOW) !== 0 && !sceneOn && tail >= 0x6400 && tail < 0x6600) markOnce("battle_message");
      if (played === 4 && tail === UNIT_CONTROL && who >= 0 && who < 0x80) markOnce("battle_ally_turn");
    }
    const seen = u8(m, TURN_POSITION) * 1000 + who;
    if (seen !== lastSeen) turnKey++;
    lastSeen = seen;
    if (tail === UNIT_CONTROL && who >= 0 && who < 0x80) {
      if (moved !== turnKey) {
        if (played >= turns) return `${played} ally turns, ${m.frame - start} frames; stopped at the start of combatant ${who}'s turn`;
        played++;
        moved = turnKey;
        plan = moveAlly(session, who, hold);
        cursorTries = 0;
      }
      session.run(3, "C");
      session.run(12);
    } else if (has(chain, DIAMOND_MENU) && chain.includes(0x024794)) {
      // The four-way battle menu: up is attack, right is item, down is stay.
      const want = plan.act === "attack" ? 0 : plan.act === "heal" ? 1 : plan.act === "item" ? 2 : 3;
      if (u8(m, MENU_CHOICE) !== want) {
        session.run(3, ["Up", "Left", "Right", "Down"][want]);
        session.run(8);
      } else {
        session.run(3, "C");
        session.run(10);
      }
      if (++idleMenu > 40) return `stuck in the battle menu at frame ${m.frame}`;
    } else if ((tail >= 0x6400 && tail < 0x6600) || has(chain, YES_NO)) {
      session.run(3, "C");
      session.run(5);
    } else if (has(chain, DIAMOND_MENU) && chain.includes(ITEM_ACTION_MENU)) {
      // Use, give, equip or drop: use is up.
      if (u8(m, MENU_CHOICE) !== 0) {
        session.run(3, "Up");
        session.run(8);
      } else {
        session.run(3, "C");
        session.run(10);
      }
    } else if (chain.includes(SPELL_MENU)) {
      // Which spell, then which level: the first of each.
      session.run(3, "C");
      session.run(12);
    } else if (chain.includes(ITEM_PICK)) {
      // The unit's four items, laid out up, left, right, down.
      if (u8(m, MENU_CHOICE) !== plan.slot) {
        session.run(3, ["Up", "Left", "Right", "Down"][plan.slot]);
        session.run(8);
      } else {
        session.run(3, "C");
        session.run(10);
      }
    } else if (
      tail === CURSOR_CONTROL &&
      (chain.includes(TARGET_SELECT) || chain.includes(ITEM_TARGET) || chain.includes(SPELL_TARGET)) &&
      who >= 0 &&
      who < 0x80 &&
      moved === turnKey
    ) {
      // Picking a target: the cursor entity sits on the one now chosen; Right goes to the next.
      const cx = u16(m, CURSOR) / UNITS_PER_BLOCK;
      const cy = u16(m, CURSOR + 2) / UNITS_PER_BLOCK;
      if ((cx !== plan.x || cy !== plan.y) && cursorTries++ < 8) {
        session.run(3, "Right");
        session.run(14);
      } else {
        session.run(3, "C");
        session.run(10);
      }
    } else {
      session.run(1);
      idleMenu = 0;
    }
  }
  return `${played} ally turns, ${m.frame - start} frames; battle byte ${hex(u8(m, 0xf712), 2)}`;
};

/** Where the battle waits while the player picks a target. */
const TARGET_SELECT = 0x0247fc;
const ITEM_ACTION_MENU = 0x0249b8;
const ITEM_PICK = 0x024a16;
const ITEM_TARGET = 0x024a92;
const SPELL_MENU = 0x0248ac;
const SPELL_TARGET = 0x024920;
const CURSOR_CONTROL = 0x02318a;
const CURSOR = 0xaf02;

/** until:lo-hi[:max]  runs idle frames until a return address in that range (hex) is on the stack. */
MACROS.until = (session, args) => {
  const m = session.machine;
  const [lo, hi] = args[0].split("-").map((v) => parseInt(v, 16));
  const max = Number(args[1] ?? 3000);
  const start = m.frame;
  while (m.frame - start < max) {
    if (chainOf(m).some((v) => v >= lo && v < (hi || lo + 1))) return `found after ${m.frame - start} frames`;
    session.run(1);
  }
  return `not found in ${max} frames`;
};
