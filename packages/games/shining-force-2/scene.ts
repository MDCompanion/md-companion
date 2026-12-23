// Which screen the game is on, from two things that must agree: where the processor is waiting
// (the return addresses on its stack, stack.ts) and a few bytes of work RAM. Pure.
//
// The game is a set of loops that call one another. The outermost return address says which of
// the big loops runs (opening, title, file select, exploring, battle); addresses further in say
// which menu or scene. Memory then has to agree (a battle index while in the battle loop, none
// while exploring) or the answer is "unknown": a wrong name would make a companion show or
// record the wrong thing, an "unknown" only makes it wait a frame.
//
// Every address below is for the US version and was seen on the stack in the running game
// unless marked "from public notes".
// `sceneRulesFit` checks that this ROM has calls where the rules expect them, so that another
// version gets "unknown" throughout instead of nonsense.

import type { Genesis } from "../../machine/src/genesis.ts";
import { ENEMY_BIT, MAP, NO_BATTLE } from "./memory-map.ts";
import { followsCall, stackChain } from "./stack.ts";

export type SceneKind =
  | "opening" // logos and the story opening, before the title
  | "title"
  | "file-select" // the starting menus: new game, continue, name entry
  | "exploring" // walking about, the game waiting for the player
  | "conversation" // a text window is open outside battle
  | "scripted" // a scripted scene is moving things about, no text window open
  | "menu" // the field menu and its screens; `detail` says which
  | "shop" // a shop keeper's menus; `detail` "buy list" while the stock is on screen, "text" while a window is open
  | "church"
  | "battle-map" // the battlefield; `turn` says whose turn, `detail` what the game waits for
  | "battle-scene" // the side-view scene of an attack, spell or item
  | "transition" // a map is being loaded
  | "unknown";

export interface Scene {
  kind: SceneKind;
  /** More about the kind: which menu, what a battle turn is waiting for. "" when nothing to add. */
  detail: string;
  /** In a battle: whose turn the turn order says it is. */
  turn: "ally" | "enemy" | null;
}

type Range = readonly [number, number];
const within = (v: number, r: Range) => v >= r[0] && v < r[1];
const has = (chain: number[], r: Range) => chain.some((v) => within(v, r));

// The outermost return address.
const MAIN_EXPLORING = 0x0075ea; // the main loop called the exploring loop
const MAIN_BATTLE = 0x0075e0; // the main loop called the battle loop
const RESET: Range = [0x000200, 0x000500]; // the first frames after power-on
const START_UP: Range = [0x007000, 0x00724e]; // logos, opening, and the call into the title
// The vertical interrupt's handler. A frame can end while it is still running; what it calls
// says nothing about the screen, so the stack is read only up to it.
const INTERRUPT: Range = [0x000594, 0x0007ce];
const EXPLORE_ENTRY = 0x0257d6; // the exploring loop setting itself up
const FILE_SELECT: Range = [0x00724e, 0x0075c4];
const TITLE: Range = [0x100008, 0x1002be];
// Inside the exploring loop.
const EXPLORE_WAIT = 0x025874; // waiting for the player to move or press
const EXPLORE_LOOP: Range = [0x025790, 0x025c40];
const MAP_LOAD = 0x025802;
const FIELD_MENU: Range = [0x02127e, 0x021a3a];
const SHOP: Range = [0x020064, 0x020878]; // seen running at two keepers
// The shop's stock on screen: the shop routine's call that runs the buy list returns to $0200DE.
// The list memory is filled on the first frame of that call and holds other lists at other moments
// (the member list when choosing who gets an item or whose item to sell, the last list shown while
// the keeper's menu is up), so it is read only then.
const SHOP_BUY_LIST = 0x0200de;
/** The rest of buying: who is to have it, and whether to equip it. */
const SHOP_BUYING: Range = [0x0200e0, 0x0202d0];
const CHURCH: Range = [0x020a02, 0x021046];
const STORAGE: Range = [0x021fd2, 0x0228a2]; // from public notes
const YES_NO: Range = [0x015300, 0x015500];
// Inside the battle loop.
const BATTLE_LOOP: Range = [0x023a84, 0x023bb4];
const BATTLE_ENDING: Range = [0x023bb4, 0x023e00]; // what the battle loop runs once a side has won or left
const BATTLE_SCENE: Range = [0x018000, 0x020000];
const ALLY_TURN = 0x023fea; // the turn routine handing control to the player
const UNIT_CONTROL = 0x022e70; // the player moves the unit
const CURSOR_CONTROL = 0x02318a; // the player moves the cursor (picking a target)
/** What the target is picked for, by the turn routine's calls that bring the cursor out; any other is a plain attack. */
const AIMING: [string, number[]][] = [
  ["target spell", [0x024920, 0x02494c]],
  ["target item", [0x024a92, 0x024abe]],
  ["target give", [0x024e32, 0x024e46]],
];
const DIAMOND_MENU: Range = [0x0101f6, 0x010586]; // the four-way menu
const ENEMY_THINKS: Range = [0x023f00, 0x023fa0];
const ENEMY_ACTS = 0x02403a;

/** What each address inside the field menu's code means when it is the menu's return address. */
const FIELD_MENU_SCREENS: [number, string][] = [
  [0x021296, "field menu"],
  [0x0212c4, "member list"],
  [0x0212d2, "member status"],
  [0x021494, "item action"],
  [0x0214ba, "item list"],
];

/** True when this ROM has call instructions where the rules expect the main loop's calls. */
export function sceneRulesFit(rom: Uint8Array): boolean {
  return (
    rom.length >= 0x100000 &&
    followsCall(rom, MAIN_EXPLORING) &&
    followsCall(rom, MAIN_BATTLE) &&
    followsCall(rom, EXPLORE_WAIT) &&
    followsCall(rom, ALLY_TURN)
  );
}

const unknown = (detail: string): Scene => ({ kind: "unknown", detail, turn: null });

/**
 * Names the scene from a stack chain (outermost return address first) and a work-RAM snapshot.
 * `detail` on an "unknown" says which check failed, for the log.
 */
export function sceneFrom(fullChain: number[], ram: Uint8Array): Scene {
  const cut = fullChain.findIndex((v) => within(v, INTERRUPT));
  const chain = cut >= 0 ? fullChain.slice(0, cut) : fullChain;
  if (!chain.length) return unknown("empty stack");
  const bottom = chain[0];
  const battleIndex = ram[MAP.battle.addr];
  const textOpen = ((ram[MAP.textWindow.addr] << 8) | ram[MAP.textWindow.addr + 1]) !== 0;

  if (within(bottom, RESET)) return { kind: "opening", detail: "start-up", turn: null };
  if (within(bottom, START_UP)) {
    if (has(chain, TITLE)) return { kind: "title", detail: "", turn: null };
    return { kind: "opening", detail: "", turn: null };
  }
  if (within(bottom, FILE_SELECT)) return { kind: "file-select", detail: textOpen ? "text" : "", turn: null };

  if (bottom === MAIN_EXPLORING) {
    // The loop sets itself up before the battle index is cleared (a new game, the end of a battle).
    if (battleIndex !== NO_BATTLE)
      return chain[1] === EXPLORE_ENTRY
        ? { kind: "transition", detail: "entering", turn: null }
        : unknown("exploring loop with a battle index");
    if (chain.includes(MAP_LOAD)) return { kind: "transition", detail: "map load", turn: null };
    if (has(chain, SHOP))
      return {
        kind: "shop",
        detail: chain.includes(SHOP_BUY_LIST) ? "buy list" : has(chain, SHOP_BUYING) ? "buying" : textOpen ? "text" : "",
        turn: null,
      };
    if (has(chain, CHURCH)) return { kind: "church", detail: textOpen ? "text" : "menu", turn: null };
    if (has(chain, STORAGE)) return { kind: "menu", detail: "storage", turn: null };
    const menuAt = chain.find((v) => within(v, FIELD_MENU));
    if (menuAt !== undefined) {
      const screen = FIELD_MENU_SCREENS.find(([at]) => at === menuAt);
      return { kind: "menu", detail: textOpen ? "text" : screen ? screen[1] : "other", turn: null };
    }
    if (textOpen) return { kind: "conversation", detail: has(chain, YES_NO) ? "yes or no" : "", turn: null };
    if (chain.length === 2 && chain[1] === EXPLORE_WAIT) return { kind: "exploring", detail: "", turn: null };
    if (chain.length >= 2 && within(chain[1], EXPLORE_LOOP)) return { kind: "scripted", detail: "", turn: null };
    return unknown("exploring loop, unfamiliar stack");
  }

  if (bottom === MAIN_BATTLE) {
    if (chain.length >= 2 && within(chain[1], BATTLE_ENDING))
      return { kind: "battle-map", detail: textOpen ? "message" : "ending", turn: null };
    if (chain.length < 2 || !within(chain[1], BATTLE_LOOP)) return unknown("battle call without the battle loop");
    if (battleIndex === NO_BATTLE) return { kind: "transition", detail: "battle ending", turn: null };
    if (has(chain, BATTLE_SCENE)) return { kind: "battle-scene", detail: "", turn: turnSide(ram) };
    const turn = turnSide(ram);
    if (chain.includes(ALLY_TURN)) {
      if (turn !== "ally") return unknown("player's turn routine but the turn order names an enemy");
      const tail = chain[chain.length - 1];
      const detail = textOpen
        ? "message"
        : tail === UNIT_CONTROL
          ? "moving"
          : tail === CURSOR_CONTROL
            ? (AIMING.find(([, at]) => chain.some((v) => at.includes(v)))?.[0] ?? "target")
            : has(chain, DIAMOND_MENU)
              ? "menu"
              : "choosing";
      return { kind: "battle-map", detail, turn };
    }
    if (has(chain, ENEMY_THINKS) || chain.includes(ENEMY_ACTS))
      return { kind: "battle-map", detail: textOpen ? "message" : turn === "enemy" ? "enemy acting" : "turn starting", turn };
    if (textOpen) return { kind: "battle-map", detail: "message", turn };
    // The battle's opening scene, the start and end of rounds and turns.
    return { kind: "battle-map", detail: "between turns", turn };
  }
  return unknown("unfamiliar outermost return address");
}

/** Whose turn the turn order says it is, or null when it names nobody. */
export function turnSide(ram: Uint8Array): "ally" | "enemy" | null {
  const who = ram[(MAP.turnOrder.addr + ram[MAP.turnPosition.addr]) & 0xffff];
  if (who === 0xff) return null;
  return who & ENEMY_BIT ? "enemy" : "ally";
}

/** The scene of a running machine, read between frames. */
export function scene(machine: Genesis): Scene {
  if (!sceneRulesFit(machine.rom)) return unknown("these rules are for another version of the game");
  return sceneFrom(stackChain(machine.ram, machine.rom, machine.cpu.r[15]), machine.ram);
}

/** True while no game is in progress: opening, title and the starting menus. */
export function atTitle(machine: Genesis): boolean {
  const s = scene(machine);
  // The very first frames after power-on have nothing on the stack yet.
  return s.kind === "opening" || s.kind === "title" || s.kind === "file-select" || (s.kind === "unknown" && s.detail === "empty stack");
}

export const sceneText = (s: Scene) => `${s.kind}${s.detail ? ` (${s.detail})` : ""}${s.turn ? ` [${s.turn}]` : ""}`;
