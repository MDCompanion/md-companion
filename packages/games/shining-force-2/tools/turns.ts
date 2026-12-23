// Checks how the game orders turns in battle, against what the units actually do. Replays a button
// script from power-on and, through every battle in it, compares the turn list in work RAM ($FFF71A:
// pairs of combatant and a number; place at $FFF79A, entry number times two) with two independent signs
// of who is acting: the entity the camera follows ($FFA82C) and the side the call stack says is acting
// (scene.ts: the enemy's routine or the player's menus). Also checks how the list is built: sorted by
// its number, the number against each unit's agility, the order of equal numbers, whether fallen units
// are skipped, whether a unit appears twice. Prints indexes and counts only.
// Results over the three scripts (16 rounds, 107 turns): the number is the unit's agility plus -1, 0
// or 1; highest first, equal numbers in combatant order; the fallen are skipped; none came twice.
//
//   node packages/games/shining-force-2/tools/turns.ts [opening|lost|retreat]

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { InputScript } from "../../../machine/src/script.ts";
import { ENEMY_BIT, MAP, NO_BATTLE, RECORD, RECORD_SIZE } from "../memory-map.ts";
import { scene } from "../scene.ts";
import { ROOT, Session, loadRom } from "./harness.ts";

const name = process.argv[2] ?? "opening";
const script = JSON.parse(readFileSync(resolve(ROOT, `packages/games/shining-force-2/scripts/${name}.script.json`), "utf8")) as InputScript;
const session = new Session(loadRom(), false);
const m = session.machine;
const r8 = (a: number) => m.ram[a & 0xffff];
const r16 = (a: number) => (r8(a) << 8) | r8(a + 1);
const rec = (c: number) => (c & ENEMY_BIT ? MAP.enemies.addr + (c & 0x1f) * RECORD_SIZE : MAP.allies.addr + c * RECORD_SIZE);
const entityOf = (c: number) => r8((c & ENEMY_BIT ? MAP.enemyEntity.addr : MAP.allyEntity.addr) + (c & 0x1f));

function list(): { c: number; v: number }[] {
  const out: { c: number; v: number }[] = [];
  for (let i = 0; i < 64; i++) {
    const c = r8(MAP.turnOrder.addr + i * 2);
    if (c === 0xff) break;
    out.push({ c, v: r8(MAP.turnOrder.addr + i * 2 + 1) });
  }
  return out;
}

const stats = { rounds: 0, sorted: 0, tiesInIndexOrder: 0, ties: 0, doubles: 0, fallenListed: 0, entries: 0 };
const diffs = new Map<number, number>();
const turns = { total: 0, cameraAgrees: 0, cameraOther: 0, cameraNone: 0, sideAgrees: 0, sideOther: 0, sideNone: 0 };
const skips = { total: 0, allFallen: 0 };
let current: { c: number; v: number }[] = [];
let lastPlace = -1;
let prevKey = "";
let roundKey = "";
let turn: { c: number; follow: number; sides: Set<string> } | null = null;

function closeTurn(): void {
  if (!turn) return;
  turns.total++;
  if (turn.follow < 0) turns.cameraNone++;
  else if (turn.follow === entityOf(turn.c)) turns.cameraAgrees++;
  else turns.cameraOther++;
  const side = turn.c & ENEMY_BIT ? "enemy" : "ally";
  if (!turn.sides.size) turns.sideNone++;
  else if (turn.sides.has(side) && turn.sides.size === 1) turns.sideAgrees++;
  else turns.sideOther++;
  turn = null;
}

session.afterFrame = () => {
  if (r8(MAP.battle.addr) === NO_BATTLE || r8(MAP.battleArea.addr + 2) === 0) {
    closeTurn();
    lastPlace = -1;
    current = [];
    roundKey = "";
    return;
  }
  const place = r8(MAP.turnPosition.addr) >> 1;
  const l = list();
  const key = l.map((e) => e.c + "/" + e.v).join(" ");
  const stable = key === prevKey;
  prevKey = key;
  // A round begins when the place is at the start and a new list has stood for two frames (the
  // game builds it in two steps, allies first, one frame apart).
  if (place === 0 && stable && key !== roundKey && l.length && l[0].v !== 0) {
    roundKey = key;
    closeTurn();
    current = l;
    stats.rounds++;
    let sorted = true;
    const seen = new Set<number>();
    for (let i = 0; i < l.length; i++) {
      const e = l[i];
      stats.entries++;
      if (i > 0 && e.v > l[i - 1].v) sorted = false;
      if (i > 0 && e.v === l[i - 1].v) {
        stats.ties++;
        if (e.c > l[i - 1].c) stats.tiesInIndexOrder++;
      }
      if (seen.has(e.c)) stats.doubles++;
      seen.add(e.c);
      if (r16(rec(e.c) + RECORD.hp) === 0) stats.fallenListed++;
      const d = e.v - (r8(rec(e.c) + RECORD.agility) & 0x7f);
      diffs.set(d, (diffs.get(d) ?? 0) + 1);
    }
    if (sorted) stats.sorted++;
  }
  if (place !== lastPlace && current.length) {
    closeTurn();
    if (lastPlace >= 0 && place > lastPlace + 1) {
      skips.total++;
      let fallen = true;
      for (let p = lastPlace + 1; p < Math.min(place, current.length); p++) if (r16(rec(current[p].c) + RECORD.hp) !== 0) fallen = false;
      if (fallen) skips.allFallen++;
    }
    if (place < current.length) turn = { c: current[place].c, follow: -1, sides: new Set() };
  }
  lastPlace = place;
  if (turn) {
    const f = r8(MAP.followed.addr);
    if (turn.follow < 0 && f !== 0xff) turn.follow = f;
    const s = scene(m);
    if (s.kind === "battle-map" && s.detail === "enemy acting") turn.sides.add("enemy");
    else if (s.kind === "battle-map" && /^(menu|moving|target|choosing)/.test(s.detail)) turn.sides.add("ally");
  }
};
session.play(script);
closeTurn();

console.log(`script ${name}: ${stats.rounds} rounds, ${stats.entries} entries`);
console.log(
  `lists sorted by their number, highest first: ${stats.sorted} of ${stats.rounds}; a unit listed twice: ${stats.doubles}; a fallen unit listed at the start of a round: ${stats.fallenListed}`,
);
console.log(`equal numbers in rising index order: ${stats.tiesInIndexOrder} of ${stats.ties}`);
console.log(
  `number minus current agility: ${[...diffs.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([d, n]) => `${d >= 0 ? "+" : ""}${d}: ${n}`)
    .join(", ")}`,
);
console.log(
  `turns ${turns.total}: the camera's first followed entity was the listed unit's in ${turns.cameraAgrees}, another's in ${turns.cameraOther}, none in ${turns.cameraNone}`,
);
console.log(
  `the stack's side (enemy routine or the player's menus) agreed in ${turns.sideAgrees}, disagreed in ${turns.sideOther}, said nothing in ${turns.sideNone}`,
);
console.log(`places skipped: ${skips.total}, every skipped unit fallen in ${skips.allFallen}`);
