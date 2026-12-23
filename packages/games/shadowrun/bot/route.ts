// Spoilers: the opening route's steps, in order, for the follower (follow.ts), after the Let's Play
// Archive (lparchive.org/Shadowrun-Genesis); the runners' after StrategyWiki, RPGClassics and Skarr's
// guide (gamefaqs.gamespot.com/genesis/366854-shadowrun/faqs/18920). Each function is one
// step or a few, named by the route's step numbers; each returns false (with a line in the log)
// when the game did not do what the route says, and the run stops there. Buttons only.

import { Walker, playerAt } from "./walk.ts";
import { type Follower, JOB_DELIVERY, REDMOND, TALK, TERMINAL, WAY_IN, WAY_OUT, readJob, readNuyen } from "./follow.ts";
import { areaLayout } from "../wideview.ts";
import { word } from "../map.ts";
import { recordInUse } from "../panels.ts";
import { RUNNER_ID_1 } from "../runners.ts";
import { STORY_FLAGS } from "../goals.ts";

/** The bar inside the Jump House. */
export const JUMP_HOUSE_AREA = 13;
/** Inside Jackal's Lantern in Redmond Barrens. */
export const JACKALS_LANTERN_AREA = 19;
/** Places in the first district, by the low byte of their way in's kind ($C0 + n), as the run record names them. */
export const PLACE = { jumpHouse: 4, motel: 2, jackalsLantern: 5 } as const;
/** What the motel's manager asks for the brother's things. */
export const BACK_RENT = 250;
/**
 * Places a delivery may go to or from (route step 3): the chop shop, the motel, the power plant,
 * the Jump House, the gang bar, the greenhouse and the weapon shop. Not the prison (0: its talk
 * did not take the package, and the character fell on the street after it), nor the shanty town (7, cordoned off),
 * the abandoned building (8, ghouls) or the gang's shack (9). Place 10 is left out too.
 */
export const SAFE_PLACES = [1, 2, 3, 4, 5, 6, 11];
/** Offers looked at before giving up on a delivery. */
const OFFERS = 30;

function fail(fw: Follower, step: string, why: string): false {
  fw.note(`step ${step} stopped: ${why}`);
  return false;
}

/** Step 2: into the Jump House and its bar. A character who falls on the way wakes at the clinic and goes again. */
export function enterJumpHouse(fw: Follower): boolean {
  for (let t = 0; t < 3; t++) {
    const before = readNuyen(fw.ram);
    if (fw.walk(WAY_IN + PLACE.jumpHouse) !== "in") return fail(fw, "2", "the Jump House's way in was not reached");
    fw.readOn();
    if (fw.area() === JUMP_HOUSE_AREA) {
      fw.note("step 2 in the Jump House");
      return true;
    }
    if (readNuyen(fw.ram) >= before) break;
    fw.note("step 2 fell on the way");
  }
  return fail(fw, "2", "not in the bar");
}

/**
 * Step 3: ask the fixer for work until he offers a delivery inside the first district, and take
 * it. Escorts are turned down: on one the character fell on the street (a fight the follower does
 * not fight).
 */
export function takeDelivery(fw: Follower): boolean {
  for (let offer = 0; offer < OFFERS; offer++) {
    // The fixer's booth is the second talk rectangle; walking into it opens the talk.
    if (fw.walk(TALK, 1) !== "in") return fail(fw, "3", "the fixer's booth was not reached");
    fw.wait(60);
    fw.tap("B"); // looking for work
    fw.tap("A"); // he has a run
    fw.tap("A"); // what the run is; then the pay, with Yes (A) and No (B)
    const job = readJob(fw.ram);
    const take =
      !!job &&
      job.type === JOB_DELIVERY &&
      job.fromDistrict === REDMOND &&
      job.toDistrict === REDMOND &&
      SAFE_PLACES.includes(job.fromPlace) &&
      SAFE_PLACES.includes(job.toPlace);
    fw.note(`step 3 offer ${offer + 1}${take ? " taken" : " turned down"}`);
    fw.tap(take ? "A" : "B");
    if (!fw.readOn()) return fail(fw, "3", "the talk did not end");
    if (take) return true;
  }
  return fail(fw, "3", `no delivery in ${OFFERS} offers`);
}

/**
 * Steps 4 to 6: out of the bar, collect the package, deliver it, be paid. "fell" when the
 * character fell on the way (shot by someone on the street): the game wakes him at the clinic
 * with an eighth of his nuyen gone and the run lost.
 */
export function deliver(fw: Follower): "paid" | "fell" | false {
  const job = readJob(fw.ram);
  if (!job) return fail(fw, "4", "no run taken");
  const before = readNuyen(fw.ram);
  if (fw.walk(WAY_OUT) !== "in") return fail(fw, "4", "the bar's way out was not reached");
  fw.readOn();
  if (fw.area() !== REDMOND) return fail(fw, "4", "not back on the street");
  for (const [step, place] of [
    ["5", job.fromPlace],
    ["6", job.toPlace],
  ] as const) {
    fw.mark();
    for (let t = 0; ; t++) {
      if (fw.walk(WAY_IN + place) !== "in") return fail(fw, step, `the way in of place ${place} was not reached`);
      const goal = fw.rect(WAY_IN + place);
      if (!fw.readOn()) return fail(fw, step, "the talk did not end");
      if (readNuyen(fw.ram) < before) {
        fw.note(`step ${step} fell on the way`);
        return "fell";
      }
      // Something on the street stopped the walk short of the place (a word from a passer-by):
      // go on to the same place.
      const at = playerAt(fw.ram);
      const short = goal && (Math.abs(at.x - ((goal.left + goal.right) >> 1)) > 40 || at.y - goal.bottom > 40);
      if (!short || t >= 2) break;
      fw.note(`step ${step} stopped short; on again`);
    }
    fw.note(`step ${step} place ${place}`);
  }
  if (readNuyen(fw.ram) !== before + job.pay) return fail(fw, "6", `paid ${readNuyen(fw.ram) - before}, the run said ${job.pay}`);
  return "paid";
}

/** Step 7: runs until the back rent is in hand. */
export function earnBackRent(fw: Follower, maxRuns = 14): boolean {
  for (let run = 0; readNuyen(fw.ram) < BACK_RENT; run++) {
    if (run >= maxRuns) return fail(fw, "7", `${maxRuns} runs and still short`);
    if (!enterJumpHouse(fw) || !takeDelivery(fw)) return false;
    if (!deliver(fw)) return false;
  }
  fw.note("step 7 back rent in hand");
  return true;
}

/** Step 8: pay the motel's manager for the brother's things. */
export function collectBelongings(fw: Follower): boolean {
  const door = fw.rect(WAY_IN + PLACE.motel);
  if (!door) return fail(fw, "8", "the motel's way in was not reached");
  for (let t = 0; t < 4; t++) {
    if (readNuyen(fw.ram) < BACK_RENT && !earnBackRent(fw)) return false;
    const before = readNuyen(fw.ram);
    if (fw.walk(WAY_IN + PLACE.motel) !== "in") return fail(fw, "8", "the motel's way in was not reached");
    const at = playerAt(fw.ram);
    const short = Math.abs(at.x - ((door.left + door.right) >> 1)) > 40 || Math.abs(at.y - ((door.top + door.bottom) >> 1)) > 40;
    if (readNuyen(fw.ram) < before || short) {
      // Shot on the way (the clinic takes an eighth, so step 7 again) or stopped by a scene on the
      // street: read it out and walk on.
      fw.readOn();
      fw.note("step 8 stopped on the way; on again");
      continue;
    }
    fw.wait(60);
    fw.tap("A"); // the sign; then what the manager says, with three answers
    fw.tap("C"); // here for the brother's things; he names the price, with two answers
    fw.tap("A"); // pay it
    if (!fw.readOn()) return fail(fw, "8", "the talk did not end");
    if (!(fw.ram[STORY_FLAGS + 3] & 1)) return fail(fw, "8", "the lockbox was not handed over");
    fw.note("step 8 belongings collected");
    return true;
  }
  return fail(fw, "8", "stopped on the way four times");
}

/**
 * Steps 9 and 10: a taxi from the nearest terminal. `moves` are the directions that move the city
 * map's cursor from the district it opens on (the one the character is in) to the one wanted;
 * each Left is the next district in TAXI_ORDER. True when the area changed.
 */
export function takeTaxi(fw: Follower, moves: string[], step = "9", look?: () => void): boolean {
  // Whatever greeted the character on arrival is read out first.
  fw.readOn();
  const area = fw.area();
  const at = playerAt(fw.ram);
  const terminals = fw.rects(TERMINAL);
  if (!terminals.length) return fail(fw, step, "no terminal in this area");
  const gap = (n: number) =>
    Math.abs(at.x - ((terminals[n].left + terminals[n].right) >> 1)) + Math.abs(at.y - ((terminals[n].top + terminals[n].bottom) >> 1));
  const nearest = terminals.map((_, n) => n).sort((a, b) => gap(a) - gap(b))[0];
  const money = readNuyen(fw.ram);
  const hits = fw.hits;
  let end = fw.walk(TERMINAL, nearest);
  if (end === "in") {
    // The terminal keeps the area drawn: a screen without it is something else on the way (a
    // word from a passer-by, or the character shot and rescued). Read it out and see.
    fw.readOn();
    if (readNuyen(fw.ram) >= money && fw.area() === area) end = fw.walk(TERMINAL, nearest);
  }
  if (end === "none") return fail(fw, step, "no way to the terminal");
  if (readNuyen(fw.ram) < money || fw.area() !== area) {
    // Shot on the way: the game wakes the character somewhere else (a clinic or a hospital).
    fw.readOn();
    fw.note(`step ${step} fell on the way to the terminal`);
    return false;
  }
  fw.wait(30);
  fw.tap("A", 40); // Call Taxi: the city map
  for (const m of moves) fw.tap(m, 26);
  look?.();
  fw.tap("A", 60);
  fw.readOn();
  if (fw.hits > hits) {
    // Shot while calling: wherever the character is now, it was not the taxi that took him there.
    fw.note(`step ${step} shot at the terminal`);
    return false;
  }
  if (fw.area() === area) return fail(fw, step, "the taxi did not come");
  fw.note(`step ${step} taxi taken`);
  return true;
}

/**
 * The city map's districts in the order Left steps through them (it wraps round), by the number
 * of the area that is each one's street (names.ts gives the game's own names for them).
 */
export const TAXI_ORDER = [2, 5, 0, 3, 1, 6, 4];
/**
 * Step 10's districts after the first ride, in order: Downtown, Penumbra, Puyallup and Council
 * Island. Not the AmerIndian lands (6): the cabbie wants a visa first.
 */
export const TOUR = [0, 3, 1, 4];

/**
 * Step 10: a taxi to the district whose street is area `to`, from the district the character is
 * in. A character shot on the way to the terminal wakes elsewhere and tries once more from there.
 */
export function taxiTo(fw: Follower, to: number, look?: () => void): boolean {
  for (let t = 0; t < 2; t++) {
    const here = TAXI_ORDER.indexOf(fw.area());
    if (here < 0) return fail(fw, "10", "not on a district's street");
    const lefts = (TAXI_ORDER.indexOf(to) - here + TAXI_ORDER.length) % TAXI_ORDER.length;
    if (lefts === 0) return true;
    const hits = fw.hits;
    if (takeTaxi(fw, Array(lefts).fill("Left"), "10", look))
      return fw.area() === to || fail(fw, "10", `the taxi went to area ${fw.area()}`);
    if (fw.hits === hits) return false;
  }
  return fail(fw, "10", "shot twice on the way to a taxi");
}

/** Route-runners step 12: enter Jackal's Lantern in Redmond Barrens. */
export function enterJackalsLantern(fw: Follower): boolean {
  for (let t = 0; t < 3; t++) {
    if (fw.area() !== REDMOND && !taxiTo(fw, REDMOND)) return fail(fw, "12", "could not reach Redmond Barrens");
    fw.readOn();
    fw.wait(30);
    const before = readNuyen(fw.ram);
    if (fw.walk(WAY_IN + PLACE.jackalsLantern) !== "in") return fail(fw, "12", "Jackal's Lantern was not reached");
    fw.readOn();
    fw.wait(30);
    if (fw.area() === JACKALS_LANTERN_AREA) {
      fw.note("step 12 in Jackal's Lantern");
      return true;
    }
    if (readNuyen(fw.ram) >= before) break;
    fw.note("step 12 fell on the way");
  }
  return fail(fw, "12", "not inside Jackal's Lantern");
}

/** Route-runners steps 13 and 14: hire Ricky for the short term and exit to Redmond Barrens street. */
export function hireRicky(fw: Follower): boolean {
  if (fw.area() !== JACKALS_LANTERN_AREA) return fail(fw, "13", "not in Jackal's Lantern");
  const rx = word(fw.ram, 0x400) >> 4;
  const ry = word(fw.ram, 0x404) >> 4;
  const walker = new Walker(fw.machine.rom, { left: rx - 16, right: rx, top: ry, bottom: ry + 20, kind: TALK });
  for (let f = 0; f < 1000 && areaLayout(fw.machine); f++) {
    const dirs = walker.buttons(fw.ram);
    if (!dirs) return fail(fw, "13", "could not reach Ricky at the bar");
    fw.frame(dirs);
  }
  fw.wait(60);
  fw.tap("B", 60); // ask to sign on
  fw.tap("A", 60); // hear prices
  fw.tap("A", 60); // hire for the short term
  if (!fw.readOn()) return fail(fw, "13", "Ricky's talk did not end");
  fw.wait(30);
  if (!recordInUse(fw.ram, 1) || fw.ram[RUNNER_ID_1] !== 1) {
    return fail(fw, "13", "Ricky did not join slot 1");
  }
  fw.note("step 13 Ricky hired");
  if (fw.walk(WAY_OUT) !== "in") return fail(fw, "14", "bar exit was not reached");
  fw.readOn();
  fw.wait(60);
  if (fw.area() !== REDMOND) return fail(fw, "14", "not back on Redmond Barrens street");
  fw.note("step 14 outside with Ricky");
  return true;
}
