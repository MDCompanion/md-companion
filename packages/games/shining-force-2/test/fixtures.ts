// Invented members, units, battles and panel contexts for the panels' tests.

import { condition } from "../decode.ts";
import type { LiveBattle, LiveUnit, LiveView, PanelView, RosterMember } from "../panels.ts";
import type { ItemInfo } from "../romdata.ts";
import { emptyView, panelContext } from "../companion/ui.ts";
import type { PanelContext } from "../companion/ui.ts";
import { pixels } from "../companion/pixels.ts";

pixels.ask = () => {}; // no page to draw pictures in

export const member = (over: Partial<RosterMember> = {}): RosterMember => ({
  index: 0,
  name: "ABC",
  class: 2,
  level: 5,
  hp: 20,
  hpMax: 24,
  mp: 3,
  mpMax: 6,
  attack: 15,
  defence: 9,
  agility: 7,
  move: 5,
  base: { attack: 10, defence: 9, agility: 7, move: 5 },
  items: [],
  spells: [],
  condition: condition(0),
  experience: 42,
  kills: 3,
  defeats: 1,
  active: true,
  classes: [2],
  joinedAt: null,
  sprite: 1,
  ...over,
});

export const unit = (over: Partial<LiveUnit> = {}): LiveUnit => ({
  combatant: 0,
  side: "ally",
  kind: 0,
  x: 0,
  y: 0,
  hp: 10,
  hpMax: 10,
  mp: 0,
  mpMax: 0,
  level: 1,
  attack: 5,
  defence: 5,
  agility: 5,
  move: 5,
  items: [],
  spells: [],
  condition: null,
  attackReach: [1, 1],
  sprite: 1,
  ...over,
});

/** Two allies and two enemies on a 12 by 10 field; ally 1 is to move, then enemy 0x80. */
export const battle = (over: Partial<LiveBattle> = {}): LiveBattle => ({
  index: 4,
  area: { x: 10, y: 20, width: 12, height: 10 },
  map: 9,
  units: [
    unit({ x: 4, y: 8 }),
    unit({ combatant: 1, x: 5, y: 7, hp: 4 }),
    unit({ combatant: 0x80, side: "enemy", kind: 7, x: 5, y: 6, hp: 5, hpMax: 8 }),
    unit({ combatant: 0x81, side: "enemy", kind: 7, x: 7, y: 5, hp: 0 }),
  ],
  order: [
    { combatant: 0, side: "ally", kind: 0, done: true, fallen: false },
    { combatant: 1, side: "ally", kind: 1, done: false, fallen: false },
    { combatant: 0x81, side: "enemy", kind: 7, done: false, fallen: true },
    { combatant: 0x80, side: "enemy", kind: 7, done: false, fallen: false },
  ],
  orderKnown: true,
  round: 3,
  turn: 1,
  acting: "moving",
  leader: null,
  terrain: new Array(120).fill(1),
  cursor: null,
  ...over,
});

export const item = (over: Partial<ItemInfo> = {}): ItemInfo => ({
  kind: "item",
  price: 100,
  attack: 0,
  defence: 0,
  agility: 0,
  move: 0,
  also: [],
  reach: [0, 0],
  use: null,
  classes: 0,
  cursed: false,
  keep: false,
  ...over,
});

export const context = (view: Partial<PanelView> = {}, live: Partial<LiveView> = {}): PanelContext =>
  panelContext(
    { ...emptyView(), ...view },
    { connected: true, scene: "", frame: 0, map: null, position: null, money: null, battle: null, playing: true, ...live },
    [],
    "handheld",
    async () => false,
  );
