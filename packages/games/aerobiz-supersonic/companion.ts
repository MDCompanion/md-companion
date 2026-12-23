// Aerobiz Supersonic's companion logic, for the page host (companion/pagepanels.ts): work RAM in,
// the airlines, routes, aircraft and goal out. City and aircraft names come from the ROM once. The only thing kept
// between frames is the player's cash at each new turn seen, so the goal panel can show how cash
// moved quarter by quarter in this session, and the game's look for the theme (gamestyle.ts). Pure.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import {
  AIRLINES,
  AIRLINE_SIZE,
  OFF,
  aircraftNames,
  airline,
  inGame,
  readCityNames,
  readCityPoints,
  readDate,
  readViews,
} from "./panels.ts";
import type { AeroViews } from "./panels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import { regionMapFromEvent } from "./regionmap.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

/** The map picture the game showed last (regionmap.ts). */
export interface RegionMapView {
  region: number;
  key: string;
  picture: string;
}
export type AeroPanelViews = AeroViews & {
  gameStyle?: GameStyleView | null;
  regionMap?: RegionMapView | null;
  /** Each city's spot on its region map, from the ROM. */
  points?: [number, number][] | null;
};

/** How many quarters of cash change the goal panel keeps. */
const STEPS_KEPT = 8;

export function openCompanion(setup: PanelSetup): PanelLogic<AeroPanelViews> {
  const cities = readCityNames(setup.rom);
  const models = aircraftNames(setup.rom);
  const points = readCityPoints(setup.rom);
  let lastTurn = -1;
  let lastCash = 0;
  let steps: number[] = [];
  let gameStyle: GameStyleView | null = null;
  let regionMap: RegionMapView | null = null;
  const styled = (v: AeroViews): AeroPanelViews => ({ ...v, gameStyle, regionMap, points });
  return {
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      regionMap = regionMapFromEvent(ev) ?? regionMap;
    },
    observe(ram) {
      if (!inGame(ram)) return styled(OFF);
      const turn = readDate(ram).turn;
      const n = [0, 1, 2, 3].find((i) => ram[AIRLINES + i * AIRLINE_SIZE] === 1) ?? 0;
      const cash = airline(ram, n).cash;
      if (turn === lastTurn + 1) steps = [...steps, cash - lastCash].slice(-STEPS_KEPT);
      else if (turn !== lastTurn) steps = []; // a loaded game or state: start again
      if (turn !== lastTurn) {
        lastTurn = turn;
        lastCash = cash;
      }
      return styled(readViews(ram, cities, steps, models));
    },
  };
}
