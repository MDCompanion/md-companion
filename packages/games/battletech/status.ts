// BattleTech's mech status and missions, read from one work-RAM snapshot.
//
// Layout, from the game's own pause screens and the code that draws them:
//   The player's mech is the record at $FFD264 (the game loads it with `lea $FFD264,a3` at $10032
//   and elsewhere; the Status page's code at $12910 reads it through a3). +$1C0 its lasting
//   damage, +$1DA its heat, +$1CA the most it can take: the Status page shows
//   ((damage + heat) >> 2) x 100 / most as "damage", and the mech is lost at 100% (the test at
//   $1EC8C). Every hit adds to both words ($1EB54 to $1EB68: half the hit's damage to heat, twice
//   it for a shot of kind 2, the Inferno's number; $1EC1C and $1EC20 for running into things).
//   Only heat falls by itself: 2 off every few game ticks, never below 0 ($1D212; the ticks per
//   mission in the table at $1D0D2). The picture's damage bar draws the two as two parts of one
//   48-pixel bar ($10766).
//   +$160 shots fired and +$162 hits (the page's hit ratio is hits / shots).
//   Firing does not heat the mech. The word +$1BC ($FFD420) is the charge of a held PPC or Gauss
//   rifle and +$206 ($FFD46A) the reach of the weapon in hand; neither is heat.
//   Weapons A, B and C are the words $FFD44E, $FFD450, $FFD452, numbered as the armoury lists
//   them (the default load reads 8, 0, 6: the HUD's GR, MGN and LRM); their rounds are the words
//   $FFD45A, $FFD45C, $FFD45E.
//   Lives $FFCAC6; enemy mechs destroyed $FFCA7E, enemies $FFCA7C, buildings $FFCA80.
//   The mission is the word $FFCB36, numbered in the game's own order: 0 Satalice, 1 Alshain,
//   2 Avon, 3 Ridderkerk, 4 Comstar (played 1 Alshain, 2 Satalice, 3 Ridderkerk, 4 Avon,
//   5 Comstar; the passwords' states read 0, 3, 2 and 4). The Mission page (code at $12B94)
//   shows the first objective whose byte is still 0: Alshain $FF4EC0-$FF4EC4, Satalice
//   $FF4ED0-$FF4ED1, Ridderkerk $FF4ED4-$FF4ED5, Avon $FF4ED9-$FF4EDC (one a bomb part, all
//   four before the next) and $FF4EDD, Comstar $FF4EE1-$FF4EE2; the last objective has no byte
//   (the mission ends). The Status page counts radar sites left in the word $FFFF4100 on
//   Ridderkerk (of 5) and Comstar (of 2).
// The objectives are in our own words, from the game's briefings read on its own screens.
// The countdown in the picture's corner (Satalice's launch, Avon's bomb) is the word $FFCAFE, in
// the game's own seconds, $FFFF while there is none (149 at the start of Satalice as the
// picture shows, then down by one each 16 ticks of $FFCAFC; $FFFF on Avon until the bomb is
// carried). RetroAchievements' code notes for the game name both words.

import { u16 as word } from "../shared/bytes.ts";

export const MECH = 0xd264;
/** Lasting damage, heat (damage that cools off) and the most the mech can take: words of the mech's record. */
export const DAMAGE = MECH + 0x1c0;
export const HEAT = MECH + 0x1da;
export const MOST = MECH + 0x1ca;
export const WEAPON_TYPES = 0xd44e;
export const WEAPON_ROUNDS = 0xd45a;
export const LIVES = 0xcac6;
export const KILLS = { mechs: 0xca7e, enemies: 0xca7c, buildings: 0xca80 };
export const MISSION = 0xcb36;
export const RADAR_LEFT = 0x4100;
/** The countdown's seconds, $FFFF while there is none. */
export const COUNTDOWN = 0xcafe;

/** The armoury's nine weapons, in its order (the numbers the weapon words hold). */
export const WEAPON_NAMES = [
  "Machine gun",
  "Autocannon",
  "Inferno SRM",
  "Large laser",
  "Thunder mine",
  "PPC",
  "LRM",
  "Arrow VI",
  "Gauss rifle",
];

export interface Weapon {
  /** A, B or C: the button that fires it. */
  button: string;
  /** Our name for it, or "Lost" once the game has taken it away. */
  name: string;
  rounds: number;
}

export interface MechView {
  on: boolean;
  /** Mission in the order played, 1 to 5, and its planet. */
  mission: number;
  planet: string;
  lives: number;
  /** As the Status page shows it: 0 to 100; the mech is lost at 100. */
  damage: number;
  /** The part of `damage` that is heat and will cool off, on the same scale. */
  heat: number;
  weapons: Weapon[];
  mechs: number;
  enemies: number;
  buildings: number;
  /** Hits as a share of shots, or -1 before the first shot. */
  hitRatio: number;
}

export interface Objective {
  text: string;
  done: boolean;
  /** The one the game's Mission page shows now. */
  now: boolean;
  /** "2 of 5", for an objective the game counts. */
  count?: string;
}

export interface MissionsView {
  on: boolean;
  mission: number;
  planet: string;
  objectives: Objective[];
}

export const MECH_OFF: MechView = {
  on: false,
  mission: 0,
  planet: "",
  lives: 0,
  damage: 0,
  heat: 0,
  weapons: [],
  mechs: 0,
  enemies: 0,
  buildings: 0,
  hitRatio: -1,
};
export const MISSIONS_OFF: MissionsView = { on: false, mission: 0, planet: "", objectives: [] };

interface Step {
  text: string;
  /** Bytes that must all be non-zero for it to be done; none for the last (the mission ends). */
  flags: number[];
  /** Counted from a word of things left: how many there are. */
  left?: { at: number; of: number };
  /** Against the clock: the countdown's seconds are shown while it is the objective now. */
  timed?: boolean;
}

interface Mission {
  order: number;
  planet: string;
  steps: Step[];
}

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

/** By the game's mission number ($FFCB36). */
export const MISSIONS: Mission[] = [
  {
    order: 2,
    planet: "Satalice",
    steps: [
      { text: "Destroy both launch sites (timed)", flags: [0x4ed0], timed: true },
      { text: "Destroy the 8 gathering stations", flags: [0x4ed1] },
      { text: "Destroy the main assembly plant", flags: [] },
    ],
  },
  {
    order: 1,
    planet: "Alshain",
    steps: [
      { text: "Destroy the radar site, south-east", flags: [0x4ec0] },
      { text: "Destroy the aerotech base, east", flags: [0x4ec1] },
      { text: "Destroy the mech and tank bays, west", flags: [0x4ec2] },
      { text: "Rescue the Star Captain, north-west", flags: [0x4ec3] },
      { text: "Destroy the compound's 4 generators", flags: [0x4ec4] },
      { text: "Level the compound, north", flags: [] },
    ],
  },
  {
    order: 4,
    planet: "Avon",
    steps: [
      { text: "Collect the 4 bomb parts", flags: range(0x4ed9, 4) },
      { text: "Bomb to the wall's metal part (30 s)", flags: [0x4edd], timed: true },
      { text: "Destroy the drop ship plant", flags: [] },
    ],
  },
  {
    order: 3,
    planet: "Ridderkerk",
    steps: [
      { text: "Destroy the 5 radar jammers", flags: [0x4ed4], left: { at: RADAR_LEFT, of: 5 } },
      { text: "Research centre, in by its weak wall", flags: [0x4ed5] },
      { text: "Level the base, down the frozen river", flags: [] },
    ],
  },
  {
    order: 5,
    planet: "Comstar",
    steps: [
      { text: "Destroy the 2 radar jammers", flags: [0x4ee1], left: { at: RADAR_LEFT, of: 2 } },
      { text: "Collect the gene canisters", flags: [0x4ee2] },
      { text: "Destroy the Thunderbolt mech", flags: [] },
    ],
  },
];

/** The mission now, or null outside the five. */
function missionOf(ram: Uint8Array): Mission | null {
  return MISSIONS[word(ram, MISSION)] ?? null;
}

/** The mech's status. `on` says whether a mission is being played (the map panel's own test). */
export function readMech(ram: Uint8Array, on: boolean): MechView {
  const mission = missionOf(ram);
  if (!on || !mission || ram.length < 0x10000) return MECH_OFF;
  const most = word(ram, MOST);
  const heat = word(ram, HEAT);
  const hurt = (word(ram, DAMAGE) + heat) >> 2;
  const shots = word(ram, MECH + 0x160);
  const hits = word(ram, MECH + 0x162);
  const weapons = ["A", "B", "C"].map((button, i) => ({
    button,
    name: WEAPON_NAMES[word(ram, WEAPON_TYPES + i * 2)] ?? "Lost",
    rounds: word(ram, WEAPON_ROUNDS + i * 2),
  }));
  return {
    on: true,
    mission: mission.order,
    planet: mission.planet,
    lives: word(ram, LIVES),
    damage: most ? Math.min(100, Math.floor((hurt * 100) / most)) : 0,
    heat: most ? Math.min(100, Math.floor(((heat >> 2) * 100) / most)) : 0,
    weapons,
    mechs: word(ram, KILLS.mechs),
    enemies: word(ram, KILLS.enemies),
    buildings: word(ram, KILLS.buildings),
    hitRatio: shots ? Math.floor((Math.min(shots, hits) * 100) / shots) : -1,
  };
}

/** The mission's objectives, which are done, and the one the game shows now. */
export function readMissions(ram: Uint8Array, on: boolean): MissionsView {
  const mission = missionOf(ram);
  if (!on || !mission || ram.length < 0x10000) return MISSIONS_OFF;
  let current = false;
  const objectives = mission.steps.map((s) => {
    const parts = s.flags.filter((f) => ram[f] !== 0).length;
    const done = s.flags.length > 0 && parts === s.flags.length;
    const now = !done && !current;
    if (now) current = true;
    const o: Objective = { text: s.text, done, now };
    if (s.left) {
      const gone = done ? s.left.of : Math.max(0, Math.min(s.left.of, s.left.of - word(ram, s.left.at)));
      o.count = `${gone} of ${s.left.of}`;
    } else if (s.flags.length > 1) o.count = `${parts} of ${s.flags.length}`;
    const clock = word(ram, COUNTDOWN);
    if (s.timed && now && clock !== 0xffff) o.count = `${clock} s left`;
    return o;
  });
  return { on: true, mission: mission.order, planet: mission.planet, objectives };
}
