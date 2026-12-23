// SPOILERS: this file lists Shadowrun's story goals, places, people, and hints.
//
// Plain-text story checklist evaluated against work RAM flags and per-game manual ticks/hints.
// Story progression uses the game's confirmed flag bitmaps ($FFFC1E, $FFFC22, $FFFC27, $FFFC28,
// $FFFC2C, $FFFC30..$FFFC38, $FF018F), party slots, area number, and nuyen. Goals with no
// permanent completion flag stay manual for the player to tick.

import {
  currentGoal,
  emptyGoalRecord,
  evaluateGoals,
  parseGoalRecord,
  type GoalCond,
  type GoalDef,
  type GoalRecord,
  type GoalView,
} from "../shared/goals.ts";
import { areaNumber } from "./map.ts";
import { contactBits } from "./notebook.ts";
import { NUYEN, recordInUse, statusView } from "./panels.ts";

/** Main story progress bitmap (32 bits; bits 0..22 dispatched via ROM $15FD5C, bits 23..30 set in talk/event handlers). */
export const STORY_FLAGS = 0xfc1e;
/** Group items held (bits 0..14; displayed at ROM $0C8D0 from table $0C25C4). */
export const GROUP_ITEMS = 0xfc22;
/** Mr. Johnsons met (bits 0..4; displayed at ROM $0F458). */
export const JOHNSONS = 0xfc27;
/** Cyberdeck passcodes held (bits 0..11; displayed at ROM $0E2C4 from table $0C19C2). */
export const PASSCODES = 0xfc28;
/** Runner attitudes (10 bytes, incremented when completing a run with that runner). */
export const RUNNER_ATTITUDES = 0xfc12;
export const RUNNER_COUNT = 10;
/** Tips & Clues bitmaps (96 bits; displayed at ROM $0F9E8..$0FA60 from tables $0C2716, $0C2796, $0C2816). */
export const TIPS_0 = 0xfc30;
export const TIPS_1 = 0xfc34;
export const TIPS_2 = 0xfc38;
/** Player special flags on $FF0100 record (+$8F): bit 0 owns cyberdeck, bits 1..7 story favours/discounts. */
export const PLAYER_FLAGS = 0x018f;

export type ShadowrunLeaf =
  | { start: true }
  | { storyBit: number }
  | { itemBit: number }
  | { johnsonBit: number }
  | { passcodeBit: number }
  | { contactCount: number }
  | { tip0Bit: number }
  | { tip1Bit: number }
  | { tip2Bit: number }
  | { playerFlagBit: number }
  | { area: number }
  | { nuyen: number }
  | { hiredRunner: true };

export type ShadowrunCond = GoalCond<ShadowrunLeaf>;
export type ShadowrunGoalDef = GoalDef<ShadowrunLeaf>;

function u32(ram: Uint8Array, at: number): number {
  return at + 3 < ram.length ? ((ram[at] << 24) | (ram[at + 1] << 16) | (ram[at + 2] << 8) | ram[at + 3]) >>> 0 : 0;
}

function u16(ram: Uint8Array, at: number): number {
  return at + 1 < ram.length ? (ram[at] << 8) | ram[at + 1] : 0;
}

function hasBit32(value: number, bit: number): boolean {
  return bit >= 0 && bit < 32 && ((value >>> bit) & 1) === 1;
}

function popcount(n: number): number {
  let c = 0;
  let v = n >>> 0;
  while (v) {
    v &= v - 1;
    c++;
  }
  return c;
}

function hasEverHiredRunner(ram: Uint8Array): boolean {
  if (recordInUse(ram, 1) || recordInUse(ram, 2)) return true;
  for (let i = 0; i < RUNNER_COUNT; i++) {
    if (ram[RUNNER_ATTITUDES + i] > 0) return true;
  }
  return false;
}

/**
 * Ordered story and side goals for Shadowrun (Genesis). Written from public walkthroughs
 * (StrategyWiki, RPGClassics, Mike's RPG Center) and matched to the ROM's flag tables.
 */
export const SHADOWRUN_GOALS: readonly ShadowrunGoalDef[] = [
  {
    id: "start-01",
    group: "start",
    title: "Meet Mr. Gunderson in the Jump House",
    body: "Walk left along Redmond Barrens to the Jump House, go into the back room, and ask Mr. Gunderson for early shadowruns.",
    hint: "Stick to simple deliveries inside Redmond Barrens at first; turn down escorts and ghoul hunts until you have better gear.",
    unlock: { start: true },
    complete: { any: [{ johnsonBit: 0 }, { storyBit: 0 }] },
  },
  {
    id: "start-02",
    group: "start",
    title: "Pay Stoker's 250 nuyen and claim Michael's lockbox",
    body: "Earn 250 nuyen on Gunderson's runs, then pay Stoker at Stoker's Coffin Motel for your brother's belongings.",
    hint: "Redmond deliveries pay 40 to 50 nuyen each. Once Stoker hands over the lockbox, you get 500 nuyen, a starter deck, leads, and taxi access.",
    unlock: { any: [{ done: "start-01" }, { tip0Bit: 1 }, { nuyen: 250 }, { storyBit: 0 }] },
    complete: { storyBit: 0 },
  },
  {
    id: "start-03",
    group: "start",
    title: "Take a taxi out of Redmond Barrens",
    body: "Walk Up into a blue kerbside terminal, call a taxi, and ride to Seattle's other districts.",
    hint: "On the city map, press Left to cycle through Renraku Arcology, Downtown Seattle, Penumbra District, Puyallup Barrens, and Council Island.",
    unlock: { done: "start-02" },
    complete: {
      any: [
        { area: 0 },
        { area: 1 },
        { area: 3 },
        { area: 4 },
        { area: 5 },
        { area: 6 },
        { storyBit: 1 },
        { storyBit: 2 },
        { storyBit: 13 },
        { storyBit: 23 },
      ],
    },
  },

  // ---- Main story: initial leads from Michael's belongings ----
  {
    id: "main-01",
    group: "main",
    title: "Follow Tabatha Shale's letter to Puyallup Barrens",
    body: "Michael's lockbox held a letter from Tabatha Shale. Ride to Puyallup Barrens and ask for her at the Tarislar City Inn.",
    hint: "Tarislar City Inn sits in the north-east corner of Puyallup Barrens (40 nuyen cab fare); watch for street ambushes near the terminal.",
    unlock: { any: [{ done: "start-02" }, { tip0Bit: 2 }, { storyBit: 1 }] },
    complete: { storyBit: 1 },
  },
  {
    id: "main-02",
    group: "main",
    title: "Visit Dr. Ivanna Haversheen at Seattle General",
    body: "Michael carried a holopix for Dr. Ivanna Haversheen. Visit Seattle General Hospital in Downtown Seattle to ask about him.",
    hint: "Seattle General Hospital is on the Downtown Seattle street (20 nuyen taxi from Redmond or Renraku); remember her if you find an injured runner later.",
    unlock: { any: [{ done: "start-02" }, { tip0Bit: 3 }, { storyBit: 23 }] },
    complete: { storyBit: 23 },
  },
  {
    id: "main-03",
    group: "main",
    title: "Question Boris Errascoe at the Redmond greenhouse",
    body: "Tabatha suspects Boris Errascoe was the last person to see Michael alive. Speak with him at Boris' Greenhouse in Redmond Barrens.",
    hint: "Boris' Greenhouse is back in Redmond Barrens; ask him about Michael and who has been pressuring him since.",
    unlock: { any: [{ done: "main-01" }, { tip0Bit: 6 }, { tip0Bit: 7 }, { storyBit: 10 }] },
    complete: { storyBit: 10 },
  },
  {
    id: "main-04",
    group: "main",
    title: "Meet Caleb Brightmore at Icarus Descending",
    body: "Michael's belongings held Caleb Brightmore's card. Find him at Icarus Descending in Downtown Seattle to learn who hired Michael's team.",
    hint: "Icarus Descending is in Downtown Seattle. Ask Caleb about Michael's last run to learn of Frosty and the Sinsearach elves.",
    unlock: { any: [{ done: "start-02" }, { tip0Bit: 4 }, { tip0Bit: 5 }, { storyBit: 13 }] },
    complete: { storyBit: 13 },
  },

  // ---- Main story: Salish-Shidhe, Owlfeather, Mitsuhama & Spirit Eyes ----
  {
    id: "main-05",
    group: "main",
    title: "Get a visa for the Salish-Shidhe lands",
    body: "The taxi refuses AmerIndian lands without papers. Buy a clean visa at the Passport Lodge on Council Island, or a forged one from Boris.",
    hint: "Council Island is a 75 nuyen ride and charges 500 nuyen for a clean visa; if Lone Star wants you, Boris in Redmond can forge one instead.",
    unlock: { any: [{ done: "main-01" }, { tip0Bit: 8 }, { tip0Bit: 9 }, { itemBit: 1 }, { storyBit: 2 }] },
    complete: { any: [{ itemBit: 1 }, { storyBit: 2 }, { storyBit: 17 }] },
  },
  {
    id: "main-06",
    group: "main",
    title: "Meet David Owlfeather in the AmerIndian Village",
    body: "Take a cab to the Salish-Shidhe lands and speak with ranger David Owlfeather at the Ranger Outpost.",
    hint: "Ask Owlfeather about Michael; he will only reveal who can help once his missing brother Aragorn is brought back.",
    unlock: { any: [{ done: "main-05" }, { tip0Bit: 9 }, { storyBit: 2 }] },
    complete: { storyBit: 2 },
  },
  {
    id: "main-07",
    group: "main",
    title: "Free Aragorn from Mitsuhama",
    body: "Aragorn was caught during a run on Mitsuhama. Break into Mitsuhama's local office in the Penumbra District and free him.",
    hint: "Pull Mitsuhama's Matrix files or ask contacts to confirm he is held there first, then infiltrate Mitsuhama in Penumbra District with combat gear.",
    unlock: { any: [{ done: "main-06" }, { tip0Bit: 10 }, { tip0Bit: 11 }, { tip0Bit: 12 }, { storyBit: 3 }] },
    complete: { storyBit: 3 },
  },
  {
    id: "main-08",
    group: "main",
    title: "Report to Owlfeather and consult Spirit Eyes",
    body: "Return to David Owlfeather in the AmerIndian Village, then seek out the shaman Spirit Eyes at Medicine Lodge Hollow on Council Island.",
    hint: "Medicine Lodge Hollow is on Council Island; Spirit Eyes asks for three magical components to scry your enemy's true identity.",
    unlock: { any: [{ done: "main-07" }, { tip0Bit: 13 }, { tip0Bit: 14 }, { storyBit: 4 }, { storyBit: 5 }] },
    complete: { storyBit: 5 },
  },
  {
    id: "main-09",
    group: "main",
    title: "Bring Spirit Eyes his three spell components",
    body: "Collect a Gargoyle Horn, a Hellhound Pelt, and a living Feathered Serpent Scale, returning each to Spirit Eyes on Council Island.",
    hint: "Hunt gargoyles and hellhounds in wilderness caves or abandoned buildings; after delivering the pelt, rescue the serpent Licourtrix in the southern Salish-Shidhe cave.",
    unlock: { any: [{ done: "main-08" }, { tip0Bit: 15 }, { storyBit: 6 }, { storyBit: 7 }, { storyBit: 8 }, { storyBit: 9 }] },
    complete: { storyBit: 9 },
  },

  // ---- Main story: Sinsearach elves & Hollywood Correctional ----
  {
    id: "main-10",
    group: "main",
    title: "Complete the Sinsearach gift trial",
    body: "Head south from the Salish-Shidhe lands to the Sinsearach village, accept Lady Gillian's gift, and deliver it to Red Buffalo Woman.",
    hint: "Bring Red Buffalo Woman's return gift from the AmerIndian Village back to Lady Gillian in Sinsearach to move on to the second trial.",
    unlock: { any: [{ done: "main-04" }, { tip0Bit: 28 }, { tip0Bit: 29 }, { storyBit: 17 }, { storyBit: 18 }] },
    complete: { storyBit: 18 },
  },
  {
    id: "main-11",
    group: "main",
    title: "Rescue Ilene Two-Fists from Hollywood Correctional",
    body: "For the second Sinsearach trial, break Ilene Two-Fists out of Hollywood Correctional Facility in Redmond Barrens.",
    hint: "Use contacts like Sgt. Macklemann, Sgt. Chillicut, or Henry J. Culver to get past the gate cleanly, and bring Electronics skill or a rating 5 maglock passkey for her cell.",
    unlock: { any: [{ done: "main-10" }, { tip0Bit: 31 }, { tip1Bit: 0 }, { storyBit: 19 }] },
    complete: { storyBit: 19 },
  },
  {
    id: "main-12",
    group: "main",
    title: "Swear the Sinsearach vow and meet Frosty",
    body: "Report Ilene's rescue to the Sinsearach elders, swear their vow, and speak with Frosty to learn who hired her.",
    hint: "Frosty reveals her employer is Harlequin and points you to the Tarislar Gardens Apartment Complex in Puyallup Barrens.",
    unlock: { any: [{ done: "main-11" }, { tip1Bit: 1 }, { storyBit: 20 }, { storyBit: 30 }] },
    complete: { storyBit: 30 },
  },

  // ---- Main story: Mako Sochou, Ito Ogami & Renraku ----
  {
    id: "main-13",
    group: "main",
    title: "Confront Mako Sochou at Club Penumbra",
    body: "Track the Renraku executive Mako Sochou to Club Penumbra in the Penumbra District and survive the Renraku strike team.",
    hint: "Ask Mortimer Reed at Big Rhino about Mako; Club Penumbra asks for Reputation 4 or higher and 75 nuyen cover. Heal Mako after the fight.",
    unlock: { any: [{ done: "main-03" }, { tip0Bit: 20 }, { tip0Bit: 21 }, { storyBit: 11 }] },
    complete: { storyBit: 11 },
  },
  {
    id: "main-14",
    group: "main",
    title: "Track down Ito Ogami and take his passcode",
    body: "Check Gates Undersound Hotel in Downtown Seattle for Ito Ogami, then confront and defeat him at Matchsticks.",
    hint: "Gates Undersound points you to Ito's meeting at Matchsticks in Downtown Seattle; beating him yields Ito's personal passcode for Renraku.",
    unlock: { any: [{ done: "main-13" }, { tip0Bit: 24 }, { tip0Bit: 26 }, { tip0Bit: 27 }, { storyBit: 15 }, { storyBit: 16 }] },
    complete: { any: [{ storyBit: 16 }, { passcodeBit: 11 }] },
  },
  {
    id: "main-15",
    group: "main",
    title: "Raid Renraku Offices for the Map Overlay",
    body: "Infiltrate Renraku Offices in Renraku Arcology to recover the Map Overlay from the penthouse security vault.",
    hint: "Bring a full squad, heavy armour, and high-rating maglock passkeys or Electronics; use Ito's passcode in Renraku's Matrix if you want extra intel first.",
    unlock: { any: [{ done: "main-14" }, { tip1Bit: 8 }, { tip1Bit: 17 }, { storyBit: 12 }] },
    complete: { any: [{ storyBit: 12 }, { itemBit: 8 }] },
  },

  // ---- Main story: Harlequin, Rat's Nest & Ellisia's Tomb ----
  {
    id: "main-16",
    group: "main",
    title: "Meet Harlequin at Tarislar Gardens",
    body: "Visit Harlequin at the Tarislar Gardens Apartment Complex in Puyallup Barrens to uncover the full plot behind Thon and Ellisia's Tomb.",
    hint: "Tarislar Gardens is on the Puyallup Barrens street; speak with Harlequin after meeting Frosty.",
    unlock: { any: [{ done: "main-12" }, { tip1Bit: 5 }, { storyBit: 21 }] },
    complete: { storyBit: 21 },
  },
  {
    id: "main-17",
    group: "main",
    title: "Raid Vigore and Jarl's base in the Rat's Nest",
    body: "Ask Mr. Gunderson about Vigore and Jarl, then raid their secret base in Redmond's Rat's Nest for the Landmark Map.",
    hint: "Talk to Gunderson in the Jump House first so the Rat's Nest lead is open, then clear the base in Redmond Barrens to claim the Landmark Map.",
    unlock: { any: [{ done: "main-16" }, { tip1Bit: 12 }, { tip1Bit: 13 }, { tip1Bit: 21 }, { storyBit: 22 }] },
    complete: { any: [{ storyBit: 22 }, { itemBit: 7 }] },
  },
  {
    id: "main-18",
    group: "main",
    title: "Bring both maps to Harlequin",
    body: "Return to Harlequin at Tarislar Gardens with both the Landmark Map and the Map Overlay so he can locate Ellisia's Tomb.",
    hint: "Once Harlequin combines both maps, he arranges transport to the tomb whenever you tell him you are ready.",
    unlock: { any: [{ all: [{ done: "main-15" }, { done: "main-17" }] }, { tip1Bit: 10 }, { tip1Bit: 14 }, { storyBit: 27 }] },
    complete: { storyBit: 27 },
  },
  {
    id: "main-19",
    group: "main",
    title: "Assault Ellisia's Tomb and defeat Thon",
    body: "Stock up on heavy armour, medkits, ammo, and your strongest runners, tell Harlequin you are ready, and defeat Thon inside Ellisia's Tomb.",
    hint: "Keep your squad healed through Thon's attacks and press the assault; if you saved Licourtrix for Spirit Eyes, the dragon arrives to finish him.",
    unlock: { done: "main-18" },
    complete: null,
  },

  {
    id: "side-01",
    group: "side",
    title: "Get a cyberdeck for the Matrix",
    body: "Claim Michael's starter cyberdeck from the motel lockbox, then upgrade at Microtronics (Renraku) or Crime Mall (Puyallup) for deeper runs.",
    hint: "Michael's lockbox gives you your first deck automatically; later corporate hosts call for stronger decks, better programs, or a hired decker.",
    unlock: { start: true },
    complete: { playerFlagBit: 0 },
  },
  {
    id: "side-02",
    group: "side",
    title: "Hire a shadowrunner",
    body: "Recruit a shadowrunner at bars such as Jackal's Lantern in Redmond Barrens to back you up in street fights and corporate raids.",
    hint: "Ricky at Jackal's Lantern is an affordable first hire; watch hired runners' health and ammo on the Runners tab.",
    unlock: { done: "start-02" },
    complete: { hiredRunner: true },
  },
  {
    id: "side-03",
    group: "side",
    title: "Build a network of Seattle contacts (3+)",
    body: "Collect at least three contacts across Seattle's fixers, Lone Star officers, gangs, and syndicates to unlock passes, intel, and discounts.",
    hint: "Ask bartenders and Johnsons about useful people; every contact you hold is listed with their offers on the People tab.",
    unlock: { done: "start-02" },
    complete: { contactCount: 3 },
  },
  {
    id: "side-04",
    group: "side",
    title: "Run ghoul hunts for karma",
    body: "Take ghoul hunt bounties from Gunderson or clear the abandoned building in Redmond Barrens to build karma for attributes and skills.",
    hint: "The abandoned building sits at the top right of Redmond Barrens; bring spare clips or a hired runner before diving in.",
    unlock: { done: "start-01" },
    complete: null,
  },
  {
    id: "side-05",
    group: "side",
    title: "Save Stark with Fuchi's prototype cyber-heart",
    body: "After finding Stark dying in the wilderness, speak with Dr. Haversheen at Seattle General, steal the prototype cyber-heart from Fuchi in Penumbra, and return it.",
    hint: "Fuchi Industrial Electronics is in the Penumbra District; once Dr. Haversheen saves Stark, you can recruit him at Underground 93 in Puyallup.",
    unlock: { any: [{ storyBit: 24 }, { storyBit: 25 }, { tip1Bit: 18 }, { tip1Bit: 19 }, { storyBit: 14 }, { storyBit: 29 }] },
    complete: { storyBit: 29 },
  },
  {
    id: "side-06",
    group: "side",
    title: "Collect the five corporate passcode fragments",
    body: "Download the NewsNet datafile from Renraku, Mitsuhama, Ares, Fuchi, and Aztechnology Matrix hosts to assemble the nine-letter passcode.",
    hint: "Each of the five megacorp hosts holds one NewsNet fragment in Tips & Clues; together they spell CHERNOBYL.",
    unlock: { any: [{ done: "start-02" }, { tip2Bit: 26 }, { tip2Bit: 27 }, { tip2Bit: 28 }, { tip2Bit: 29 }, { tip2Bit: 30 }] },
    complete: { all: [{ tip2Bit: 26 }, { tip2Bit: 27 }, { tip2Bit: 28 }, { tip2Bit: 29 }, { tip2Bit: 30 }] },
  },
  {
    id: "side-07",
    group: "side",
    title: "Stop the Shiawase nuclear plant virus",
    body: "Use the five-part passcode (CHERNOBYL) to jack into the UCAS Federal Government host and delete the virus threatening Redmond's Shiawase plant.",
    hint: "You need all five corporate NewsNet fragments, a strong cyberdeck, and high Computer skill; deleting the virus saves Redmond Barrens and pays 50,000 nuyen.",
    unlock: { any: [{ done: "side-06" }, { tip2Bit: 31 }] },
    complete: { tip2Bit: 31 },
  },
];

export interface GoalsView {
  /** False before a game is under way. */
  on: boolean;
  goals: GoalView[];
  active: number;
  done: number;
  total: number;
  /** The primary active goal (start -> main -> side), or null when none is open. */
  current: GoalView | null;
}

export const NO_GOALS: GoalsView = {
  on: false,
  goals: [],
  active: 0,
  done: 0,
  total: SHADOWRUN_GOALS.length,
  current: null,
};

export type GoalAction = { do: "mark"; id: string; done: boolean } | { do: "hint"; id: string; show: boolean } | { do: "reset" };

/** Test one leaf condition against a Shadowrun work-RAM snapshot (and optional visited-area set). */
export function testShadowrunLeaf(ram: Uint8Array, leaf: ShadowrunLeaf, visitedArea?: (area: number) => boolean): boolean {
  if (ram.length < 0x10000) return false;
  if ("start" in leaf) return statusView(ram) !== null;
  if ("storyBit" in leaf) return hasBit32(u32(ram, STORY_FLAGS), leaf.storyBit);
  if ("itemBit" in leaf) return hasBit32(u32(ram, GROUP_ITEMS), leaf.itemBit);
  if ("johnsonBit" in leaf) return leaf.johnsonBit >= 0 && leaf.johnsonBit < 8 && ((ram[JOHNSONS] >>> leaf.johnsonBit) & 1) === 1;
  if ("passcodeBit" in leaf)
    return leaf.passcodeBit >= 0 && leaf.passcodeBit < 16 && ((u16(ram, PASSCODES) >>> leaf.passcodeBit) & 1) === 1;
  if ("contactCount" in leaf) return popcount(contactBits(ram)) >= leaf.contactCount;
  if ("tip0Bit" in leaf) return hasBit32(u32(ram, TIPS_0), leaf.tip0Bit);
  if ("tip1Bit" in leaf) return hasBit32(u32(ram, TIPS_1), leaf.tip1Bit);
  if ("tip2Bit" in leaf) return hasBit32(u32(ram, TIPS_2), leaf.tip2Bit);
  if ("playerFlagBit" in leaf)
    return leaf.playerFlagBit >= 0 && leaf.playerFlagBit < 8 && ((ram[PLAYER_FLAGS] >>> leaf.playerFlagBit) & 1) === 1;
  if ("area" in leaf) return areaNumber(ram) === leaf.area || !!visitedArea?.(leaf.area);
  if ("nuyen" in leaf) return u32(ram, NUYEN) >= leaf.nuyen;
  if ("hiredRunner" in leaf) return hasEverHiredRunner(ram);
  return false;
}

/**
 * Tracks Shadowrun's goals from work RAM snapshots and keeps manual ticks, manual unticks,
 * and revealed hints in one record for the game (`goals.json`, matching `seen.json` and `runs.json`).
 */
export class GoalTracker {
  private state: GoalRecord;
  version = 0;

  constructor(kept?: unknown) {
    this.state = parseGoalRecord(kept);
  }

  record(): GoalRecord {
    return {
      done: [...this.state.done],
      undone: [...this.state.undone],
      hints: [...this.state.hints],
    };
  }

  /** Mark or unmark a goal manually. */
  mark(id: string, done: boolean): void {
    if (!SHADOWRUN_GOALS.some((g) => g.id === id)) return;
    const d = new Set(this.state.done);
    const u = new Set(this.state.undone);
    if (done) {
      d.add(id);
      u.delete(id);
    } else {
      d.delete(id);
      u.add(id);
    }
    this.state = { ...this.state, done: [...d], undone: [...u] };
    this.version++;
  }

  /** Reveal or hide a goal's hint. */
  hint(id: string, show: boolean): void {
    if (!SHADOWRUN_GOALS.some((g) => g.id === id)) return;
    const h = new Set(this.state.hints);
    if (show) h.add(id);
    else h.delete(id);
    this.state = { ...this.state, hints: [...h] };
    this.version++;
  }

  /** Clear all manual ticks, unticks, and revealed hints. */
  forget(): void {
    this.state = emptyGoalRecord();
    this.version++;
  }

  /** Apply a panel action (`mark`, `hint`, or `reset`). */
  apply(action: GoalAction): boolean {
    if (action.do === "mark") {
      this.mark(action.id, action.done);
      return true;
    }
    if (action.do === "hint") {
      this.hint(action.id, action.show);
      return true;
    }
    if (action.do === "reset") {
      this.forget();
      return true;
    }
    return false;
  }

  /** Evaluate all unlocked goals for one work-RAM snapshot. */
  view(ram: Uint8Array, visitedArea?: (area: number) => boolean): GoalsView {
    if (ram.length < 0x10000 || !statusView(ram)) return NO_GOALS;
    const goals = evaluateGoals(SHADOWRUN_GOALS, (leaf) => testShadowrunLeaf(ram, leaf, visitedArea), this.state);
    const active = goals.filter((g) => g.state === "active").length;
    const done = goals.length - active;
    return {
      on: true,
      goals,
      active,
      done,
      total: SHADOWRUN_GOALS.length,
      current: currentGoal(goals),
    };
  }
}

/** Validate an incoming action payload from a panel or HTTP request. */
export function parseGoalAction(raw: unknown): GoalAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (a.do === "reset") return { do: "reset" };
  if (a.do === "mark" && typeof a.id === "string" && typeof a.done === "boolean") {
    return { do: "mark", id: a.id, done: a.done };
  }
  if (a.do === "hint" && typeof a.id === "string" && typeof a.show === "boolean") {
    return { do: "hint", id: a.id, show: a.show };
  }
  return null;
}
